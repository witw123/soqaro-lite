use crate::mdns::{get_lan_ipv4_addresses, MdnsAdvertiser};
use crate::protocol::{
    SyncClientMessage, SyncHostInfo, SyncRoomSnapshot, SyncServerMessage, SyncTrack,
};
use crate::room::{now_unix_ms, RoomEngine, RoomError};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::response::IntoResponse;
use axum::routing::get;
use axum::{Json, Router};
use futures_util::{SinkExt, StreamExt};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio::sync::{broadcast, oneshot, RwLock};
use tower_http::cors::{Any, CorsLayer};
use tower_http::services::{ServeDir, ServeFile};

pub const DEFAULT_SYNC_PORT: u16 = 17890;

pub struct SyncRoomServerConfig {
    pub room_name: String,
    pub port: u16,
    pub initial_tracks: Vec<SyncTrack>,
    pub static_dir: Option<PathBuf>,
    pub extra_router: Option<Router>,
    pub enable_mdns: bool,
}

impl Default for SyncRoomServerConfig {
    fn default() -> Self {
        Self {
            room_name: "一起听房间".to_owned(),
            port: DEFAULT_SYNC_PORT,
            initial_tracks: Vec::new(),
            static_dir: None,
            extra_router: None,
            enable_mdns: true,
        }
    }
}

#[derive(Clone)]
struct SharedRoomState {
    engine: Arc<RwLock<RoomEngine>>,
    broadcast_tx: broadcast::Sender<BroadcastEvent>,
    mdns: Arc<std::sync::Mutex<Option<MdnsAdvertiser>>>,
}

#[derive(Clone)]
enum BroadcastEvent {
    Snapshot {
        snapshot: SyncRoomSnapshot,
        skip_member_id: Option<String>,
    },
    Kicked { target_member_id: String, reason: String },
}

pub struct SyncRoomServerHandle {
    info: SyncHostInfo,
    shutdown_tx: Option<oneshot::Sender<()>>,
    state: SharedRoomState,
}

impl SyncRoomServerHandle {
    pub async fn start(config: SyncRoomServerConfig) -> Result<Self, String> {
        let listener = bind_lan_listener(config.port).await?;
        let bound_port = listener
            .local_addr()
            .map_err(|e| format!("failed to inspect bound sync port: {e}"))?
            .port();

        let lan_ips = get_lan_ipv4_addresses();
        let lan_urls: Vec<String> = lan_ips
            .iter()
            .map(|ip| format!("http://{ip}:{bound_port}"))
            .collect();
        let local_url = format!("http://127.0.0.1:{bound_port}");
        let ws_local_url = format!("ws://127.0.0.1:{bound_port}/ws/sync-room");

        let engine = RoomEngine::new(config.room_name, lan_urls.clone(), config.initial_tracks);
        let room_id = engine.room_id.clone();
        let room_name = engine.room_name.clone();
        let join_code = engine.join_code.clone();
        let host_secret = engine.host_secret.clone();

        let mdns_advertiser = if config.enable_mdns {
            match MdnsAdvertiser::start(&room_id, &room_name, &join_code, bound_port, 1, None) {
                Ok(adv) => Some(adv),
                Err(_) => None,
            }
        } else {
            None
        };

        let (broadcast_tx, _) = broadcast::channel::<BroadcastEvent>(128);
        let state = SharedRoomState {
            engine: Arc::new(RwLock::new(engine)),
            broadcast_tx,
            mdns: Arc::new(std::sync::Mutex::new(mdns_advertiser)),
        };

        let mut app = Router::new()
            .route("/ws/sync-room", get(ws_handler))
            .route("/api/sync/info", get(info_handler))
            .with_state(state.clone());

        if let Some(extra) = config.extra_router {
            app = app.merge(extra);
        }

        if let Some(static_dir) = config.static_dir {
            let index_file = static_dir.join("index.html");
            let serve = ServeDir::new(&static_dir).fallback(ServeFile::new(index_file));
            app = app.fallback_service(serve);
        }

        app = app.layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        );

        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async move {
                    let _ = shutdown_rx.await;
                })
                .await;
        });

        let info = SyncHostInfo {
            room_id,
            room_name,
            join_code,
            port: bound_port,
            local_url,
            lan_urls,
            ws_local_url,
            host_secret,
        };

        Ok(Self {
            info,
            shutdown_tx: Some(shutdown_tx),
            state,
        })
    }

    pub fn info(&self) -> SyncHostInfo {
        self.info.clone()
    }

    pub fn stop(mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        if let Ok(mut guard) = self.state.mdns.lock() {
            if let Some(advertiser) = guard.take() {
                advertiser.stop();
            }
        }
    }
}

impl Drop for SyncRoomServerHandle {
    fn drop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        if let Ok(mut guard) = self.state.mdns.lock() {
            if let Some(advertiser) = guard.take() {
                advertiser.stop();
            }
        }
    }
}

async fn bind_lan_listener(preferred_port: u16) -> Result<TcpListener, String> {
    if preferred_port > 0 {
        let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), preferred_port);
        if let Ok(listener) = TcpListener::bind(addr).await {
            return Ok(listener);
        }
    }
    let fallback = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), 0);
    TcpListener::bind(fallback)
        .await
        .map_err(|e| format!("failed to bind LAN sync listener: {e}"))
}

async fn info_handler(State(state): State<SharedRoomState>) -> impl IntoResponse {
    let snapshot = state.engine.read().await.snapshot();
    Json(serde_json::json!({
        "roomId": snapshot.room_id,
        "roomName": snapshot.room_name,
        "joinCode": snapshot.join_code,
        "onlineMembers": snapshot.members.iter().filter(|m| m.online).count(),
        "trackCount": snapshot.tracks.len(),
        "protocolVersion": snapshot.protocol_version
    }))
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<SharedRoomState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, state))
}

async fn handle_socket(socket: WebSocket, state: SharedRoomState) {
    let (mut ws_sender, mut ws_receiver) = socket.split();
    let mut broadcast_rx = state.broadcast_tx.subscribe();
    let mut member_id: Option<String> = None;

    loop {
        tokio::select! {
            incoming = ws_receiver.next() => {
                let Some(Ok(msg)) = incoming else {
                    break;
                };
                match msg {
                    Message::Text(text) => {
                        let parsed: Result<SyncClientMessage, _> = serde_json::from_str(&text);
                        match parsed {
                            Ok(client_msg) => {
                                if let Some(reply) = handle_client_message(client_msg, &mut member_id, &state).await {
                                    if let Ok(payload) = serde_json::to_string(&reply) {
                                        if ws_sender.send(Message::Text(payload.into())).await.is_err() {
                                            break;
                                        }
                                    }
                                }
                            }
                            Err(_) => {
                                let err = SyncServerMessage::Error {
                                    code: "INVALID_MESSAGE".to_owned(),
                                    message: "无法解析客户端同步消息。".to_owned(),
                                };
                                if let Ok(payload) = serde_json::to_string(&err) {
                                    let _ = ws_sender.send(Message::Text(payload.into())).await;
                                }
                            }
                        }
                    }
                    Message::Ping(bytes) => {
                        if ws_sender.send(Message::Pong(bytes)).await.is_err() {
                            break;
                        }
                    }
                    Message::Close(_) => break,
                    _ => {}
                }
            }
            event = broadcast_rx.recv() => {
                let Ok(event) = event else {
                    continue;
                };
                match event {
                    BroadcastEvent::Snapshot { snapshot, skip_member_id } => {
                        if member_id.is_none() {
                            continue;
                        }
                        if skip_member_id.is_some() && skip_member_id == member_id {
                            continue;
                        }
                        let msg = SyncServerMessage::Snapshot { snapshot };
                        if let Ok(payload) = serde_json::to_string(&msg) {
                            if ws_sender.send(Message::Text(payload.into())).await.is_err() {
                                break;
                            }
                        }
                    }
                    BroadcastEvent::Kicked { target_member_id, reason } => {
                        if member_id.as_deref() == Some(target_member_id.as_str()) {
                            let msg = SyncServerMessage::Kicked { reason };
                            if let Ok(payload) = serde_json::to_string(&msg) {
                                let _ = ws_sender.send(Message::Text(payload.into())).await;
                            }
                            break;
                        }
                    }
                }
            }
        }
    }

    if let Some(id) = member_id {
        let (snapshot, mdns_meta) = {
            let mut engine = state.engine.write().await;
            engine.disconnect_member(&id);
            (
                engine.snapshot(),
                (
                    engine.room_name.clone(),
                    engine.join_code.clone(),
                    engine.online_member_count(),
                    engine.current_track_summary(),
                ),
            )
        };
        update_mdns(&state, &mdns_meta.0, &mdns_meta.1, mdns_meta.2, mdns_meta.3.as_deref());
        let _ = state.broadcast_tx.send(BroadcastEvent::Snapshot {
            snapshot,
            skip_member_id: None,
        });
    }
}

async fn handle_client_message(
    msg: SyncClientMessage,
    member_id: &mut Option<String>,
    state: &SharedRoomState,
) -> Option<SyncServerMessage> {
    match msg {
        SyncClientMessage::ClockPing { client_sent_ms } => {
            let recv_ms = now_unix_ms();
            let sent_ms = now_unix_ms();
            Some(SyncServerMessage::ClockPong {
                client_sent_ms,
                server_received_ms: recv_ms,
                server_sent_ms: sent_ms,
            })
        }
        SyncClientMessage::Hello {
            client_id,
            nickname,
            join_code,
            host_secret,
            ..
        } => {
            let result = {
                let mut engine = state.engine.write().await;
                engine
                    .join_member(
                        client_id,
                        nickname,
                        join_code.as_deref(),
                        host_secret.as_deref(),
                    )
                    .map(|id| {
                        (
                            id,
                            engine.snapshot(),
                            engine.room_name.clone(),
                            engine.join_code.clone(),
                            engine.online_member_count(),
                            engine.current_track_summary(),
                        )
                    })
            };
            match result {
                Ok((id, snapshot, rname, code, count, np)) => {
                    *member_id = Some(id.clone());
                    update_mdns(state, &rname, &code, count, np.as_deref());
                    let _ = state.broadcast_tx.send(BroadcastEvent::Snapshot {
                        snapshot: snapshot.clone(),
                        skip_member_id: Some(id.clone()),
                    });
                    Some(SyncServerMessage::Welcome {
                        member_id: id,
                        snapshot,
                    })
                }
                Err(err) => Some(room_error_to_message(err)),
            }
        }
        other => {
            let Some(actor_id) = member_id.as_deref() else {
                return Some(SyncServerMessage::Error {
                    code: "NOT_JOINED".to_owned(),
                    message: "请先完成加入握手。".to_owned(),
                });
            };
            let mut kicked_target: Option<String> = None;
            let result = {
                let mut engine = state.engine.write().await;
                let res = match other {
                    SyncClientMessage::PlaybackCommand {
                        action,
                        track_id,
                        queue_item_id,
                        position_ms,
                        mode,
                        ..
                    } => engine.apply_playback_command(
                        actor_id,
                        action,
                        track_id,
                        queue_item_id,
                        position_ms,
                        mode,
                    ),
                    SyncClientMessage::LibraryUpsert { tracks } => {
                        engine.upsert_tracks(actor_id, tracks)
                    }
                    SyncClientMessage::LibraryRemove { track_ids } => {
                        engine.remove_tracks(actor_id, &track_ids)
                    }
                    SyncClientMessage::QueueAdd { track_ids } => {
                        engine.add_to_queue(actor_id, &track_ids)
                    }
                    SyncClientMessage::QueueRemove { queue_item_ids } => {
                        engine.remove_from_queue(actor_id, &queue_item_ids)
                    }
                    SyncClientMessage::QueueReorder { queue_item_ids } => {
                        engine.reorder_queue(actor_id, &queue_item_ids)
                    }
                    SyncClientMessage::QueueClear => engine.clear_queue(actor_id),
                    SyncClientMessage::RoomUpdate {
                        room_name,
                        new_member_permissions,
                    } => engine.update_room(actor_id, room_name, new_member_permissions),
                    SyncClientMessage::MemberPermissions {
                        member_id: target_id,
                        permissions,
                    } => engine.update_member_permissions(actor_id, &target_id, permissions),
                    SyncClientMessage::MemberKick {
                        member_id: target_id,
                    } => {
                        kicked_target = Some(target_id.clone());
                        engine.kick_member(actor_id, &target_id)
                    }
                    SyncClientMessage::Hello { .. } | SyncClientMessage::ClockPing { .. } => Ok(()),
                };
                res.map(|_| {
                    (
                        engine.snapshot(),
                        engine.room_name.clone(),
                        engine.join_code.clone(),
                        engine.online_member_count(),
                        engine.current_track_summary(),
                    )
                })
            };

            match result {
                Ok((snapshot, rname, code, count, np)) => {
                    update_mdns(state, &rname, &code, count, np.as_deref());
                    if let Some(target_id) = kicked_target {
                        let _ = state.broadcast_tx.send(BroadcastEvent::Kicked {
                            target_member_id: target_id,
                            reason: "你已被房主移出一起听房间。".to_owned(),
                        });
                    }
                    let _ = state.broadcast_tx.send(BroadcastEvent::Snapshot {
                        snapshot,
                        skip_member_id: None,
                    });
                    None
                }
                Err(err) => Some(room_error_to_message(err)),
            }
        }
    }
}

fn update_mdns(
    state: &SharedRoomState,
    room_name: &str,
    join_code: &str,
    member_count: usize,
    now_playing: Option<&str>,
) {
    if let Ok(guard) = state.mdns.lock() {
        if let Some(adv) = guard.as_ref() {
            adv.update_txt(room_name, join_code, member_count, now_playing);
        }
    }
}

fn room_error_to_message(err: RoomError) -> SyncServerMessage {
    match err {
        RoomError::Unauthorized(message) => SyncServerMessage::Error {
            code: "UNAUTHORIZED".to_owned(),
            message,
        },
        RoomError::BadRequest(message) => SyncServerMessage::Error {
            code: "BAD_REQUEST".to_owned(),
            message,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::{SyncPlaybackAction, SyncTrackSourceRef, SyncTrackSourceType};
    use tokio_tungstenite::tungstenite::Message as TungsteniteMessage;

    #[tokio::test]
    async fn two_clients_sync_over_websocket_and_clock_ping() {
        let handle = SyncRoomServerHandle::start(SyncRoomServerConfig {
            room_name: "集成测试房".to_owned(),
            port: 0,
            initial_tracks: vec![SyncTrack {
                id: "track_1".to_owned(),
                title: "稻香".to_owned(),
                artist: "周杰伦".to_owned(),
                album: None,
                duration_ms: 223_000,
                artwork_url: None,
                source_type: SyncTrackSourceType::Bilibili,
                source_ref: SyncTrackSourceRef {
                    provider: SyncTrackSourceType::Bilibili,
                    track_id: "BV1xx411c7mD:1".to_owned(),
                },
                lyrics: None,
                translated_lyrics: None,
                romanized_lyrics: None,
                added_by: None,
            }],
            static_dir: None,
            extra_router: None,
            enable_mdns: false,
        })
        .await
        .expect("server should start");

        let info = handle.info();
        let (mut host_ws, _) = tokio_tungstenite::connect_async(&info.ws_local_url)
            .await
            .expect("host connect");
        let (mut guest_ws, _) = tokio_tungstenite::connect_async(&info.ws_local_url)
            .await
            .expect("guest connect");

        // Host hello
        let hello_host = serde_json::to_string(&SyncClientMessage::Hello {
            protocol_version: Some(1),
            client_id: "host_c".into(),
            nickname: "房主".into(),
            join_code: None,
            host_secret: Some(info.host_secret.clone()),
        })
        .unwrap();
        host_ws.send(TungsteniteMessage::Text(hello_host.into())).await.unwrap();
        let host_welcome = host_ws.next().await.unwrap().unwrap();
        assert!(host_welcome.to_text().unwrap().contains("\"type\":\"welcome\""));

        // Guest hello
        let hello_guest = serde_json::to_string(&SyncClientMessage::Hello {
            protocol_version: Some(1),
            client_id: "guest_c".into(),
            nickname: "手机听众".into(),
            join_code: Some(info.join_code.clone()),
            host_secret: None,
        })
        .unwrap();
        guest_ws.send(TungsteniteMessage::Text(hello_guest.into())).await.unwrap();
        let guest_welcome = guest_ws.next().await.unwrap().unwrap();
        assert!(guest_welcome.to_text().unwrap().contains("\"type\":\"welcome\""));

        // Clock ping
        let ping = serde_json::to_string(&SyncClientMessage::ClockPing {
            client_sent_ms: 123456,
        })
        .unwrap();
        guest_ws.send(TungsteniteMessage::Text(ping.into())).await.unwrap();
        let pong = guest_ws.next().await.unwrap().unwrap();
        assert!(pong.to_text().unwrap().contains("\"type\":\"clock.pong\""));

        // Host starts playback -> guest receives playing snapshot
        let play = serde_json::to_string(&SyncClientMessage::PlaybackCommand {
            action: SyncPlaybackAction::Play,
            track_id: Some("track_1".into()),
            queue_item_id: None,
            position_ms: Some(15_000),
            mode: None,
            expected_revision: None,
        })
        .unwrap();
        host_ws.send(TungsteniteMessage::Text(play.into())).await.unwrap();

        let mut saw_playing = false;
        for _ in 0..4 {
            if let Some(Ok(msg)) = guest_ws.next().await {
                if msg.to_text().unwrap_or("").contains("\"status\":\"playing\"") {
                    saw_playing = true;
                    break;
                }
            }
        }
        assert!(saw_playing, "guest should receive playing snapshot broadcast");

        handle.stop();
    }
}
