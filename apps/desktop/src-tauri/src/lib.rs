mod audio_cache;
mod bilibili_playurl;
mod bilibili_proxy;
mod bilibili_wbi;
mod cache_cleanup;
mod providers;
mod storage;
mod sync_host;
mod system_media;
mod url_guard;

use audio_cache::{AudioCacheManager, StorageBreakdown};
use providers::bilibili::BilibiliCatalogClient;
use providers::netease::NeteaseClient;
use providers::qqmusic::QqMusicClient;
use providers::{
    BilibiliVideoParts, ProviderAccountStatus, ProviderLyrics, ProviderPlaylistDetail,
    ProviderPlaylistSummary, QrPollResult, QrStartResult, ResolvedAudio, TrackCandidate,
};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use storage::{now_ms, LocalDatabase, LocalPlaylist, StoredProviderAccount, StoredTrack};
use sync_host::{LanProviderHub, SyncHostManager};
use sync_room_server::{DiscoveredSyncHost, SyncHostInfo, SyncTrack};
use tauri::{
    command,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::WebviewWindowBuilder,
    AppHandle, Manager, PhysicalPosition, WebviewUrl, WindowEvent,
};

const LYRICS_LABEL: &str = "lyrics";
const LYRICS_WIDTH: f64 = 860.0;
const LYRICS_HEIGHT: f64 = 96.0;
const LYRICS_MIN_WIDTH: f64 = 320.0;
const LYRICS_MIN_HEIGHT: f64 = 64.0;
const LYRICS_MAX_WIDTH: f64 = 2400.0;
const LYRICS_MAX_HEIGHT: f64 = 600.0;
const LYRICS_BOTTOM_INSET_LOGICAL: f64 = 96.0;

struct AppCore {
    db: Arc<LocalDatabase>,
    cache: Arc<AudioCacheManager>,
    bilibili: Arc<BilibiliCatalogClient>,
    netease: Arc<NeteaseClient>,
    qqmusic: Arc<QqMusicClient>,
    sync_host: Arc<SyncHostManager>,
}

// ---------------- System Media & Window Controls ----------------

#[command]
async fn system_media_update_meta(
    app: AppHandle,
    title: String,
    artist: Option<String>,
    album: Option<String>,
    artwork_url: Option<String>,
    duration_secs: Option<f64>,
) -> Result<(), String> {
    system_media::update_metadata(
        &app,
        &title,
        artist.as_deref(),
        album.as_deref(),
        artwork_url.as_deref(),
        duration_secs,
    );
    Ok(())
}

#[command]
async fn system_media_update_playback(
    app: AppHandle,
    is_playing: bool,
    position_ms: f64,
) -> Result<(), String> {
    system_media::update_playback(&app, is_playing, position_ms);
    Ok(())
}

#[command]
async fn system_media_clear(app: AppHandle) -> Result<(), String> {
    system_media::clear(&app);
    Ok(())
}

#[command]
async fn toggle_desktop_lyrics(
    app: AppHandle,
    caller: tauri::WebviewWindow,
) -> Result<bool, String> {
    url_guard::validate_trusted_caller(&caller)?;

    if let Some(window) = app.get_webview_window(LYRICS_LABEL) {
        if window.is_visible().unwrap_or(false) {
            window.hide().map_err(|e| e.to_string())?;
            return Ok(false);
        }
        window.show().map_err(|e| e.to_string())?;
        return Ok(true);
    }

    let webview_url = WebviewUrl::App("index.html?window=desktop-lyrics".into());
    let builder = WebviewWindowBuilder::new(&app, LYRICS_LABEL, webview_url)
        .title("桌面歌词")
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .shadow(false)
        .focused(false)
        .inner_size(LYRICS_WIDTH, LYRICS_HEIGHT);

    #[cfg(not(target_os = "macos"))]
    let builder = builder.transparent(true);

    let window = builder.build().map_err(|e| e.to_string())?;
    position_lyrics_window(&window);
    window.show().map_err(|e| e.to_string())?;
    Ok(true)
}

#[command]
async fn hide_desktop_lyrics_window(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(LYRICS_LABEL) {
        window.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[command]
async fn drag_desktop_lyrics_window(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(LYRICS_LABEL) {
        window.start_dragging().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[command]
async fn set_desktop_lyrics_size(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    let Some(window) = app.get_webview_window(LYRICS_LABEL) else {
        return Ok(());
    };
    window
        .set_size(tauri::LogicalSize::new(
            width.clamp(LYRICS_MIN_WIDTH, LYRICS_MAX_WIDTH),
            height.clamp(LYRICS_MIN_HEIGHT, LYRICS_MAX_HEIGHT),
        ))
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[command]
async fn get_app_version(app: AppHandle) -> Result<String, String> {
    Ok(app.package_info().version.to_string())
}

#[command]
async fn focus_main_window(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    Ok(())
}

#[command]
#[allow(deprecated)]
async fn open_external_url(
    app: AppHandle,
    caller: tauri::WebviewWindow,
    url: String,
) -> Result<(), String> {
    use tauri_plugin_shell::ShellExt;
    url_guard::validate_trusted_caller(&caller)?;
    let parsed = url_guard::validate_external_url(&url)?;
    app.shell()
        .open(parsed.as_str(), None)
        .map_err(|e| e.to_string())
}

// ---------------- Local Playlists, Favorites, History & Settings ----------------

#[command]
async fn db_list_playlists(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
) -> Result<Vec<LocalPlaylist>, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.list_playlists()
}

#[command]
async fn db_create_playlist(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    title: String,
    description: Option<String>,
) -> Result<LocalPlaylist, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.create_playlist(title, description)
}

#[command]
async fn db_rename_playlist(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    playlist_id: String,
    title: String,
    description: Option<String>,
) -> Result<(), String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.rename_playlist(&playlist_id, title, description)
}

#[command]
async fn db_delete_playlist(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    playlist_id: String,
) -> Result<(), String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.delete_playlist(&playlist_id)
}

#[command]
async fn db_add_tracks_to_playlist(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    playlist_id: String,
    tracks: Vec<StoredTrack>,
) -> Result<LocalPlaylist, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.add_tracks_to_playlist(&playlist_id, tracks)
}

#[command]
async fn db_remove_track_from_playlist(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    playlist_id: String,
    track_id: String,
) -> Result<(), String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.remove_track_from_playlist(&playlist_id, &track_id)
}

#[command]
async fn db_list_favorites(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
) -> Result<Vec<StoredTrack>, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.list_favorites()
}

#[command]
async fn db_toggle_favorite(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    track: StoredTrack,
) -> Result<bool, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.toggle_favorite(track)
}

#[command]
async fn db_list_history(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    limit: Option<usize>,
) -> Result<Vec<StoredTrack>, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.list_play_history(limit.unwrap_or(50))
}

#[command]
async fn db_record_history(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    track: StoredTrack,
) -> Result<(), String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.record_play_history(track)
}

#[command]
async fn db_get_setting(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    key: String,
) -> Result<Option<Value>, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.get_setting(&key)
}

#[command]
async fn db_set_setting(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    key: String,
    value: Value,
) -> Result<(), String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.set_setting(&key, &value)
}

// ---------------- Storage & Audio Cache Breakdown ----------------

#[command]
async fn storage_get_breakdown(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
) -> Result<StorageBreakdown, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.cache.breakdown()
}

#[command]
async fn storage_clear_audio_cache(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
) -> Result<usize, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.cache.clear_audio_cache()
}

#[command]
async fn storage_remove_cached_file(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    file_name: String,
) -> Result<(), String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.cache.remove_cached_file(&file_name)
}

// ---------------- Music Providers (Bilibili / NetEase / QQ Music) ----------------

#[command]
async fn provider_search(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    provider: String,
    keyword: String,
    page: Option<u32>,
    page_size: Option<u32>,
) -> Result<Vec<TrackCandidate>, String> {
    url_guard::validate_trusted_caller(&caller)?;
    let page = page.unwrap_or(1).max(1);
    let size = page_size.unwrap_or(20).clamp(1, 30);
    match provider.as_str() {
        "bilibili" => core.bilibili.search_tracks(&keyword, page, size).await,
        "netease" => {
            let cookie = core
                .db
                .get_provider_account("netease")?
                .map(|a| a.cookie)
                .unwrap_or_default();
            core.netease
                .search_tracks(&keyword, size, (page - 1) * size, &cookie)
                .await
        }
        "qqmusic" => {
            let cookie = core
                .db
                .get_provider_account("qqmusic")?
                .map(|a| a.cookie)
                .unwrap_or_default();
            core.qqmusic.search_tracks(&keyword, size, page, &cookie).await
        }
        _ => Err(format!("不支持的音乐平台: {provider}")),
    }
}

#[command]
async fn provider_bilibili_parts(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    bvid: String,
) -> Result<BilibiliVideoParts, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.bilibili.get_video_parts(&bvid).await
}

#[command]
async fn provider_resolve_audio(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    provider: String,
    provider_track_id: String,
    quality: Option<String>,
) -> Result<ResolvedAudio, String> {
    url_guard::validate_trusted_caller(&caller)?;
    let q = quality.as_deref().unwrap_or("exhigh");
    match provider.as_str() {
        "bilibili" => core.bilibili.resolve_local_stream(&provider_track_id, Some(q)).await,
        "netease" => {
            let cookie = core
                .db
                .get_provider_account("netease")?
                .map(|a| a.cookie)
                .unwrap_or_default();
            core.netease.resolve_audio_url(&provider_track_id, q, &cookie).await
        }
        "qqmusic" => {
            let cookie = core
                .db
                .get_provider_account("qqmusic")?
                .map(|a| a.cookie)
                .unwrap_or_default();
            core.qqmusic.resolve_audio_url(&provider_track_id, q, &cookie).await
        }
        _ => Err(format!("不支持的音源类型: {provider}")),
    }
}

#[command]
async fn provider_get_lyrics(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    provider: String,
    provider_track_id: String,
    title: Option<String>,
    artist: Option<String>,
) -> Result<ProviderLyrics, String> {
    url_guard::validate_trusted_caller(&caller)?;
    match provider.as_str() {
        "netease" => {
            let cookie = core
                .db
                .get_provider_account("netease")?
                .map(|a| a.cookie)
                .unwrap_or_default();
            core.netease.get_lyrics(&provider_track_id, &cookie).await
        }
        "qqmusic" => {
            let cookie = core
                .db
                .get_provider_account("qqmusic")?
                .map(|a| a.cookie)
                .unwrap_or_default();
            core.qqmusic.get_lyrics(&provider_track_id, &cookie).await
        }
        "bilibili" => {
            let kw = format!(
                "{} {}",
                title.as_deref().unwrap_or(""),
                artist.as_deref().unwrap_or("")
            )
            .trim()
            .to_owned();
            if kw.is_empty() {
                return Ok(ProviderLyrics {
                    plain_lyric: None,
                    word_synced_lyric: None,
                    translated_lyric: None,
                    romanized_lyric: None,
                });
            }
            let cookie = core
                .db
                .get_provider_account("netease")?
                .map(|a| a.cookie)
                .unwrap_or_default();
            if let Ok(candidates) = core.netease.search_tracks(&kw, 3, 0, &cookie).await {
                if let Some(first) = candidates.first() {
                    if let Ok(lyrics) = core.netease.get_lyrics(&first.provider_track_id, &cookie).await {
                        if lyrics.plain_lyric.is_some() || lyrics.word_synced_lyric.is_some() {
                            return Ok(lyrics);
                        }
                    }
                }
            }
            Ok(ProviderLyrics {
                plain_lyric: None,
                word_synced_lyric: None,
                translated_lyric: None,
                romanized_lyric: None,
            })
        }
        _ => Err(format!("不支持的音源类型: {provider}")),
    }
}

#[command]
async fn provider_account_status(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    provider: String,
) -> Result<ProviderAccountStatus, String> {
    url_guard::validate_trusted_caller(&caller)?;
    let stored = core.db.get_provider_account(&provider)?;
    match stored {
        Some(acc) => Ok(ProviderAccountStatus {
            provider,
            connected: !acc.cookie.trim().is_empty(),
            user_id: acc.user_id,
            nickname: acc.nickname,
            avatar_url: acc.avatar_url,
        }),
        None => Ok(ProviderAccountStatus {
            provider,
            connected: false,
            user_id: None,
            nickname: None,
            avatar_url: None,
        }),
    }
}

#[command]
async fn provider_qr_start(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    provider: String,
) -> Result<QrStartResult, String> {
    url_guard::validate_trusted_caller(&caller)?;
    match provider.as_str() {
        "netease" => core.netease.start_qr_login().await,
        "qqmusic" => core.qqmusic.start_qr_login().await,
        _ => Err("仅支持网易云音乐与 QQ 音乐扫码登录。".to_owned()),
    }
}

#[command]
async fn provider_qr_poll(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    provider: String,
    attempt_id: String,
) -> Result<QrPollResult, String> {
    url_guard::validate_trusted_caller(&caller)?;
    let (result, maybe_cookie) = match provider.as_str() {
        "netease" => core.netease.poll_qr_login(&attempt_id).await?,
        "qqmusic" => core.qqmusic.poll_qr_login(&attempt_id).await?,
        _ => return Err("不支持的登录平台。".to_owned()),
    };

    if result.status == "connected" {
        if let Some(cookie) = maybe_cookie {
            let acc = result.account.as_ref();
            core.db.save_provider_account(&StoredProviderAccount {
                provider,
                user_id: acc.and_then(|a| a.user_id.clone()),
                nickname: acc.and_then(|a| a.nickname.clone()),
                avatar_url: acc.and_then(|a| a.avatar_url.clone()),
                cookie,
                updated_at_ms: now_ms(),
            })?;
        }
    }
    Ok(result)
}

#[command]
async fn provider_logout(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    provider: String,
) -> Result<(), String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.db.delete_provider_account(&provider)
}

#[command]
async fn provider_list_playlists(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    provider: String,
) -> Result<Vec<ProviderPlaylistSummary>, String> {
    url_guard::validate_trusted_caller(&caller)?;
    let Some(acc) = core.db.get_provider_account(&provider)? else {
        return Ok(Vec::new());
    };
    let uid = acc.user_id.unwrap_or_default();
    match provider.as_str() {
        "netease" => core.netease.list_user_playlists(&uid, &acc.cookie).await,
        "qqmusic" => core.qqmusic.list_user_playlists(&uid, &acc.cookie).await,
        _ => Ok(Vec::new()),
    }
}

#[command]
async fn provider_playlist_detail(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    provider: String,
    playlist_id: String,
) -> Result<ProviderPlaylistDetail, String> {
    url_guard::validate_trusted_caller(&caller)?;
    let cookie = core
        .db
        .get_provider_account(&provider)?
        .map(|a| a.cookie)
        .unwrap_or_default();
    match provider.as_str() {
        "netease" => core.netease.get_playlist_detail(&playlist_id, &cookie).await,
        "qqmusic" => core.qqmusic.get_playlist_detail(&playlist_id, &cookie).await,
        _ => Err("不支持的歌单平台。".to_owned()),
    }
}

// ---------------- Pluggable Sync Room Host & mDNS Discovery ----------------

#[command]
async fn sync_start_host(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
    room_name: String,
    port: Option<u16>,
    initial_tracks: Option<Vec<SyncTrack>>,
) -> Result<SyncHostInfo, String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.sync_host
        .start_host(room_name, port, initial_tracks.unwrap_or_default())
        .await
}

#[command]
async fn sync_stop_host(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
) -> Result<(), String> {
    url_guard::validate_trusted_caller(&caller)?;
    core.sync_host.stop_host().await;
    Ok(())
}

#[command]
async fn sync_get_host_info(
    caller: tauri::WebviewWindow,
    core: tauri::State<'_, AppCore>,
) -> Result<Option<SyncHostInfo>, String> {
    url_guard::validate_trusted_caller(&caller)?;
    Ok(core.sync_host.current_info().await)
}

#[command]
async fn sync_discover_lan_hosts(
    caller: tauri::WebviewWindow,
    timeout_ms: Option<u64>,
) -> Result<Vec<DiscoveredSyncHost>, String> {
    url_guard::validate_trusted_caller(&caller)?;
    SyncHostManager::discover_hosts(timeout_ms.unwrap_or(1800)).await
}

fn position_lyrics_window(window: &tauri::WebviewWindow) {
    let monitor = window
        .app_handle()
        .get_webview_window("main")
        .and_then(|main| main.current_monitor().ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| window.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else {
        return;
    };
    let scale = monitor.scale_factor();
    let monitor_size = monitor.size();
    let monitor_position = monitor.position();
    let width_px = (LYRICS_WIDTH * scale).round() as i32;
    let height_px = (LYRICS_HEIGHT * scale).round() as i32;
    let inset_px = (LYRICS_BOTTOM_INSET_LOGICAL * scale).round() as i32;
    let x = monitor_position.x + (monitor_size.width as i32 - width_px) / 2;
    let y = monitor_position.y + monitor_size.height as i32 - height_px - inset_px;
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

fn resolve_player_static_dir(app: &tauri::App) -> Option<PathBuf> {
    // 1. Bundled resource path (installed or portable package)
    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled = res_dir.join("player-dist");
        if bundled.join("index.html").is_file() {
            return Some(bundled);
        }
    }
    // 2. Portable directory right alongside exe
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join("player-dist");
            if sibling.join("index.html").is_file() {
                return Some(sibling);
            }
        }
    }
    // 3. Dev workspace path
    let dev_dist = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("player")
        .join("dist");
    if dev_dist.join("index.html").is_file() {
        return Some(dev_dist);
    }
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    cache_cleanup::clear_stale_webview_cache(
        &context.config().identifier,
        &context.package_info().version.to_string(),
    );

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        let shortcut_str = shortcut.into_string();
                        let key = match shortcut_str.as_str() {
                            "MediaPlayPause" => "play-pause",
                            "MediaTrackNext" => "next-track",
                            "MediaTrackPrevious" => "previous-track",
                            "MediaStop" => "stop",
                            _ => "",
                        };
                        if !key.is_empty() {
                            let _ = tauri::Emitter::emit(app, "media-key", key);
                        }
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            system_media_update_meta,
            system_media_update_playback,
            system_media_clear,
            toggle_desktop_lyrics,
            hide_desktop_lyrics_window,
            drag_desktop_lyrics_window,
            set_desktop_lyrics_size,
            get_app_version,
            focus_main_window,
            open_external_url,
            db_list_playlists,
            db_create_playlist,
            db_rename_playlist,
            db_delete_playlist,
            db_add_tracks_to_playlist,
            db_remove_track_from_playlist,
            db_list_favorites,
            db_toggle_favorite,
            db_list_history,
            db_record_history,
            db_get_setting,
            db_set_setting,
            storage_get_breakdown,
            storage_clear_audio_cache,
            storage_remove_cached_file,
            provider_search,
            provider_bilibili_parts,
            provider_resolve_audio,
            provider_get_lyrics,
            provider_account_status,
            provider_qr_start,
            provider_qr_poll,
            provider_logout,
            provider_list_playlists,
            provider_playlist_detail,
            sync_start_host,
            sync_stop_host,
            sync_get_host_info,
            sync_discover_lan_hosts
        ])
        .setup(|app| {
            let fallback_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("soqaro-lite"));
            let data_dir = LocalDatabase::resolve_data_dir(fallback_data_dir);
            let db = Arc::new(LocalDatabase::open(data_dir.clone())?);
            let cache = Arc::new(AudioCacheManager::new(data_dir)?);

            let proxy_state = bilibili_proxy::BilibiliProxyState::new()?;
            let proxy_port = bilibili_proxy::start_loopback_proxy(proxy_state.clone())?;
            let bilibili_runtime =
                Arc::new(bilibili_playurl::BilibiliPlaybackRuntime::new(proxy_state, proxy_port)?);
            let bilibili = Arc::new(BilibiliCatalogClient::new(bilibili_runtime)?);
            let netease = Arc::new(NeteaseClient::new()?);
            let qqmusic = Arc::new(QqMusicClient::new()?);

            let static_dir = resolve_player_static_dir(app);
            let sync_host = Arc::new(SyncHostManager::new(
                LanProviderHub {
                    db: db.clone(),
                    bilibili: bilibili.clone(),
                    netease: netease.clone(),
                    qqmusic: qqmusic.clone(),
                },
                static_dir,
            ));

            app.manage(AppCore {
                db,
                cache,
                bilibili,
                netease,
                qqmusic,
                sync_host,
            });

            use tauri_plugin_global_shortcut::GlobalShortcutExt;
            for key in ["MediaPlayPause", "MediaTrackNext", "MediaTrackPrevious", "MediaStop"] {
                if let Ok(shortcut) = key.parse::<tauri_plugin_global_shortcut::Shortcut>() {
                    let _ = app.global_shortcut().register(shortcut);
                }
            }

            let show_i = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "退出 Soqaro Lite", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &quit_i])?;

            let mut builder = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => {
                        if let Some(core) = app.try_state::<AppCore>() {
                            let host = core.sync_host.clone();
                            tauri::async_runtime::block_on(async move {
                                host.stop_host().await;
                            });
                        }
                        app.exit(0);
                    }
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                builder = builder.icon(icon.clone());
            }
            let _tray = builder.build(app)?;

            if let Err(error) = system_media::init(&app.handle()) {
                eprintln!("system media controls init failed: {error}");
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
        })
        .run(context)
        .expect("error while running tauri application");
}
