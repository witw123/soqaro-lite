use crate::providers::{
    normalize_https_url, ProviderAccountStatus, ProviderLyrics, ProviderPlaylistDetail,
    ProviderPlaylistSummary, QrPollResult, QrStartResult, ResolvedAudio, TrackCandidate,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::header::{COOKIE, LOCATION, ORIGIN, REFERER, SET_COOKIE, USER_AGENT};
use reqwest::redirect::Policy;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const QQ_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

fn hash33(input: &str) -> i64 {
    let mut e: i64 = 0;
    for ch in input.encode_utf16() {
        e = e.wrapping_add(e.wrapping_shl(5)).wrapping_add(ch as i64);
    }
    e & 2147483647
}

fn gtk_hash(p_skey: &str) -> i64 {
    let mut hash: i64 = 5381;
    for ch in p_skey.encode_utf16() {
        hash = hash.wrapping_add(hash.wrapping_shl(5)).wrapping_add(ch as i64);
    }
    hash & 2147483647
}

fn extract_cookie_value(cookie: &str, name: &str) -> Option<String> {
    for part in cookie.split(';') {
        if let Some((k, v)) = part.trim().split_once('=') {
            if k.trim() == name {
                let val = v.trim();
                if !val.is_empty() {
                    return Some(val.to_owned());
                }
            }
        }
    }
    None
}

fn extract_uin(cookie: &str) -> String {
    let raw = extract_cookie_value(cookie, "uin")
        .or_else(|| extract_cookie_value(cookie, "p_uin"))
        .or_else(|| extract_cookie_value(cookie, "wxuin"))
        .unwrap_or_else(|| "0".to_owned());
    let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        "0".to_owned()
    } else {
        digits
    }
}

fn collect_set_cookies(headers: &reqwest::header::HeaderMap, map: &mut HashMap<String, String>) {
    for raw in headers.get_all(SET_COOKIE) {
        if let Ok(text) = raw.to_str() {
            if let Some(first) = text.split(';').next() {
                if let Some((k, v)) = first.trim().split_once('=') {
                    let k = k.trim();
                    let v = v.trim();
                    if !k.is_empty() && !v.is_empty() {
                        map.insert(k.to_owned(), v.to_owned());
                    }
                }
            }
        }
    }
}

fn serialize_cookie_map(map: &HashMap<String, String>) -> String {
    map.iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("; ")
}

#[derive(Clone)]
struct QqQrSession {
    qrsig: String,
    ptqrtoken: i64,
}

pub struct QqMusicClient {
    http: reqwest::Client,
    no_redirect_http: reqwest::Client,
    qr_attempts: Mutex<HashMap<String, QqQrSession>>,
}

impl QqMusicClient {
    pub fn new() -> Result<Self, String> {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(6))
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| format!("failed to build QQ Music HTTP client: {e}"))?;
        let no_redirect_http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(6))
            .timeout(Duration::from_secs(20))
            .redirect(Policy::none())
            .build()
            .map_err(|e| format!("failed to build QQ Music OAuth client: {e}"))?;
        Ok(Self {
            http,
            no_redirect_http,
            qr_attempts: Mutex::new(HashMap::new()),
        })
    }

    pub async fn start_qr_login(&self) -> Result<QrStartResult, String> {
        let url = "https://ssl.ptlogin2.qq.com/ptqrshow?appid=716027609&e=2&l=M&s=3&d=72&v=4&t=0.9698127522807933&daid=383&pt_3rd_aid=100497308&u1=https%3A%2F%2Fgraph.qq.com%2Foauth2.0%2Flogin_jump";
        let res = self
            .http
            .get(url)
            .header(USER_AGENT, QQ_UA)
            .send()
            .await
            .map_err(|e| format!("获取 QQ 音乐登录二维码失败: {e}"))?;

        let mut cookies = HashMap::new();
        collect_set_cookies(res.headers(), &mut cookies);
        let qrsig = cookies
            .get("qrsig")
            .cloned()
            .ok_or_else(|| "QQ 登录未返回 qrsig 凭证。".to_owned())?;
        let ptqrtoken = hash33(&qrsig);
        let bytes = res.bytes().await.map_err(|e| format!("读取二维码图片失败: {e}"))?;
        let data_url = format!("data:image/png;base64,{}", STANDARD.encode(bytes));

        let attempt_id = uuid::Uuid::new_v4().simple().to_string();
        if let Ok(mut map) = self.qr_attempts.lock() {
            map.insert(attempt_id.clone(), QqQrSession { qrsig, ptqrtoken });
        }

        Ok(QrStartResult {
            provider: "qqmusic".to_owned(),
            attempt_id,
            qr_url: None,
            qr_image_data_url: Some(data_url),
        })
    }

    pub async fn poll_qr_login(
        &self,
        attempt_id: &str,
    ) -> Result<(QrPollResult, Option<String>), String> {
        let session = self
            .qr_attempts
            .lock()
            .ok()
            .and_then(|map| map.get(attempt_id).cloned())
            .ok_or_else(|| "二维码会话已失效，请重新生成。".to_owned())?;

        let check_url = format!(
            "https://ssl.ptlogin2.qq.com/ptqrlogin?u1=https%3A%2F%2Fgraph.qq.com%2Foauth2.0%2Flogin_jump&ptqrtoken={}&ptredirect=0&h=1&t=1&g=1&from_ui=1&ptlang=2052&action=0-0-1711022193435&js_ver=23111510&js_type=1&login_sig=du-YS1h8*0GqVqcrru0pXkpwVg2DYw-DtbFulJ62IgPf6vfiJe*4ONVrYc5hMUNE&pt_uistyle=40&aid=716027609&daid=383&pt_3rd_aid=100497308&&o1vId=3674fc47871e9c407d8838690b355408&pt_js_version=v1.48.1",
            session.ptqrtoken
        );
        let res = self
            .no_redirect_http
            .get(&check_url)
            .header(USER_AGENT, QQ_UA)
            .header(COOKIE, format!("qrsig={}", session.qrsig))
            .send()
            .await
            .map_err(|e| format!("轮询 QQ 登录状态失败: {e}"))?;

        let mut cookie_map = HashMap::new();
        collect_set_cookies(res.headers(), &mut cookie_map);
        let text = res.text().await.unwrap_or_default();

        if text.contains("已失效") {
            if let Ok(mut map) = self.qr_attempts.lock() {
                map.remove(attempt_id);
            }
            return Ok((
                QrPollResult {
                    status: "expired".to_owned(),
                    message: Some("二维码已失效，请刷新。".to_owned()),
                    account: None,
                },
                None,
            ));
        }

        if text.contains("认证中") {
            return Ok((
                QrPollResult {
                    status: "scanned".to_owned(),
                    message: Some("已扫码，请在手机 QQ 上确认登录".to_owned()),
                    account: None,
                },
                None,
            ));
        }

        if !text.contains("登录成功") {
            return Ok((
                QrPollResult {
                    status: "pending".to_owned(),
                    message: Some("请使用手机 QQ 扫码登录".to_owned()),
                    account: None,
                },
                None,
            ));
        }

        if let Ok(mut map) = self.qr_attempts.lock() {
            map.remove(attempt_id);
        }

        // Extract redirect check_sig URL from ptuiCB('0','0','https://...',...)
        let redirect_url = extract_first_http_quoted(&text)
            .ok_or_else(|| "QQ 登录回调地址解析失败。".to_owned())?;
        let sig_res = self
            .no_redirect_http
            .get(&redirect_url)
            .header(USER_AGENT, QQ_UA)
            .header(COOKIE, serialize_cookie_map(&cookie_map))
            .send()
            .await
            .map_err(|e| format!("QQ 登录换取票据失败: {e}"))?;
        collect_set_cookies(sig_res.headers(), &mut cookie_map);

        let p_skey = cookie_map
            .get("p_skey")
            .cloned()
            .ok_or_else(|| "QQ 登录未返回 p_skey。".to_owned())?;
        let gtk = gtk_hash(&p_skey);

        let form = reqwest::multipart::Form::new()
            .text("response_type", "code")
            .text("client_id", "100497308")
            .text(
                "redirect_uri",
                "https://y.qq.com/portal/wx_redirect.html?login_type=1&surl=https://y.qq.com/",
            )
            .text("scope", "get_user_info,get_app_friends")
            .text("state", "state")
            .text("switch", "")
            .text("from_ptlogin", "1")
            .text("src", "1")
            .text("update_auth", "1")
            .text("openapi", "1010_1030")
            .text("g_tk", gtk.to_string())
            .text("ui", uuid::Uuid::new_v4().to_string().to_uppercase());

        let auth_res = self
            .no_redirect_http
            .post("https://graph.qq.com/oauth2.0/authorize")
            .header(USER_AGENT, QQ_UA)
            .header(COOKIE, serialize_cookie_map(&cookie_map))
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("QQ OAuth 授权失败: {e}"))?;
        collect_set_cookies(auth_res.headers(), &mut cookie_map);

        let location = auth_res
            .headers()
            .get(LOCATION)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| "QQ OAuth 未返回重定向地址。".to_owned())?;
        let code = extract_query_param(location, "code")
            .ok_or_else(|| "QQ OAuth 未返回授权码。".to_owned())?;

        let fcg_body = serde_json::to_string(&json!({
            "comm": { "g_tk": gtk, "platform": "yqq", "ct": 24, "cv": 0 },
            "req": {
                "module": "QQConnectLogin.LoginServer",
                "method": "QQLogin",
                "param": { "code": code }
            }
        }))
        .unwrap_or_default();

        let login_res = self
            .http
            .post("https://u.y.qq.com/cgi-bin/musicu.fcg")
            .header(USER_AGENT, QQ_UA)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .header(COOKIE, serialize_cookie_map(&cookie_map))
            .body(fcg_body)
            .send()
            .await
            .map_err(|e| format!("换取 QQ 音乐登录态失败: {e}"))?;
        collect_set_cookies(login_res.headers(), &mut cookie_map);

        let final_cookie = serialize_cookie_map(&cookie_map);
        let uin = extract_uin(&final_cookie);
        let nickname = extract_qq_nickname(&text).unwrap_or_else(|| format!("QQ 用户 {uin}"));
        let avatar_url = if uin != "0" {
            Some(format!("https://q.qlogo.cn/headimg_dl?dst_uin={uin}&spec=140"))
        } else {
            None
        };

        Ok((
            QrPollResult {
                status: "connected".to_owned(),
                message: Some("QQ 音乐登录成功".to_owned()),
                account: Some(ProviderAccountStatus {
                    provider: "qqmusic".to_owned(),
                    connected: true,
                    user_id: Some(uin),
                    nickname: Some(nickname),
                    avatar_url,
                }),
            },
            Some(final_cookie),
        ))
    }

    pub async fn search_tracks(
        &self,
        keywords: &str,
        limit: u32,
        page: u32,
        cookie: &str,
    ) -> Result<Vec<TrackCandidate>, String> {
        let uin = extract_uin(cookie);
        let payload = json!({
            "comm": { "ct": "19", "cv": "1859", "uin": uin },
            "req": {
                "method": "DoSearchForQQMusicDesktop",
                "module": "music.search.SearchCgiService",
                "param": {
                    "grp": 1,
                    "num_per_page": limit.clamp(1, 50),
                    "page_num": page.max(1),
                    "query": keywords.trim(),
                    "search_type": 0
                }
            }
        });

        let res = self
            .http
            .post("https://u.y.qq.com/cgi-bin/musicu.fcg")
            .header(USER_AGENT, QQ_UA)
            .header(ORIGIN, "https://y.qq.com")
            .header(REFERER, "https://y.qq.com/")
            .header(COOKIE, cookie)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("QQ 音乐搜索失败: {e}"))?;

        let body: Value = res.json().await.map_err(|e| format!("解析 QQ 音乐搜索结果失败: {e}"))?;
        let songs = body
            .pointer("/req/data/body/song/list")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        Ok(songs.iter().filter_map(map_qq_song).collect())
    }

    pub async fn resolve_audio_url(
        &self,
        songmid: &str,
        quality: &str,
        cookie: &str,
    ) -> Result<ResolvedAudio, String> {
        let uin = extract_uin(cookie);
        let authst = extract_cookie_value(cookie, "qqmusic_key");
        let guid = "1429839143";

        let tiers: &[(&str, &str, &str, &str)] = match quality {
            "hires" | "lossless" => &[
                ("F000", ".flac", "audio/flac", "lossless"),
                ("M800", ".mp3", "audio/mpeg", "exhigh"),
                ("M500", ".mp3", "audio/mpeg", "high"),
                ("C400", ".m4a", "audio/mp4", "standard"),
            ],
            "exhigh" => &[
                ("M800", ".mp3", "audio/mpeg", "exhigh"),
                ("M500", ".mp3", "audio/mpeg", "high"),
                ("C400", ".m4a", "audio/mp4", "standard"),
            ],
            "high" => &[
                ("M500", ".mp3", "audio/mpeg", "high"),
                ("C400", ".m4a", "audio/mp4", "standard"),
            ],
            _ => &[
                ("C400", ".m4a", "audio/mp4", "standard"),
                ("M500", ".mp3", "audio/mpeg", "high"),
            ],
        };

        let mid = songmid.trim();
        for &(prefix, suffix, mime, label) in tiers {
            let filename = format!("{prefix}{mid}{mid}{suffix}");
            let mut param = json!({
                "filename": [filename],
                "guid": guid,
                "songmid": [mid],
                "songtype": [0],
                "uin": uin,
                "loginflag": 1,
                "platform": "20"
            });
            if let Some(ref key) = authst {
                param["authst"] = Value::String(key.clone());
            }

            let req_body = json!({
                "req_0": {
                    "module": "vkey.GetVkeyServer",
                    "method": "CgiGetVkey",
                    "param": param
                },
                "loginUin": uin,
                "comm": { "uin": uin, "format": "json", "ct": 24, "cv": 0 }
            });

            if let Ok(res) = self
                .http
                .post("https://u.y.qq.com/cgi-bin/musicu.fcg")
                .header(USER_AGENT, QQ_UA)
                .header(ORIGIN, "https://y.qq.com")
                .header(REFERER, "https://y.qq.com/")
                .header(COOKIE, cookie)
                .json(&req_body)
                .send()
                .await
            {
                if let Ok(body) = res.json::<Value>().await {
                    let sip = body
                        .pointer("/req_0/data/sip")
                        .and_then(Value::as_array)
                        .and_then(|arr| {
                            arr.iter()
                                .filter_map(Value::as_str)
                                .find(|u| !u.is_empty() && !u.starts_with("http://ws"))
                                .or_else(|| arr.iter().filter_map(Value::as_str).find(|u| !u.is_empty()))
                        })
                        .unwrap_or("https://isure.stream.qqmusic.qq.com/");
                    if let Some(purl) = body
                        .pointer("/req_0/data/midurlinfo/0/purl")
                        .and_then(Value::as_str)
                        .filter(|s| !s.is_empty())
                    {
                        let domain = sip.trim_end_matches('/');
                        let path = purl.trim_start_matches('/');
                        let url = normalize_https_url(Some(&format!("{domain}/{path}")))
                            .unwrap_or_else(|| format!("{domain}/{path}"));
                        return Ok(ResolvedAudio {
                            url,
                            mime_type: mime.to_owned(),
                            quality: label.to_owned(),
                            requires_referer: false,
                        });
                    }
                }
            }
        }

        Err("未能获取 QQ 音乐播放直链，可能受限于 VIP 版权或登录已过期。".to_owned())
    }

    pub async fn get_lyrics(&self, songmid: &str, cookie: &str) -> Result<ProviderLyrics, String> {
        let uin = extract_uin(cookie);
        let payload = json!({
            "comm": { "uin": uin, "format": "json", "ct": 24, "cv": 0 },
            "req_0": {
                "module": "music.musichallSong.PlayLyricInfo",
                "method": "GetPlayLyricInfo",
                "param": {
                    "songMID": songmid.trim(),
                    "songID": 0,
                    "trans_t": 1,
                    "roma_t": 1,
                    "qrc_t": 1,
                    "crypt": 0,
                    "lrc_t": 1,
                    "interval": 0
                }
            }
        });

        let res = self
            .http
            .post("https://u.y.qq.com/cgi-bin/musicu.fcg")
            .header(USER_AGENT, QQ_UA)
            .header(ORIGIN, "https://y.qq.com")
            .header(REFERER, "https://y.qq.com/portal/player.html")
            .header(COOKIE, cookie)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("获取 QQ 音乐歌词失败: {e}"))?;

        let body: Value = res.json().await.map_err(|e| format!("解析 QQ 音乐歌词失败: {e}"))?;
        let data = body.pointer("/req_0/data");

        let decode_b64 = |key: &str| -> Option<String> {
            let raw = data?.get(key)?.as_str()?.trim();
            if raw.is_empty() {
                return None;
            }
            if raw.contains('[') {
                return Some(raw.to_owned());
            }
            STANDARD
                .decode(raw)
                .ok()
                .and_then(|bytes| String::from_utf8(bytes).ok())
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
        };

        Ok(ProviderLyrics {
            plain_lyric: decode_b64("lyric"),
            word_synced_lyric: decode_b64("qrc"),
            translated_lyric: decode_b64("trans"),
            romanized_lyric: decode_b64("roma"),
        })
    }

    pub async fn list_user_playlists(
        &self,
        user_id: &str,
        cookie: &str,
    ) -> Result<Vec<ProviderPlaylistSummary>, String> {
        let uin = if user_id.trim().is_empty() {
            extract_uin(cookie)
        } else {
            user_id.trim().to_owned()
        };
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let url = format!(
            "https://c.y.qq.com/rsc/fcgi-bin/fcg_get_profile_homepage.fcg?_={ts}&cv=4747474&ct=24&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0&uin={uin}&g_tk=0&cid=205360838&userid={uin}&reqfrom=1&reqtype=0&hostUin=0&loginUin={uin}"
        );
        let res = self
            .http
            .get(&url)
            .header(USER_AGENT, QQ_UA)
            .header(REFERER, format!("https://y.qq.com/portal/profile.html?uin={uin}"))
            .header(COOKIE, cookie)
            .send()
            .await
            .map_err(|e| format!("获取 QQ 音乐歌单失败: {e}"))?;

        let body: Value = res.json().await.map_err(|e| format!("解析 QQ 音乐歌单失败: {e}"))?;
        let mut playlists = Vec::new();

        if let Some(mymusic) = body.pointer("/data/mymusic").and_then(Value::as_array) {
            for item in mymusic {
                if let Some(id) = item.get("id").and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))) {
                    if id > 0 {
                        playlists.push(ProviderPlaylistSummary {
                            provider: "qqmusic".to_owned(),
                            provider_playlist_id: id.to_string(),
                            title: item
                                .get("title")
                                .and_then(Value::as_str)
                                .unwrap_or("我喜欢的音乐")
                                .to_owned(),
                            cover_url: normalize_https_url(item.get("picurl").and_then(Value::as_str)),
                            track_count: item.get("num0").and_then(Value::as_u64).unwrap_or(0) as usize,
                            creator: None,
                        });
                    }
                }
            }
        }

        if let Some(created) = body.pointer("/data/mydiss/list").and_then(Value::as_array) {
            for item in created {
                if let Some(id) = item.get("dissid").and_then(|v| v.as_u64().map(|n| n.to_string()).or_else(|| v.as_str().map(ToOwned::to_owned))) {
                    playlists.push(ProviderPlaylistSummary {
                        provider: "qqmusic".to_owned(),
                        provider_playlist_id: id,
                        title: item
                            .get("title")
                            .and_then(Value::as_str)
                            .unwrap_or("QQ 音乐歌单")
                            .to_owned(),
                        cover_url: normalize_https_url(item.get("picurl").and_then(Value::as_str)),
                        track_count: item
                            .get("subtitle")
                            .and_then(Value::as_str)
                            .and_then(|s| s.split('首').next()?.trim().parse::<usize>().ok())
                            .unwrap_or(0),
                        creator: None,
                    });
                }
            }
        }

        Ok(playlists)
    }

    pub async fn get_playlist_detail(
        &self,
        disstid: &str,
        cookie: &str,
    ) -> Result<ProviderPlaylistDetail, String> {
        let url = format!(
            "https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?disstid={}&format=json&outCharset=utf-8&type=1&json=1&utf8=1&onlysong=0&new_format=1",
            disstid.trim()
        );
        let res = self
            .http
            .get(&url)
            .header(USER_AGENT, QQ_UA)
            .header(REFERER, "https://y.qq.com/")
            .header(COOKIE, cookie)
            .send()
            .await
            .map_err(|e| format!("获取 QQ 音乐歌单详情失败: {e}"))?;

        let body: Value = res.json().await.map_err(|e| format!("解析 QQ 音乐歌单详情失败: {e}"))?;
        let cd = body
            .pointer("/cdlist/0")
            .ok_or_else(|| "QQ 音乐歌单详情为空。".to_owned())?;
        let title = cd
            .get("dissname")
            .and_then(Value::as_str)
            .unwrap_or("QQ 音乐歌单")
            .to_owned();
        let cover_url = normalize_https_url(cd.get("logo").and_then(Value::as_str));
        let tracks = cd
            .get("songlist")
            .and_then(Value::as_array)
            .map(|arr| arr.iter().filter_map(map_qq_song).collect())
            .unwrap_or_default();

        Ok(ProviderPlaylistDetail {
            provider: "qqmusic".to_owned(),
            provider_playlist_id: disstid.trim().to_owned(),
            title,
            cover_url,
            tracks,
        })
    }
}

fn map_qq_song(song: &Value) -> Option<TrackCandidate> {
    let mid = song
        .get("mid")
        .or_else(|| song.get("songmid"))
        .and_then(Value::as_str)?
        .trim()
        .to_owned();
    if mid.is_empty() {
        return None;
    }
    let title = song
        .get("name")
        .or_else(|| song.get("title"))
        .or_else(|| song.get("songname"))
        .and_then(Value::as_str)?
        .trim()
        .to_owned();
    let singers: Vec<&str> = song
        .get("singer")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|s| s.get("name").and_then(Value::as_str))
                .collect()
        })
        .unwrap_or_default();
    let artist = if singers.is_empty() {
        "未知歌手".to_owned()
    } else {
        singers.join(" / ")
    };
    let album = song
        .pointer("/album/name")
        .or_else(|| song.get("albumname"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let album_mid = song
        .pointer("/album/mid")
        .or_else(|| song.get("albummid"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty());
    let artwork_url = album_mid
        .map(|am| format!("https://y.gtimg.cn/music/photo_new/T002R300x300M000{am}.jpg"));
    let interval_sec = song
        .get("interval")
        .and_then(Value::as_u64)
        .unwrap_or(0);

    let has_flac = song.pointer("/file/size_flac").and_then(Value::as_u64).unwrap_or(0) > 0;
    let has_320 = song.pointer("/file/size_320mp3").and_then(Value::as_u64).unwrap_or(0) > 0;
    let quality = if has_flac {
        "lossless"
    } else if has_320 {
        "exhigh"
    } else {
        "high"
    };

    Some(TrackCandidate {
        id: format!("qqmusic:{mid}"),
        provider: "qqmusic".to_owned(),
        provider_track_id: mid,
        title,
        artist,
        album,
        duration_ms: interval_sec * 1000,
        artwork_url,
        quality: Some(quality.to_owned()),
        bvid: None,
        cid: None,
        page_count: None,
    })
}

fn extract_first_http_quoted(text: &str) -> Option<String> {
    let start = text.find("'http")?;
    let rest = &text[start + 1..];
    let end = rest.find('\'')?;
    Some(rest[..end].to_owned())
}

fn extract_qq_nickname(text: &str) -> Option<String> {
    // ptuiCB('0','0','url','0','登录成功！', 'nickname')
    let parts: Vec<&str> = text.split('\'').collect();
    if parts.len() >= 12 {
        let nick = parts[11].trim();
        if !nick.is_empty() {
            return Some(nick.to_owned());
        }
    }
    None
}

fn extract_query_param(url: &str, key: &str) -> Option<String> {
    let query = url.split_once('?')?.1;
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key && !v.is_empty() {
                return Some(v.to_owned());
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash33_and_gtk_match_qq_algorithm() {
        assert_eq!(hash33("abc"), ((0i64 + 97) * 33 + 98) * 33 + 99);
        assert!(gtk_hash("sample_p_skey") > 0);
    }
}
