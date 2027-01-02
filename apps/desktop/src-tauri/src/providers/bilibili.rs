use crate::bilibili_playurl::{BilibiliAudioQuality, BilibiliPlaybackRuntime};
use crate::bilibili_wbi::{sign_parameters, BILIBILI_DESKTOP_UA, BILIBILI_REFERER};
use crate::providers::{
    clean_bilibili_title, normalize_https_url, parse_colon_duration_ms, strip_html_tags,
    BilibiliVideoParts, ResolvedAudio, TrackCandidate,
};
use reqwest::header::{ACCEPT_ENCODING, COOKIE, REFERER, USER_AGENT};
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const SEARCH_WBI_URL: &str = "https://api.bilibili.com/x/web-interface/wbi/search/type";
const VIEW_PUBLIC_URL: &str = "https://api.bilibili.com/x/web-interface/view";

fn unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

pub struct BilibiliCatalogClient {
    http: reqwest::Client,
    playback: Arc<BilibiliPlaybackRuntime>,
}

impl BilibiliCatalogClient {
    pub fn new(playback: Arc<BilibiliPlaybackRuntime>) -> Result<Self, String> {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(6))
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| format!("failed to build Bilibili catalog client: {e}"))?;
        Ok(Self { http, playback })
    }

    pub async fn search_tracks(
        &self,
        keyword: &str,
        page: u32,
        page_size: u32,
    ) -> Result<Vec<TrackCandidate>, String> {
        let trimmed = keyword.trim();
        if trimmed.is_empty() {
            return Ok(Vec::new());
        }

        // Direct BV link / BV ID lookup
        if let Some(bvid) = extract_bvid(trimmed) {
            let parts = self.get_video_parts(&bvid).await?;
            return Ok(parts.parts);
        }

        let (cookie_header, mixin_key) = self.playback.guest_cookie_and_wbi().await?;
        let mut params = BTreeMap::new();
        params.insert("search_type".to_owned(), "video".to_owned());
        params.insert("keyword".to_owned(), trimmed.to_owned());
        params.insert("page".to_owned(), page.max(1).to_string());
        params.insert("page_size".to_owned(), page_size.clamp(1, 30).to_string());
        let query = sign_parameters(params, &mixin_key, unix_secs());

        let url = format!("{SEARCH_WBI_URL}?{query}");
        let res = self
            .http
            .get(&url)
            .header(USER_AGENT, BILIBILI_DESKTOP_UA)
            .header(REFERER, BILIBILI_REFERER)
            .header(ACCEPT_ENCODING, "gzip")
            .header(COOKIE, cookie_header)
            .send()
            .await
            .map_err(|e| format!("B 站搜索请求失败: {e}"))?;

        if !res.status().is_success() {
            return Err(format!("B 站搜索返回状态码 {}", res.status().as_u16()));
        }
        let body: Value = res.json().await.map_err(|e| format!("解析 B 站搜索结果失败: {e}"))?;
        if body.get("code").and_then(Value::as_i64).unwrap_or(-1) != 0 {
            let msg = body.get("message").and_then(Value::as_str).unwrap_or("B 站检索受限");
            return Err(format!("B 站检索失败: {msg}"));
        }

        let list = body
            .pointer("/data/result")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        let mut items = Vec::with_capacity(list.len());
        for entry in list {
            let Some(bvid) = entry.get("bvid").and_then(Value::as_str).filter(|s| !s.is_empty()) else {
                continue;
            };
            let raw_title = entry.get("title").and_then(Value::as_str).unwrap_or("");
            let raw_author = entry.get("author").and_then(Value::as_str).unwrap_or("未知UP主");
            let duration_str = entry.get("duration").and_then(Value::as_str).unwrap_or("0:00");
            let pic = normalize_https_url(entry.get("pic").and_then(Value::as_str));

            let clean_raw = strip_html_tags(raw_title);
            let (title, artist) = clean_bilibili_title(&clean_raw, raw_author);
            let duration_ms = parse_colon_duration_ms(duration_str);
            let inferred_pages = infer_page_count(&clean_raw, duration_ms);

            items.push(TrackCandidate {
                id: format!("bilibili:{bvid}"),
                provider: "bilibili".to_owned(),
                provider_track_id: bvid.to_owned(),
                title: if title.is_empty() { clean_raw } else { title },
                artist: if artist.is_empty() {
                    raw_author.to_owned()
                } else {
                    artist
                },
                album: None,
                duration_ms,
                artwork_url: pic,
                quality: Some("exhigh".to_owned()),
                bvid: Some(bvid.to_owned()),
                cid: None,
                page_count: inferred_pages,
            });
        }
        Ok(items)
    }

    pub async fn get_video_parts(&self, bvid: &str) -> Result<BilibiliVideoParts, String> {
        let bvid = bvid.trim();
        let (cookie_header, _) = self.playback.guest_cookie_and_wbi().await.unwrap_or_default();
        let url = format!("{VIEW_PUBLIC_URL}?bvid={bvid}");
        let mut req = self
            .http
            .get(&url)
            .header(USER_AGENT, BILIBILI_DESKTOP_UA)
            .header(REFERER, BILIBILI_REFERER);
        if !cookie_header.is_empty() {
            req = req.header(COOKIE, cookie_header);
        }
        let res = req.send().await.map_err(|e| format!("获取 B 站视频详情失败: {e}"))?;
        let body: Value = res.json().await.map_err(|e| format!("解析 B 站视频详情失败: {e}"))?;
        if body.get("code").and_then(Value::as_i64).unwrap_or(-1) != 0 {
            let msg = body.get("message").and_then(Value::as_str).unwrap_or("视频不存在或不可访问");
            return Err(format!("获取 B 站分P失败: {msg}"));
        }

        let data = body.get("data").ok_or_else(|| "B 站视频详情为空".to_owned())?;
        let raw_title = data.get("title").and_then(Value::as_str).unwrap_or(bvid);
        let owner_name = data
            .pointer("/owner/name")
            .and_then(Value::as_str)
            .unwrap_or("未知UP主");
        let artwork_url = normalize_https_url(data.get("pic").and_then(Value::as_str));
        let (album_title, main_artist) = clean_bilibili_title(raw_title, owner_name);

        let pages = data
            .get("pages")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        if pages.len() > 1 {
            let page_count = pages.len();
            let mut parts = Vec::with_capacity(page_count);
            for (idx, page) in pages.iter().enumerate() {
                let cid = page.get("cid").and_then(Value::as_u64).unwrap_or(0);
                if cid == 0 {
                    continue;
                }
                let part_name = page.get("part").and_then(Value::as_str).unwrap_or("");
                let duration_sec = page.get("duration").and_then(Value::as_u64).unwrap_or(0);
                let (part_title, part_artist) = if !part_name.trim().is_empty() {
                    clean_bilibili_title(part_name, &main_artist)
                } else {
                    (album_title.clone(), main_artist.clone())
                };
                let track_ref = format!("{bvid}:{cid}");
                parts.push(TrackCandidate {
                    id: format!("bilibili:{track_ref}"),
                    provider: "bilibili".to_owned(),
                    provider_track_id: track_ref,
                    title: if part_title.is_empty() {
                        format!("P{}", idx + 1)
                    } else {
                        part_title
                    },
                    artist: if part_artist.is_empty() {
                        owner_name.to_owned()
                    } else {
                        part_artist
                    },
                    album: Some(album_title.clone()),
                    duration_ms: duration_sec * 1000,
                    artwork_url: artwork_url.clone(),
                    quality: Some("exhigh".to_owned()),
                    bvid: Some(bvid.to_owned()),
                    cid: Some(cid),
                    page_count: Some(1),
                });
            }

            return Ok(BilibiliVideoParts {
                bvid: bvid.to_owned(),
                title: album_title,
                artist: main_artist,
                artwork_url,
                page_count: parts.len(),
                parts,
            });
        }

        // Bilibili UGC collection (合集 / ugc_season)
        if let Some(season_parts) = extract_ugc_season_parts(data, bvid, owner_name, &main_artist, &artwork_url) {
            return Ok(season_parts);
        }

        let mut parts = Vec::with_capacity(pages.len());
        for (idx, page) in pages.iter().enumerate() {
            let cid = page.get("cid").and_then(Value::as_u64).unwrap_or(0);
            if cid == 0 {
                continue;
            }
            let duration_sec = page.get("duration").and_then(Value::as_u64).unwrap_or(0);
            let track_ref = format!("{bvid}:{cid}");
            parts.push(TrackCandidate {
                id: format!("bilibili:{track_ref}"),
                provider: "bilibili".to_owned(),
                provider_track_id: track_ref,
                title: if album_title.is_empty() {
                    format!("P{}", idx + 1)
                } else {
                    album_title.clone()
                },
                artist: if main_artist.is_empty() {
                    owner_name.to_owned()
                } else {
                    main_artist.clone()
                },
                album: None,
                duration_ms: duration_sec * 1000,
                artwork_url: artwork_url.clone(),
                quality: Some("exhigh".to_owned()),
                bvid: Some(bvid.to_owned()),
                cid: Some(cid),
                page_count: Some(1),
            });
        }

        Ok(BilibiliVideoParts {
            bvid: bvid.to_owned(),
            title: album_title,
            artist: main_artist,
            artwork_url,
            page_count: parts.len(),
            parts,
        })
    }

    pub async fn resolve_local_stream(
        &self,
        provider_track_id: &str,
        quality: Option<&str>,
    ) -> Result<ResolvedAudio, String> {
        let (bvid, cid) = parse_bvid_cid(provider_track_id)?;
        let q = BilibiliAudioQuality::from_optional_str(quality);
        let prepared = self.playback.prepare_audio(&bvid, cid, q).await?;
        Ok(ResolvedAudio {
            url: prepared.stream_url,
            mime_type: prepared.mime_type,
            quality: match prepared.audio_id {
                Some(30280) => "exhigh".to_owned(),
                Some(30232) => "high".to_owned(),
                Some(30216) => "standard".to_owned(),
                _ => "standard".to_owned(),
            },
            requires_referer: false,
        })
    }

    pub async fn resolve_lan_token(
        &self,
        provider_track_id: &str,
        quality: Option<&str>,
    ) -> Result<(String, String, String), String> {
        let (bvid, cid) = parse_bvid_cid(provider_track_id)?;
        let q = BilibiliAudioQuality::from_optional_str(quality);
        let prepared = self.playback.prepare_audio(&bvid, cid, q).await?;
        let token = prepared
            .stream_url
            .rsplit('/')
            .next()
            .ok_or_else(|| "missing stream token".to_owned())?
            .to_owned();
        let direct_url = self
            .playback
            .proxy_state()
            .lookup_url(&token)
            .await
            .unwrap_or_default();
        Ok((token, direct_url, prepared.mime_type))
    }

    pub fn proxy_state(&self) -> crate::bilibili_proxy::BilibiliProxyState {
        self.playback.proxy_state()
    }
}

pub fn parse_bvid_cid(provider_track_id: &str) -> Result<(String, Option<u64>), String> {
    let trimmed = provider_track_id.trim();
    if let Some((bvid, raw_cid)) = trimmed.split_once(':') {
        let cid = raw_cid.trim().parse::<u64>().ok().filter(|v| *v > 0);
        Ok((bvid.trim().to_owned(), cid))
    } else if !trimmed.is_empty() {
        Ok((trimmed.to_owned(), None))
    } else {
        Err("无效的 B 站曲目标识".to_owned())
    }
}

fn extract_bvid(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    for i in 0..bytes.len().saturating_sub(11) {
        if bytes[i] == b'B' && bytes[i + 1] == b'V' {
            let candidate = &input[i..i + 12];
            if candidate[2..].bytes().all(|b| b.is_ascii_alphanumeric()) {
                return Some(candidate.to_owned());
            }
        }
    }
    None
}

fn extract_ugc_season_parts(
    data: &Value,
    fallback_bvid: &str,
    owner_name: &str,
    main_artist: &str,
    fallback_cover: &Option<String>,
) -> Option<BilibiliVideoParts> {
    let season = data.get("ugc_season")?;
    let sections = season.get("sections").and_then(Value::as_array)?;
    let season_title = season
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback_bvid)
        .to_owned();
    let season_cover = normalize_https_url(season.get("cover").and_then(Value::as_str))
        .or_else(|| fallback_cover.clone());

    let mut parts = Vec::new();
    for section in sections {
        let Some(episodes) = section.get("episodes").and_then(Value::as_array) else {
            continue;
        };
        for (idx, ep) in episodes.iter().enumerate() {
            let ep_bvid = ep
                .get("bvid")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(fallback_bvid);
            let ep_cid = ep
                .get("cid")
                .and_then(Value::as_u64)
                .or_else(|| ep.pointer("/page/cid").and_then(Value::as_u64))
                .unwrap_or(0);
            let raw_ep_title = ep
                .get("title")
                .and_then(Value::as_str)
                .or_else(|| ep.pointer("/arc/title").and_then(Value::as_str))
                .unwrap_or("");
            let duration_sec = ep
                .pointer("/arc/duration")
                .and_then(Value::as_u64)
                .or_else(|| ep.pointer("/page/duration").and_then(Value::as_u64))
                .unwrap_or(0);
            let ep_cover = normalize_https_url(ep.pointer("/arc/pic").and_then(Value::as_str))
                .or_else(|| season_cover.clone());

            let (clean_title, clean_artist) = clean_bilibili_title(raw_ep_title, main_artist);
            let track_ref = if ep_cid > 0 {
                format!("{ep_bvid}:{ep_cid}")
            } else {
                ep_bvid.to_owned()
            };

            parts.push(TrackCandidate {
                id: format!("bilibili:{track_ref}"),
                provider: "bilibili".to_owned(),
                provider_track_id: track_ref,
                title: if clean_title.is_empty() {
                    format!("P{}", idx + 1)
                } else {
                    clean_title
                },
                artist: if clean_artist.is_empty() {
                    owner_name.to_owned()
                } else {
                    clean_artist
                },
                album: Some(season_title.clone()),
                duration_ms: duration_sec * 1000,
                artwork_url: ep_cover,
                quality: Some("exhigh".to_owned()),
                bvid: Some(ep_bvid.to_owned()),
                cid: if ep_cid > 0 { Some(ep_cid) } else { None },
                page_count: Some(1),
            });
        }
    }

    if parts.len() <= 1 {
        return None;
    }

    Some(BilibiliVideoParts {
        bvid: fallback_bvid.to_owned(),
        title: season_title,
        artist: if main_artist.is_empty() {
            owner_name.to_owned()
        } else {
            main_artist.to_owned()
        },
        artwork_url: season_cover,
        page_count: parts.len(),
        parts,
    })
}

fn infer_page_count(title: &str, duration_ms: u64) -> Option<usize> {
    if duration_ms > 10 * 60 * 1000
        || title.contains("合集")
        || title.contains("精选")
        || title.contains("歌单")
        || title.contains("首")
        || title.contains("全集")
        || title.contains("专辑")
        || title.contains("串烧")
        || title.contains("演唱会")
    {
        return Some(2);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn extracts_ugc_season_episodes_when_single_page() {
        let data = json!({
            "title": "枫",
            "pic": "http://example.com/main.jpg",
            "ugc_season": {
                "title": "周杰伦精选歌单合集",
                "cover": "http://example.com/season.jpg",
                "sections": [
                    {
                        "episodes": [
                            {
                                "bvid": "BV1111111111",
                                "cid": 1001,
                                "title": "枫",
                                "arc": { "duration": 275, "pic": "http://example.com/ep1.jpg" }
                            },
                            {
                                "bvid": "BV2222222222",
                                "cid": 1002,
                                "title": "夜曲",
                                "arc": { "duration": 226, "pic": "http://example.com/ep2.jpg" }
                            }
                        ]
                    }
                ]
            }
        });
        let extracted = extract_ugc_season_parts(&data, "BV1111111111", "音乐合集", "周杰伦", &None)
            .expect("should extract season episodes");
        assert_eq!(extracted.title, "周杰伦精选歌单合集");
        assert_eq!(extracted.page_count, 2);
        assert_eq!(extracted.parts[0].provider_track_id, "BV1111111111:1001");
        assert_eq!(extracted.parts[1].provider_track_id, "BV2222222222:1002");
        assert_eq!(extracted.parts[1].duration_ms, 226_000);
    }
}
