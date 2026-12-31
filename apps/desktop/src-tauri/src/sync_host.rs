use crate::bilibili_proxy::bilibili_stream_router;
use crate::providers::bilibili::BilibiliCatalogClient;
use crate::providers::netease::NeteaseClient;
use crate::providers::qqmusic::QqMusicClient;
use crate::storage::LocalDatabase;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use serde::Deserialize;
use std::path::PathBuf;
use std::sync::Arc;
use sync_room_server::{
    discover_lan_hosts, DiscoveredSyncHost, SyncHostInfo, SyncRoomServerConfig,
    SyncRoomServerHandle, SyncTrack, DEFAULT_SYNC_PORT,
};
use tokio::sync::Mutex;

#[derive(Clone)]
pub struct LanProviderHub {
    pub db: Arc<LocalDatabase>,
    pub bilibili: Arc<BilibiliCatalogClient>,
    pub netease: Arc<NeteaseClient>,
    pub qqmusic: Arc<QqMusicClient>,
}

pub struct SyncHostManager {
    handle: Mutex<Option<SyncRoomServerHandle>>,
    hub: LanProviderHub,
    static_dir: Option<PathBuf>,
}

impl SyncHostManager {
    pub fn new(hub: LanProviderHub, static_dir: Option<PathBuf>) -> Self {
        Self {
            handle: Mutex::new(None),
            hub,
            static_dir,
        }
    }

    pub async fn start_host(
        &self,
        room_name: String,
        port: Option<u16>,
        initial_tracks: Vec<SyncTrack>,
    ) -> Result<SyncHostInfo, String> {
        let mut guard = self.handle.lock().await;
        if let Some(existing) = guard.take() {
            existing.stop();
        }

        let extra_router = build_lan_api_router(self.hub.clone());
        let handle = SyncRoomServerHandle::start(SyncRoomServerConfig {
            room_name,
            port: port.unwrap_or(DEFAULT_SYNC_PORT),
            initial_tracks,
            static_dir: self.static_dir.clone(),
            extra_router: Some(extra_router),
            enable_mdns: true,
        })
        .await?;

        let info = handle.info();
        *guard = Some(handle);
        Ok(info)
    }

    pub async fn stop_host(&self) {
        let mut guard = self.handle.lock().await;
        if let Some(existing) = guard.take() {
            existing.stop();
        }
    }

    pub async fn current_info(&self) -> Option<SyncHostInfo> {
        let guard = self.handle.lock().await;
        guard.as_ref().map(|h| h.info())
    }

    pub async fn discover_hosts(timeout_ms: u64) -> Result<Vec<DiscoveredSyncHost>, String> {
        tokio::task::spawn_blocking(move || discover_lan_hosts(timeout_ms))
            .await
            .map_err(|e| format!("mDNS discovery task failed: {e}"))?
    }
}

#[derive(Deserialize)]
struct QualityQuery {
    quality: Option<String>,
}

#[derive(Deserialize)]
struct SearchQuery {
    q: String,
    page: Option<u32>,
    limit: Option<u32>,
}

#[derive(Deserialize)]
struct LyricsQuery {
    title: Option<String>,
    artist: Option<String>,
}

fn build_lan_api_router(hub: LanProviderHub) -> Router {
    let bili_router = bilibili_stream_router(hub.bilibili.proxy_state());
    let api_router = Router::new()
        .route("/api/lan/resolve/{provider}/{track_id}", get(lan_resolve_audio))
        .route("/api/lan/lyrics/{provider}/{track_id}", get(lan_get_lyrics))
        .route("/api/lan/search/{provider}", get(lan_search))
        .route("/api/lan/bilibili/parts/{bvid}", get(lan_bilibili_parts))
        .with_state(hub);
    bili_router.merge(api_router)
}

async fn lan_resolve_audio(
    State(hub): State<LanProviderHub>,
    Path((provider, track_id)): Path<(String, String)>,
    Query(query): Query<QualityQuery>,
) -> impl IntoResponse {
    let quality = query.quality.as_deref().unwrap_or("exhigh");
    match provider.as_str() {
        "bilibili" => match hub.bilibili.resolve_lan_token(&track_id, Some(quality)).await {
            Ok((token, direct_url, mime_type)) => (
                StatusCode::OK,
                Json(serde_json::json!({
                    "provider": "bilibili",
                    "url": direct_url,
                    "proxyPath": format!("/bilibili/stream/{token}"),
                    "mimeType": mime_type,
                    "requiresReferer": true
                })),
            )
                .into_response(),
            Err(message) => (StatusCode::BAD_GATEWAY, Json(serde_json::json!({ "error": message }))).into_response(),
        },
        "netease" => {
            let cookie = hub
                .db
                .get_provider_account("netease")
                .ok()
                .flatten()
                .map(|a| a.cookie)
                .unwrap_or_default();
            match hub.netease.resolve_audio_url(&track_id, quality, &cookie).await {
                Ok(audio) => (
                    StatusCode::OK,
                    Json(serde_json::json!({
                        "provider": "netease",
                        "url": audio.url,
                        "proxyPath": null,
                        "mimeType": audio.mime_type,
                        "requiresReferer": false
                    })),
                )
                    .into_response(),
                Err(message) => (StatusCode::BAD_GATEWAY, Json(serde_json::json!({ "error": message }))).into_response(),
            }
        }
        "qqmusic" => {
            let cookie = hub
                .db
                .get_provider_account("qqmusic")
                .ok()
                .flatten()
                .map(|a| a.cookie)
                .unwrap_or_default();
            match hub.qqmusic.resolve_audio_url(&track_id, quality, &cookie).await {
                Ok(audio) => (
                    StatusCode::OK,
                    Json(serde_json::json!({
                        "provider": "qqmusic",
                        "url": audio.url,
                        "proxyPath": null,
                        "mimeType": audio.mime_type,
                        "requiresReferer": false
                    })),
                )
                    .into_response(),
                Err(message) => (StatusCode::BAD_GATEWAY, Json(serde_json::json!({ "error": message }))).into_response(),
            }
        }
        _ => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "不支持的音源类型" })),
        )
            .into_response(),
    }
}

async fn lan_get_lyrics(
    State(hub): State<LanProviderHub>,
    Path((provider, track_id)): Path<(String, String)>,
    Query(query): Query<LyricsQuery>,
) -> impl IntoResponse {
    let result = match provider.as_str() {
        "netease" => {
            let cookie = hub
                .db
                .get_provider_account("netease")
                .ok()
                .flatten()
                .map(|a| a.cookie)
                .unwrap_or_default();
            hub.netease.get_lyrics(&track_id, &cookie).await
        }
        "qqmusic" => {
            let cookie = hub
                .db
                .get_provider_account("qqmusic")
                .ok()
                .flatten()
                .map(|a| a.cookie)
                .unwrap_or_default();
            hub.qqmusic.get_lyrics(&track_id, &cookie).await
        }
        "bilibili" => {
            let kw = format!(
                "{} {}",
                query.title.as_deref().unwrap_or(""),
                query.artist.as_deref().unwrap_or("")
            )
            .trim()
            .to_owned();
            if kw.is_empty() {
                Ok(crate::providers::ProviderLyrics {
                    plain_lyric: None,
                    word_synced_lyric: None,
                    translated_lyric: None,
                    romanized_lyric: None,
                })
            } else {
                let cookie = hub
                    .db
                    .get_provider_account("netease")
                    .ok()
                    .flatten()
                    .map(|a| a.cookie)
                    .unwrap_or_default();
                match hub.netease.search_tracks(&kw, 3, 0, &cookie).await {
                    Ok(candidates) if !candidates.is_empty() => {
                        hub.netease.get_lyrics(&candidates[0].provider_track_id, &cookie).await
                    }
                    _ => Ok(crate::providers::ProviderLyrics {
                        plain_lyric: None,
                        word_synced_lyric: None,
                        translated_lyric: None,
                        romanized_lyric: None,
                    }),
                }
            }
        }
        _ => Err("不支持的音源类型".to_owned()),
    };

    match result {
        Ok(lyrics) => (StatusCode::OK, Json(lyrics)).into_response(),
        Err(message) => (StatusCode::BAD_GATEWAY, Json(serde_json::json!({ "error": message }))).into_response(),
    }
}

async fn lan_search(
    State(hub): State<LanProviderHub>,
    Path(provider): Path<String>,
    Query(query): Query<SearchQuery>,
) -> impl IntoResponse {
    let page = query.page.unwrap_or(1).max(1);
    let limit = query.limit.unwrap_or(20).clamp(1, 30);
    let res = match provider.as_str() {
        "bilibili" => hub.bilibili.search_tracks(&query.q, page, limit).await,
        "netease" => {
            let cookie = hub
                .db
                .get_provider_account("netease")
                .ok()
                .flatten()
                .map(|a| a.cookie)
                .unwrap_or_default();
            hub.netease
                .search_tracks(&query.q, limit, (page - 1) * limit, &cookie)
                .await
        }
        "qqmusic" => {
            let cookie = hub
                .db
                .get_provider_account("qqmusic")
                .ok()
                .flatten()
                .map(|a| a.cookie)
                .unwrap_or_default();
            hub.qqmusic.search_tracks(&query.q, limit, page, &cookie).await
        }
        _ => Err("不支持的音源类型".to_owned()),
    };
    match res {
        Ok(items) => (StatusCode::OK, Json(serde_json::json!({ "items": items }))).into_response(),
        Err(message) => (StatusCode::BAD_GATEWAY, Json(serde_json::json!({ "error": message }))).into_response(),
    }
}

async fn lan_bilibili_parts(
    State(hub): State<LanProviderHub>,
    Path(bvid): Path<String>,
) -> impl IntoResponse {
    match hub.bilibili.get_video_parts(&bvid).await {
        Ok(parts) => (StatusCode::OK, Json(parts)).into_response(),
        Err(message) => (StatusCode::BAD_GATEWAY, Json(serde_json::json!({ "error": message }))).into_response(),
    }
}
