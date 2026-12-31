pub mod bilibili;
pub mod netease;
pub mod qqmusic;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackCandidate {
    pub id: String,
    pub provider: String,
    pub provider_track_id: String,
    pub title: String,
    pub artist: String,
    #[serde(default)]
    pub album: Option<String>,
    pub duration_ms: u64,
    #[serde(default)]
    pub artwork_url: Option<String>,
    #[serde(default)]
    pub quality: Option<String>,
    #[serde(default)]
    pub bvid: Option<String>,
    #[serde(default)]
    pub cid: Option<u64>,
    #[serde(default)]
    pub page_count: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BilibiliVideoParts {
    pub bvid: String,
    pub title: String,
    pub artist: String,
    pub artwork_url: Option<String>,
    pub page_count: usize,
    pub parts: Vec<TrackCandidate>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedAudio {
    pub url: String,
    pub mime_type: String,
    pub quality: String,
    #[serde(default)]
    pub requires_referer: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderLyrics {
    pub plain_lyric: Option<String>,
    pub word_synced_lyric: Option<String>,
    pub translated_lyric: Option<String>,
    pub romanized_lyric: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderAccountStatus {
    pub provider: String,
    pub connected: bool,
    pub user_id: Option<String>,
    pub nickname: Option<String>,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrStartResult {
    pub provider: String,
    pub attempt_id: String,
    pub qr_url: Option<String>,
    pub qr_image_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrPollResult {
    pub status: String, // "pending" | "scanned" | "connected" | "expired" | "failed"
    pub message: Option<String>,
    pub account: Option<ProviderAccountStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderPlaylistSummary {
    pub provider: String,
    pub provider_playlist_id: String,
    pub title: String,
    pub cover_url: Option<String>,
    pub track_count: usize,
    pub creator: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderPlaylistDetail {
    pub provider: String,
    pub provider_playlist_id: String,
    pub title: String,
    pub cover_url: Option<String>,
    pub tracks: Vec<TrackCandidate>,
}

pub fn decode_html_entities(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&nbsp;", " ")
}

pub fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    decode_html_entities(&out).trim().to_owned()
}

pub fn normalize_https_url(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix("//") {
        Some(format!("https://{rest}"))
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        Some(format!("https://{rest}"))
    } else {
        Some(trimmed.to_owned())
    }
}

pub fn parse_colon_duration_ms(raw: &str) -> u64 {
    let parts: Vec<u64> = raw
        .trim()
        .split(':')
        .filter_map(|p| p.trim().parse::<u64>().ok())
        .collect();
    match parts.as_slice() {
        [m, s] => (m * 60 + s) * 1000,
        [h, m, s] => (h * 3600 + m * 60 + s) * 1000,
        _ => 0,
    }
}

pub fn clean_bilibili_title(raw_title: &str, raw_uploader: &str) -> (String, String) {
    let cleaned = strip_html_tags(raw_title);
    let uploader = raw_uploader.trim();
    if let Some(start) = cleaned.find('《') {
        if let Some(end_rel) = cleaned[start + '《'.len_utf8()..].find('》') {
            let song = cleaned[start + '《'.len_utf8()..start + '《'.len_utf8() + end_rel]
                .trim()
                .to_owned();
            if !song.is_empty() {
                let prefix = cleaned[..start]
                    .trim_matches(|c: char| c.is_whitespace() || matches!(c, '-' | '—' | '|' | '/' | '【' | '】'))
                    .trim();
                let artist = if !prefix.is_empty() && prefix.chars().count() <= 24 {
                    prefix.to_owned()
                } else {
                    uploader.to_owned()
                };
                return (song, artist);
            }
        }
    }
    if let Some((left, right)) = cleaned.split_once(" - ") {
        let p1 = left.trim();
        let p2 = right.trim();
        if !p1.is_empty() && !p2.is_empty() {
            if !uploader.is_empty()
                && (p2.to_lowercase().contains(&uploader.to_lowercase())
                    || uploader.to_lowercase().contains(&p2.to_lowercase()))
            {
                return (p1.to_owned(), p2.to_owned());
            }
            return (p2.to_owned(), p1.to_owned());
        }
    }
    (cleaned, uploader.to_owned())
}
