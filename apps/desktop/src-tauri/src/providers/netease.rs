use crate::providers::{
    normalize_https_url, ProviderAccountStatus, ProviderLyrics, ProviderPlaylistDetail,
    ProviderPlaylistSummary, QrPollResult, QrStartResult, ResolvedAudio, TrackCandidate,
};
use aes::cipher::{block_padding::Pkcs7, BlockEncryptMut, KeyInit, KeyIvInit};
use base64::{engine::general_purpose::STANDARD, Engine};
use num_bigint::BigUint;
use rand::Rng;
use reqwest::header::{COOKIE, REFERER, SET_COOKIE, USER_AGENT};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

type Aes128CbcEnc = cbc::Encryptor<aes::Aes128>;
type Aes128EcbEnc = ecb::Encryptor<aes::Aes128>;

const WEAPI_IV: &[u8; 16] = b"0102030405060708";
const WEAPI_PRESET_KEY: &[u8; 16] = b"0CoJUm6Qyw8W8jud";
const EAPI_KEY: &[u8; 16] = b"e82ckenh8dichen8";
const BASE62: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const RSA_MODULUS_HEX: &str = "e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7";
const NCM_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

fn aes_cbc_b64(plaintext: &[u8], key: &[u8; 16]) -> String {
    let ct = Aes128CbcEnc::new(key.into(), WEAPI_IV.into())
        .encrypt_padded_vec_mut::<Pkcs7>(plaintext);
    STANDARD.encode(ct)
}

fn aes_ecb_hex_upper(plaintext: &[u8], key: &[u8; 16]) -> String {
    let ct = Aes128EcbEnc::new(key.into()).encrypt_padded_vec_mut::<Pkcs7>(plaintext);
    hex::encode_upper(ct)
}

fn rsa_encrypt_no_pad(secret_reversed: &[u8]) -> String {
    let n = BigUint::parse_bytes(RSA_MODULUS_HEX.as_bytes(), 16).expect("valid RSA modulus");
    let e = BigUint::from(65537u32);
    let m = BigUint::from_bytes_be(secret_reversed);
    let c = m.modpow(&e, &n);
    format!("{:0256x}", c)
}

fn weapi_encrypt(payload: &Value) -> (String, String) {
    let text = serde_json::to_string(payload).unwrap_or_else(|_| "{}".to_owned());
    let mut rng = rand::rng();
    let mut secret = [0u8; 16];
    for slot in &mut secret {
        *slot = BASE62[rng.random_range(0..BASE62.len())];
    }
    let first = aes_cbc_b64(text.as_bytes(), WEAPI_PRESET_KEY);
    let params = aes_cbc_b64(first.as_bytes(), &secret);
    let mut reversed = secret;
    reversed.reverse();
    let enc_sec_key = rsa_encrypt_no_pad(&reversed);
    (params, enc_sec_key)
}

fn eapi_encrypt(api_path: &str, payload: &Value) -> String {
    let text = serde_json::to_string(payload).unwrap_or_else(|_| "{}".to_owned());
    let sign_src = format!("nobody{api_path}use{text}md5forencrypt");
    let digest = format!("{:x}", md5::compute(sign_src.as_bytes()));
    let data = format!("{api_path}-36cd479b6b5-{text}-36cd479b6b5-{digest}");
    aes_ecb_hex_upper(data.as_bytes(), EAPI_KEY)
}

fn extract_cookies(headers: &reqwest::header::HeaderMap) -> String {
    let mut pairs = Vec::new();
    for raw in headers.get_all(SET_COOKIE) {
        if let Ok(text) = raw.to_str() {
            if let Some(first) = text.split(';').next() {
                let trimmed = first.trim();
                if trimmed.contains('=') {
                    pairs.push(trimmed.to_owned());
                }
            }
        }
    }
    pairs.join("; ")
}

fn merge_cookie_header(cookie: &str) -> String {
    let trimmed = cookie.trim();
    if trimmed.is_empty() {
        "os=pc; appver=3.1.3.203419".to_owned()
    } else if trimmed.contains("os=") {
        trimmed.to_owned()
    } else {
        format!("{trimmed}; os=pc; appver=3.1.3.203419")
    }
}

pub struct NeteaseClient {
    http: reqwest::Client,
    qr_attempts: Mutex<HashMap<String, String>>,
}

impl NeteaseClient {
    pub fn new() -> Result<Self, String> {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(6))
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| format!("failed to build NetEase HTTP client: {e}"))?;
        Ok(Self {
            http,
            qr_attempts: Mutex::new(HashMap::new()),
        })
    }

    async fn post_weapi(
        &self,
        path: &str,
        payload: Value,
        cookie: &str,
    ) -> Result<(Value, String), String> {
        let (params, enc_sec_key) = weapi_encrypt(&payload);
        let url = format!("https://music.163.com/weapi{path}");
        let res = self
            .http
            .post(&url)
            .header(USER_AGENT, NCM_UA)
            .header(REFERER, "https://music.163.com/")
            .header(COOKIE, merge_cookie_header(cookie))
            .form(&[("params", params), ("encSecKey", enc_sec_key)])
            .send()
            .await
            .map_err(|e| format!("网易云接口请求失败: {e}"))?;

        let new_cookies = extract_cookies(res.headers());
        let body: Value = res
            .json()
            .await
            .map_err(|e| format!("解析网易云响应失败: {e}"))?;
        Ok((body, new_cookies))
    }

    async fn post_eapi(
        &self,
        api_path: &str,
        payload: Value,
        cookie: &str,
    ) -> Result<Value, String> {
        let eapi_path = api_path.replacen("/api/", "/eapi/", 1);
        let params = eapi_encrypt(api_path, &payload);
        let url = format!("https://interface3.music.163.com{eapi_path}");
        let res = self
            .http
            .post(&url)
            .header(USER_AGENT, NCM_UA)
            .header(REFERER, "https://music.163.com/")
            .header(COOKIE, merge_cookie_header(cookie))
            .form(&[("params", params)])
            .send()
            .await
            .map_err(|e| format!("网易云音轨请求失败: {e}"))?;

        res.json::<Value>()
            .await
            .map_err(|e| format!("解析网易云音轨响应失败: {e}"))
    }

    pub async fn start_qr_login(&self) -> Result<QrStartResult, String> {
        let (body, _) = self
            .post_weapi("/login/qrcode/unikey", json!({ "type": 1 }), "")
            .await?;
        let unikey = body
            .get("unikey")
            .and_then(Value::as_str)
            .or_else(|| body.pointer("/data/unikey").and_then(Value::as_str))
            .ok_or_else(|| "获取网易云登录二维码失败。".to_owned())?
            .to_owned();

        let attempt_id = uuid::Uuid::new_v4().simple().to_string();
        if let Ok(mut map) = self.qr_attempts.lock() {
            map.insert(attempt_id.clone(), unikey.clone());
        }
        Ok(QrStartResult {
            provider: "netease".to_owned(),
            attempt_id,
            qr_url: Some(format!("https://music.163.com/login?codekey={unikey}")),
            qr_image_data_url: None,
        })
    }

    pub async fn poll_qr_login(
        &self,
        attempt_id: &str,
    ) -> Result<(QrPollResult, Option<String>), String> {
        let unikey = self
            .qr_attempts
            .lock()
            .ok()
            .and_then(|map| map.get(attempt_id).cloned())
            .ok_or_else(|| "二维码会话已失效，请重新生成。".to_owned())?;

        let (body, cookie) = self
            .post_weapi(
                "/login/qrcode/client/login",
                json!({ "key": unikey, "type": 1 }),
                "",
            )
            .await?;
        let code = body.get("code").and_then(Value::as_i64).unwrap_or(0);
        let msg = body.get("message").and_then(Value::as_str).map(ToOwned::to_owned);

        match code {
            800 => {
                if let Ok(mut map) = self.qr_attempts.lock() {
                    map.remove(attempt_id);
                }
                Ok((
                    QrPollResult {
                        status: "expired".to_owned(),
                        message: Some("二维码已过期，请刷新。".to_owned()),
                        account: None,
                    },
                    None,
                ))
            }
            801 => Ok((
                QrPollResult {
                    status: "pending".to_owned(),
                    message: msg.or_else(|| Some("请使用网易云音乐 App 扫码".to_owned())),
                    account: None,
                },
                None,
            )),
            802 => Ok((
                QrPollResult {
                    status: "scanned".to_owned(),
                    message: msg.or_else(|| Some("已扫码，请在手机上确认登录".to_owned())),
                    account: None,
                },
                None,
            )),
            803 => {
                if let Ok(mut map) = self.qr_attempts.lock() {
                    map.remove(attempt_id);
                }
                let status = self.fetch_account_status(&cookie).await.unwrap_or(ProviderAccountStatus {
                    provider: "netease".to_owned(),
                    connected: true,
                    user_id: None,
                    nickname: Some("网易云用户".to_owned()),
                    avatar_url: None,
                });
                Ok((
                    QrPollResult {
                        status: "connected".to_owned(),
                        message: Some("网易云音乐登录成功".to_owned()),
                        account: Some(status),
                    },
                    Some(cookie),
                ))
            }
            _ => Ok((
                QrPollResult {
                    status: "pending".to_owned(),
                    message: msg,
                    account: None,
                },
                None,
            )),
        }
    }

    pub async fn fetch_account_status(&self, cookie: &str) -> Result<ProviderAccountStatus, String> {
        if cookie.trim().is_empty() {
            return Ok(ProviderAccountStatus {
                provider: "netease".to_owned(),
                connected: false,
                user_id: None,
                nickname: None,
                avatar_url: None,
            });
        }
        let (body, _) = self.post_weapi("/w/nuser/account/get", json!({}), cookie).await?;
        let profile = body.get("profile").filter(|v| v.is_object());
        let Some(profile) = profile else {
            return Ok(ProviderAccountStatus {
                provider: "netease".to_owned(),
                connected: false,
                user_id: None,
                nickname: None,
                avatar_url: None,
            });
        };
        let user_id = profile
            .get("userId")
            .and_then(|v| v.as_i64().map(|n| n.to_string()).or_else(|| v.as_str().map(ToOwned::to_owned)));
        let nickname = profile.get("nickname").and_then(Value::as_str).map(ToOwned::to_owned);
        let avatar_url = normalize_https_url(profile.get("avatarUrl").and_then(Value::as_str));
        Ok(ProviderAccountStatus {
            provider: "netease".to_owned(),
            connected: user_id.is_some(),
            user_id,
            nickname,
            avatar_url,
        })
    }

    pub async fn search_tracks(
        &self,
        keywords: &str,
        limit: u32,
        offset: u32,
        cookie: &str,
    ) -> Result<Vec<TrackCandidate>, String> {
        let (body, _) = self
            .post_weapi(
                "/cloudsearch/get/web",
                json!({
                    "s": keywords.trim(),
                    "type": 1,
                    "limit": limit.clamp(1, 50),
                    "offset": offset,
                    "total": true
                }),
                cookie,
            )
            .await?;

        let songs = body
            .pointer("/result/songs")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        Ok(songs.iter().filter_map(map_netease_song).collect())
    }

    pub async fn resolve_audio_url(
        &self,
        track_id: &str,
        quality: &str,
        cookie: &str,
    ) -> Result<ResolvedAudio, String> {
        let levels: &[&str] = match quality {
            "hires" => &["hires", "lossless", "exhigh", "higher", "standard"],
            "lossless" => &["lossless", "exhigh", "higher", "standard"],
            "exhigh" => &["exhigh", "higher", "standard"],
            "high" => &["higher", "standard"],
            _ => &["standard"],
        };

        for &level in levels {
            let body = self
                .post_eapi(
                    "/api/song/enhance/player/url/v1",
                    json!({
                        "ids": format!("[{}]", track_id.trim()),
                        "level": level,
                        "encodeType": "flac"
                    }),
                    cookie,
                )
                .await;
            if let Ok(json_body) = body {
                if let Some(item) = json_body.pointer("/data/0") {
                    if let Some(raw_url) = item.get("url").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                        let url = normalize_https_url(Some(raw_url)).unwrap_or_else(|| raw_url.to_owned());
                        let audio_type = item.get("type").and_then(Value::as_str).unwrap_or("mp3");
                        let mime_type = match audio_type.to_ascii_lowercase().as_str() {
                            "flac" => "audio/flac",
                            "m4a" | "mp4" | "aac" => "audio/mp4",
                            "ogg" => "audio/ogg",
                            _ => "audio/mpeg",
                        };
                        return Ok(ResolvedAudio {
                            url,
                            mime_type: mime_type.to_owned(),
                            quality: level.to_owned(),
                            requires_referer: false,
                        });
                    }
                }
            }
        }

        Err("未能获取网易云播放直链，可能受限于 VIP 版权或登录已过期。".to_owned())
    }

    pub async fn get_lyrics(&self, track_id: &str, cookie: &str) -> Result<ProviderLyrics, String> {
        let (body, _) = self
            .post_weapi(
                "/song/lyric/v1",
                json!({
                    "id": track_id.trim(),
                    "cp": false,
                    "tv": 0,
                    "lv": 0,
                    "rv": 0,
                    "kv": 0,
                    "yv": 0,
                    "ytv": 0,
                    "yrv": 0
                }),
                cookie,
            )
            .await?;

        let read_lyric = |ptr: &str| -> Option<String> {
            body.pointer(ptr)
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)
        };

        Ok(ProviderLyrics {
            plain_lyric: read_lyric("/lrc/lyric"),
            word_synced_lyric: read_lyric("/yrc/lyric"),
            translated_lyric: read_lyric("/tlyric/lyric"),
            romanized_lyric: read_lyric("/romalrc/lyric"),
        })
    }

    pub async fn list_user_playlists(
        &self,
        user_id: &str,
        cookie: &str,
    ) -> Result<Vec<ProviderPlaylistSummary>, String> {
        let (body, _) = self
            .post_weapi(
                "/user/playlist",
                json!({
                    "uid": user_id,
                    "limit": 50,
                    "offset": 0,
                    "includeVideo": false
                }),
                cookie,
            )
            .await?;

        let list = body
            .get("playlist")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        Ok(list
            .iter()
            .filter_map(|item| {
                let id = item
                    .get("id")
                    .and_then(|v| v.as_i64().map(|n| n.to_string()).or_else(|| v.as_str().map(ToOwned::to_owned)))?;
                let title = item.get("name").and_then(Value::as_str)?.to_owned();
                let cover_url = normalize_https_url(item.get("coverImgUrl").and_then(Value::as_str));
                let track_count = item.get("trackCount").and_then(Value::as_u64).unwrap_or(0) as usize;
                let creator = item.pointer("/creator/nickname").and_then(Value::as_str).map(ToOwned::to_owned);
                Some(ProviderPlaylistSummary {
                    provider: "netease".to_owned(),
                    provider_playlist_id: id,
                    title,
                    cover_url,
                    track_count,
                    creator,
                })
            })
            .collect())
    }

    pub async fn get_playlist_detail(
        &self,
        playlist_id: &str,
        cookie: &str,
    ) -> Result<ProviderPlaylistDetail, String> {
        let (body, _) = self
            .post_weapi(
                "/v6/playlist/detail",
                json!({
                    "id": playlist_id.trim(),
                    "n": 500,
                    "s": 0
                }),
                cookie,
            )
            .await?;

        let playlist = body
            .get("playlist")
            .ok_or_else(|| "获取网易云歌单详情失败。".to_owned())?;
        let title = playlist
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("网易云歌单")
            .to_owned();
        let cover_url = normalize_https_url(playlist.get("coverImgUrl").and_then(Value::as_str));

        let mut tracks: Vec<TrackCandidate> = playlist
            .get("tracks")
            .and_then(Value::as_array)
            .map(|arr| arr.iter().filter_map(map_netease_song).collect())
            .unwrap_or_default();

        // If playlist has more trackIds than returned inline, batch-fetch up to 300 songs via song/detail
        if let Some(track_ids) = playlist.get("trackIds").and_then(Value::as_array) {
            if track_ids.len() > tracks.len() {
                let ids: Vec<i64> = track_ids
                    .iter()
                    .take(300)
                    .filter_map(|x| x.get("id").and_then(Value::as_i64))
                    .collect();
                if !ids.is_empty() {
                    let c_payload: Vec<Value> = ids.iter().map(|id| json!({ "id": id })).collect();
                    if let Ok((detail_body, _)) = self
                        .post_weapi(
                            "/v3/song/detail",
                            json!({ "c": serde_json::to_string(&c_payload).unwrap_or_default() }),
                            cookie,
                        )
                        .await
                    {
                        if let Some(songs) = detail_body.get("songs").and_then(Value::as_array) {
                            let full: Vec<TrackCandidate> =
                                songs.iter().filter_map(map_netease_song).collect();
                            if !full.is_empty() {
                                tracks = full;
                            }
                        }
                    }
                }
            }
        }

        Ok(ProviderPlaylistDetail {
            provider: "netease".to_owned(),
            provider_playlist_id: playlist_id.trim().to_owned(),
            title,
            cover_url,
            tracks,
        })
    }
}

fn map_netease_song(song: &Value) -> Option<TrackCandidate> {
    let id = song
        .get("id")
        .and_then(|v| v.as_i64().map(|n| n.to_string()).or_else(|| v.as_str().map(ToOwned::to_owned)))?;
    let title = song.get("name").and_then(Value::as_str)?.trim().to_owned();
    let artists: Vec<&str> = song
        .get("ar")
        .or_else(|| song.get("artists"))
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a.get("name").and_then(Value::as_str))
                .collect()
        })
        .unwrap_or_default();
    let artist = if artists.is_empty() {
        "未知歌手".to_owned()
    } else {
        artists.join(" / ")
    };
    let album = song
        .pointer("/al/name")
        .or_else(|| song.pointer("/album/name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let artwork_url = normalize_https_url(
        song.pointer("/al/picUrl")
            .or_else(|| song.pointer("/album/picUrl"))
            .and_then(Value::as_str),
    );
    let duration_ms = song
        .get("dt")
        .or_else(|| song.get("duration"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let quality = if song.get("hr").and_then(Value::as_object).is_some() {
        "hires"
    } else if song.get("sq").and_then(Value::as_object).is_some() {
        "lossless"
    } else {
        "exhigh"
    };

    Some(TrackCandidate {
        id: format!("netease:{id}"),
        provider: "netease".to_owned(),
        provider_track_id: id,
        title,
        artist,
        album,
        duration_ms,
        artwork_url,
        quality: Some(quality.to_owned()),
        bvid: None,
        cid: None,
        page_count: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn weapi_and_eapi_crypto_produce_valid_ciphertexts() {
        let (params, enc_sec_key) = weapi_encrypt(&json!({ "type": 1 }));
        assert!(!params.is_empty());
        assert_eq!(enc_sec_key.len(), 256);
        let eapi_hex = eapi_encrypt("/api/song/enhance/player/url/v1", &json!({ "ids": "[1]" }));
        assert!(!eapi_hex.is_empty());
        assert_eq!(eapi_hex.len() % 32, 0);
    }
}
