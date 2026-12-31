use serde::{Deserialize, Serialize};

pub const SYNC_ROOM_PROTOCOL_VERSION: u32 = 1;
pub const SYNC_ROOM_MDNS_SERVICE_TYPE: &str = "_soqaro-sync._tcp.local.";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SyncTrackSourceType {
    Bilibili,
    Netease,
    Qqmusic,
    Local,
    Custom,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncTrackSourceRef {
    pub provider: SyncTrackSourceType,
    pub track_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
    pub duration_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork_url: Option<String>,
    pub source_type: SyncTrackSourceType,
    pub source_ref: SyncTrackSourceRef,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lyrics: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub translated_lyrics: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub romanized_lyrics: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub added_by: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SyncPlaybackMode {
    Sequence,
    Shuffle,
    Single,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SyncPlaybackStatus {
    Idle,
    Playing,
    Paused,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncMemberPermissions {
    pub playback: bool,
    pub queue: bool,
    pub library: bool,
}

impl Default for SyncMemberPermissions {
    fn default() -> Self {
        Self {
            playback: true,
            queue: true,
            library: true,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SyncMemberRole {
    Host,
    Member,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncMember {
    pub id: String,
    pub nickname: String,
    pub role: SyncMemberRole,
    pub online: bool,
    pub joined_at_ms: u64,
    pub permissions: SyncMemberPermissions,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncQueueItem {
    pub id: String,
    pub track_id: String,
    pub requested_by: String,
    pub requested_by_id: String,
    pub created_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncPlaybackClock {
    pub status: SyncPlaybackStatus,
    pub track_id: Option<String>,
    pub queue_item_id: Option<String>,
    pub position_ms: u64,
    pub anchor_server_ms: u64,
    pub mode: SyncPlaybackMode,
    pub revision: u64,
    pub media_epoch: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncRoomSnapshot {
    pub protocol_version: u32,
    pub room_id: String,
    pub room_name: String,
    pub join_code: String,
    pub host_id: String,
    pub host_urls: Vec<String>,
    pub revision: u64,
    pub server_time_ms: u64,
    pub new_member_permissions: SyncMemberPermissions,
    pub members: Vec<SyncMember>,
    pub tracks: Vec<SyncTrack>,
    pub queue: Vec<SyncQueueItem>,
    pub playback: SyncPlaybackClock,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredSyncHost {
    pub id: String,
    pub room_name: String,
    pub join_code: String,
    pub host: String,
    pub port: u16,
    pub url: String,
    pub member_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub now_playing: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncHostInfo {
    pub room_id: String,
    pub room_name: String,
    pub join_code: String,
    pub port: u16,
    pub local_url: String,
    pub lan_urls: Vec<String>,
    pub ws_local_url: String,
    pub host_secret: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum SyncPlaybackAction {
    Play,
    Pause,
    Seek,
    Next,
    Prev,
    SetMode,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum SyncClientMessage {
    #[serde(rename = "hello", rename_all = "camelCase")]
    Hello {
        #[serde(default)]
        protocol_version: Option<u32>,
        client_id: String,
        nickname: String,
        #[serde(default)]
        join_code: Option<String>,
        #[serde(default)]
        host_secret: Option<String>,
    },
    #[serde(rename = "clock.ping", rename_all = "camelCase")]
    ClockPing { client_sent_ms: u64 },
    #[serde(rename = "playback.command", rename_all = "camelCase")]
    PlaybackCommand {
        action: SyncPlaybackAction,
        #[serde(default)]
        track_id: Option<String>,
        #[serde(default)]
        queue_item_id: Option<String>,
        #[serde(default)]
        position_ms: Option<u64>,
        #[serde(default)]
        mode: Option<SyncPlaybackMode>,
        #[serde(default)]
        expected_revision: Option<u64>,
    },
    #[serde(rename = "library.upsert", rename_all = "camelCase")]
    LibraryUpsert { tracks: Vec<SyncTrack> },
    #[serde(rename = "library.remove", rename_all = "camelCase")]
    LibraryRemove { track_ids: Vec<String> },
    #[serde(rename = "queue.add", rename_all = "camelCase")]
    QueueAdd { track_ids: Vec<String> },
    #[serde(rename = "queue.remove", rename_all = "camelCase")]
    QueueRemove { queue_item_ids: Vec<String> },
    #[serde(rename = "queue.reorder", rename_all = "camelCase")]
    QueueReorder { queue_item_ids: Vec<String> },
    #[serde(rename = "queue.clear")]
    QueueClear,
    #[serde(rename = "room.update", rename_all = "camelCase")]
    RoomUpdate {
        #[serde(default)]
        room_name: Option<String>,
        #[serde(default)]
        new_member_permissions: Option<SyncMemberPermissions>,
    },
    #[serde(rename = "member.permissions", rename_all = "camelCase")]
    MemberPermissions {
        member_id: String,
        permissions: SyncMemberPermissions,
    },
    #[serde(rename = "member.kick", rename_all = "camelCase")]
    MemberKick { member_id: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum SyncServerMessage {
    #[serde(rename = "welcome", rename_all = "camelCase")]
    Welcome {
        member_id: String,
        snapshot: SyncRoomSnapshot,
    },
    #[serde(rename = "snapshot", rename_all = "camelCase")]
    Snapshot { snapshot: SyncRoomSnapshot },
    #[serde(rename = "clock.pong", rename_all = "camelCase")]
    ClockPong {
        client_sent_ms: u64,
        server_received_ms: u64,
        server_sent_ms: u64,
    },
    #[serde(rename = "error", rename_all = "camelCase")]
    Error { code: String, message: String },
    #[serde(rename = "kicked", rename_all = "camelCase")]
    Kicked { reason: String },
}
