use crate::protocol::{
    SyncMember, SyncMemberPermissions, SyncMemberRole, SyncPlaybackAction, SyncPlaybackClock,
    SyncPlaybackMode, SyncPlaybackStatus, SyncQueueItem, SyncRoomSnapshot, SyncTrack,
    SYNC_ROOM_PROTOCOL_VERSION,
};
use rand::Rng;
use std::collections::{HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

const MAX_TRACKS: usize = 2_000;
const MAX_QUEUE_ITEMS: usize = 1_000;

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn generate_join_code() -> String {
    const CHARS: &[u8] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let mut rng = rand::rng();
    (0..6)
        .map(|_| {
            let idx = rng.random_range(0..CHARS.len());
            CHARS[idx] as char
        })
        .collect()
}

#[derive(Debug, Clone)]
pub struct RoomEngine {
    pub room_id: String,
    pub room_name: String,
    pub join_code: String,
    pub host_secret: String,
    pub host_id: String,
    pub host_urls: Vec<String>,
    pub revision: u64,
    pub new_member_permissions: SyncMemberPermissions,
    pub members: Vec<SyncMember>,
    pub tracks: Vec<SyncTrack>,
    pub queue: Vec<SyncQueueItem>,
    pub playback: SyncPlaybackClock,
    history: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RoomError {
    Unauthorized(String),
    BadRequest(String),
}

impl RoomEngine {
    pub fn new(
        room_name: String,
        host_urls: Vec<String>,
        initial_tracks: Vec<SyncTrack>,
    ) -> Self {
        let now = now_unix_ms();
        let room_id = format!("room_{}", Uuid::new_v4().simple());
        let join_code = generate_join_code();
        let host_secret = Uuid::new_v4().simple().to_string();
        let tracks: Vec<SyncTrack> = initial_tracks.into_iter().take(MAX_TRACKS).collect();

        Self {
            room_id,
            room_name: if room_name.trim().is_empty() {
                "一起听房间".to_owned()
            } else {
                room_name.trim().chars().take(120).collect()
            },
            join_code,
            host_secret,
            host_id: String::new(),
            host_urls,
            revision: 1,
            new_member_permissions: SyncMemberPermissions::default(),
            members: Vec::new(),
            tracks,
            queue: Vec::new(),
            playback: SyncPlaybackClock {
                status: SyncPlaybackStatus::Idle,
                track_id: None,
                queue_item_id: None,
                position_ms: 0,
                anchor_server_ms: now,
                mode: SyncPlaybackMode::Sequence,
                revision: 1,
                media_epoch: 1,
            },
            history: Vec::new(),
        }
    }

    pub fn snapshot(&self) -> SyncRoomSnapshot {
        SyncRoomSnapshot {
            protocol_version: SYNC_ROOM_PROTOCOL_VERSION,
            room_id: self.room_id.clone(),
            room_name: self.room_name.clone(),
            join_code: self.join_code.clone(),
            host_id: self.host_id.clone(),
            host_urls: self.host_urls.clone(),
            revision: self.revision,
            server_time_ms: now_unix_ms(),
            new_member_permissions: self.new_member_permissions,
            members: self.members.clone(),
            tracks: self.tracks.clone(),
            queue: self.queue.clone(),
            playback: self.playback.clone(),
        }
    }

    pub fn online_member_count(&self) -> usize {
        self.members.iter().filter(|m| m.online).count()
    }

    pub fn current_track_summary(&self) -> Option<String> {
        let track_id = self.playback.track_id.as_deref()?;
        let track = self.tracks.iter().find(|t| t.id == track_id)?;
        Some(format!("{} - {}", track.title, track.artist))
    }

    pub fn join_member(
        &mut self,
        client_id: String,
        nickname: String,
        join_code: Option<&str>,
        host_secret: Option<&str>,
    ) -> Result<String, RoomError> {
        let is_host_auth = host_secret
            .map(|secret| secret == self.host_secret)
            .unwrap_or(false);

        if !is_host_auth {
            if let Some(code) = join_code {
                let normalized = code.trim().to_uppercase();
                if !normalized.is_empty() && normalized != self.join_code {
                    return Err(RoomError::Unauthorized("房间码不正确。".to_owned()));
                }
            }
        }

        let clean_id = client_id.trim();
        let member_id = if clean_id.is_empty() {
            format!("member_{}", Uuid::new_v4().simple())
        } else {
            clean_id.chars().take(128).collect()
        };
        let clean_nick: String = {
            let trimmed = nickname.trim();
            if trimmed.is_empty() {
                if is_host_auth {
                    "房主".to_owned()
                } else {
                    "听众".to_owned()
                }
            } else {
                trimmed.chars().take(80).collect()
            }
        };

        let now = now_unix_ms();
        if is_host_auth {
            self.host_id = member_id.clone();
        } else if self.host_id.is_empty() {
            self.host_id = member_id.clone();
        }

        let role = if member_id == self.host_id {
            SyncMemberRole::Host
        } else {
            SyncMemberRole::Member
        };

        if let Some(existing) = self.members.iter_mut().find(|m| m.id == member_id) {
            existing.nickname = clean_nick;
            existing.online = true;
            existing.role = role;
            if role == SyncMemberRole::Host {
                existing.permissions = SyncMemberPermissions::default();
            }
        } else {
            self.members.push(SyncMember {
                id: member_id.clone(),
                nickname: clean_nick,
                role,
                online: true,
                joined_at_ms: now,
                permissions: if role == SyncMemberRole::Host {
                    SyncMemberPermissions::default()
                } else {
                    self.new_member_permissions
                },
            });
        }

        self.revision += 1;
        Ok(member_id)
    }

    pub fn disconnect_member(&mut self, member_id: &str) {
        if let Some(member) = self.members.iter_mut().find(|m| m.id == member_id) {
            member.online = false;
            self.revision += 1;
        }
    }

    pub fn upsert_tracks(
        &mut self,
        member_id: &str,
        incoming: Vec<SyncTrack>,
    ) -> Result<(), RoomError> {
        self.assert_permission(member_id, |p| p.library)?;
        if incoming.is_empty() {
            return Ok(());
        }

        for mut track in incoming {
            if track.id.trim().is_empty() {
                track.id = format!("track_{}", Uuid::new_v4().simple());
            }
            if let Some(existing) = self.tracks.iter_mut().find(|t| {
                t.id == track.id
                    || (t.source_ref.provider == track.source_ref.provider
                        && t.source_ref.track_id == track.source_ref.track_id)
            }) {
                let keep_id = existing.id.clone();
                *existing = track;
                existing.id = keep_id;
            } else if self.tracks.len() < MAX_TRACKS {
                self.tracks.insert(0, track);
            }
        }

        self.revision += 1;
        Ok(())
    }

    pub fn remove_tracks(
        &mut self,
        member_id: &str,
        track_ids: &[String],
    ) -> Result<(), RoomError> {
        self.assert_permission(member_id, |p| p.library)?;
        let remove_set: HashSet<&str> = track_ids.iter().map(String::as_str).collect();
        self.tracks.retain(|t| !remove_set.contains(t.id.as_str()));
        self.queue.retain(|q| !remove_set.contains(q.track_id.as_str()));

        if let Some(current_id) = self.playback.track_id.as_deref() {
            if remove_set.contains(current_id) {
                self.playback.status = SyncPlaybackStatus::Idle;
                self.playback.track_id = None;
                self.playback.queue_item_id = None;
                self.playback.position_ms = 0;
                self.playback.anchor_server_ms = now_unix_ms();
                self.playback.revision += 1;
                self.playback.media_epoch += 1;
            }
        }

        self.revision += 1;
        Ok(())
    }

    pub fn add_to_queue(
        &mut self,
        member_id: &str,
        track_ids: &[String],
    ) -> Result<(), RoomError> {
        self.assert_permission(member_id, |p| p.queue)?;
        let nickname = self
            .members
            .iter()
            .find(|m| m.id == member_id)
            .map(|m| m.nickname.clone())
            .unwrap_or_else(|| "成员".to_owned());
        let existing_tracks: HashSet<&str> = self.tracks.iter().map(|t| t.id.as_str()).collect();
        let now = now_unix_ms();

        for track_id in track_ids {
            if self.queue.len() >= MAX_QUEUE_ITEMS {
                break;
            }
            if !existing_tracks.contains(track_id.as_str()) {
                continue;
            }
            self.queue.push(SyncQueueItem {
                id: format!("q_{}", Uuid::new_v4().simple()),
                track_id: track_id.clone(),
                requested_by: nickname.clone(),
                requested_by_id: member_id.to_owned(),
                created_at_ms: now,
            });
        }

        self.revision += 1;
        Ok(())
    }

    pub fn remove_from_queue(
        &mut self,
        member_id: &str,
        queue_item_ids: &[String],
    ) -> Result<(), RoomError> {
        self.assert_permission(member_id, |p| p.queue)?;
        let remove_set: HashSet<&str> = queue_item_ids.iter().map(String::as_str).collect();
        self.queue.retain(|item| !remove_set.contains(item.id.as_str()));
        if let Some(qid) = self.playback.queue_item_id.as_deref() {
            if remove_set.contains(qid) {
                self.playback.queue_item_id = None;
            }
        }
        self.revision += 1;
        Ok(())
    }

    pub fn reorder_queue(
        &mut self,
        member_id: &str,
        ordered_ids: &[String],
    ) -> Result<(), RoomError> {
        self.assert_permission(member_id, |p| p.queue)?;
        let mut by_id: HashMap<String, SyncQueueItem> = self
            .queue
            .drain(..)
            .map(|item| (item.id.clone(), item))
            .collect();
        let mut next_queue = Vec::with_capacity(by_id.len());
        for id in ordered_ids {
            if let Some(item) = by_id.remove(id) {
                next_queue.push(item);
            }
        }
        next_queue.extend(by_id.into_values());
        self.queue = next_queue;
        self.revision += 1;
        Ok(())
    }

    pub fn clear_queue(&mut self, member_id: &str) -> Result<(), RoomError> {
        self.assert_permission(member_id, |p| p.queue)?;
        self.queue.clear();
        self.playback.queue_item_id = None;
        self.revision += 1;
        Ok(())
    }

    pub fn apply_playback_command(
        &mut self,
        member_id: &str,
        action: SyncPlaybackAction,
        track_id: Option<String>,
        queue_item_id: Option<String>,
        position_ms: Option<u64>,
        mode: Option<SyncPlaybackMode>,
    ) -> Result<(), RoomError> {
        self.assert_permission(member_id, |p| p.playback)?;
        let now = now_unix_ms();

        match action {
            SyncPlaybackAction::SetMode => {
                let next_mode = mode
                    .ok_or_else(|| RoomError::BadRequest("缺少播放模式参数。".to_owned()))?;
                self.playback.mode = next_mode;
                self.playback.revision += 1;
            }
            SyncPlaybackAction::Pause => {
                let current_pos = self.effective_position_ms(now);
                self.playback.status = SyncPlaybackStatus::Paused;
                self.playback.position_ms = position_ms.unwrap_or(current_pos);
                self.playback.anchor_server_ms = now;
                self.playback.revision += 1;
            }
            SyncPlaybackAction::Seek => {
                let target_ms = position_ms.unwrap_or(0);
                self.playback.position_ms = self.clamp_position_ms(target_ms);
                self.playback.anchor_server_ms = now;
                self.playback.revision += 1;
            }
            SyncPlaybackAction::Play => {
                if let Some(qid) = queue_item_id {
                    let q_item = self
                        .queue
                        .iter()
                        .find(|q| q.id == qid)
                        .cloned()
                        .ok_or_else(|| RoomError::BadRequest("队列条目不存在。".to_owned()))?;
                    self.start_track(q_item.track_id, Some(q_item.id), position_ms.unwrap_or(0), now);
                } else if let Some(tid) = track_id {
                    if !self.tracks.iter().any(|t| t.id == tid) {
                        return Err(RoomError::BadRequest("曲库中未找到该曲目。".to_owned()));
                    }
                    let same_track = self.playback.track_id.as_deref() == Some(tid.as_str());
                    if same_track && position_ms.is_none() && self.playback.status == SyncPlaybackStatus::Paused {
                        self.playback.status = SyncPlaybackStatus::Playing;
                        self.playback.anchor_server_ms = now;
                        self.playback.revision += 1;
                    } else {
                        self.start_track(tid, None, position_ms.unwrap_or(0), now);
                    }
                } else if self.playback.track_id.is_some() {
                    if let Some(pos) = position_ms {
                        self.playback.position_ms = self.clamp_position_ms(pos);
                    }
                    self.playback.status = SyncPlaybackStatus::Playing;
                    self.playback.anchor_server_ms = now;
                    self.playback.revision += 1;
                } else if let Some(first_q) = self.queue.first().cloned() {
                    self.start_track(first_q.track_id, Some(first_q.id), 0, now);
                } else if let Some(first_track) = self.tracks.first().cloned() {
                    self.start_track(first_track.id, None, 0, now);
                } else {
                    return Err(RoomError::BadRequest("房间内暂无可播放曲目。".to_owned()));
                }
            }
            SyncPlaybackAction::Next => {
                self.advance_next(now);
            }
            SyncPlaybackAction::Prev => {
                self.advance_prev(now);
            }
        }

        self.revision += 1;
        Ok(())
    }

    pub fn update_room(
        &mut self,
        member_id: &str,
        room_name: Option<String>,
        new_member_permissions: Option<SyncMemberPermissions>,
    ) -> Result<(), RoomError> {
        self.assert_host(member_id)?;
        if let Some(name) = room_name {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                self.room_name = trimmed.chars().take(120).collect();
            }
        }
        if let Some(perms) = new_member_permissions {
            self.new_member_permissions = perms;
        }
        self.revision += 1;
        Ok(())
    }

    pub fn update_member_permissions(
        &mut self,
        actor_id: &str,
        target_member_id: &str,
        permissions: SyncMemberPermissions,
    ) -> Result<(), RoomError> {
        self.assert_host(actor_id)?;
        if target_member_id == self.host_id {
            return Err(RoomError::BadRequest("不能修改房主权限。".to_owned()));
        }
        let target = self
            .members
            .iter_mut()
            .find(|m| m.id == target_member_id)
            .ok_or_else(|| RoomError::BadRequest("目标成员不存在。".to_owned()))?;
        target.permissions = permissions;
        self.revision += 1;
        Ok(())
    }

    pub fn kick_member(
        &mut self,
        actor_id: &str,
        target_member_id: &str,
    ) -> Result<(), RoomError> {
        self.assert_host(actor_id)?;
        if target_member_id == self.host_id {
            return Err(RoomError::BadRequest("不能移出房主自己。".to_owned()));
        }
        self.members.retain(|m| m.id != target_member_id);
        self.revision += 1;
        Ok(())
    }

    fn start_track(
        &mut self,
        track_id: String,
        queue_item_id: Option<String>,
        position_ms: u64,
        now: u64,
    ) {
        if let Some(prev) = self.playback.track_id.clone() {
            if prev != track_id {
                self.history.push(prev);
                if self.history.len() > 64 {
                    self.history.remove(0);
                }
            }
        }
        self.playback.status = SyncPlaybackStatus::Playing;
        self.playback.track_id = Some(track_id);
        self.playback.queue_item_id = queue_item_id;
        self.playback.position_ms = position_ms;
        self.playback.anchor_server_ms = now;
        self.playback.revision += 1;
        self.playback.media_epoch += 1;
    }

    fn advance_next(&mut self, now: u64) {
        if self.playback.mode == SyncPlaybackMode::Single {
            if let Some(current_id) = self.playback.track_id.clone() {
                let qid = self.playback.queue_item_id.clone();
                self.start_track(current_id, qid, 0, now);
                return;
            }
        }

        if !self.queue.is_empty() {
            if let Some(current_qid) = self.playback.queue_item_id.as_deref() {
                if let Some(idx) = self.queue.iter().position(|q| q.id == current_qid) {
                    let next_idx = if self.playback.mode == SyncPlaybackMode::Shuffle && self.queue.len() > 1 {
                        let mut rng = rand::rng();
                        let mut candidate = rng.random_range(0..self.queue.len());
                        if candidate == idx {
                            candidate = (idx + 1) % self.queue.len();
                        }
                        candidate
                    } else {
                        (idx + 1) % self.queue.len()
                    };
                    let next_item = self.queue[next_idx].clone();
                    self.start_track(next_item.track_id, Some(next_item.id), 0, now);
                    return;
                }
            }
            let first = self.queue[0].clone();
            self.start_track(first.track_id, Some(first.id), 0, now);
            return;
        }

        if self.tracks.is_empty() {
            self.playback.status = SyncPlaybackStatus::Idle;
            self.playback.track_id = None;
            self.playback.queue_item_id = None;
            self.playback.position_ms = 0;
            self.playback.anchor_server_ms = now;
            self.playback.revision += 1;
            self.playback.media_epoch += 1;
            return;
        }

        let current_idx = self
            .playback
            .track_id
            .as_deref()
            .and_then(|id| self.tracks.iter().position(|t| t.id == id));

        let next_idx = match (self.playback.mode, current_idx) {
            (SyncPlaybackMode::Shuffle, Some(idx)) if self.tracks.len() > 1 => {
                let mut rng = rand::rng();
                let mut candidate = rng.random_range(0..self.tracks.len());
                if candidate == idx {
                    candidate = (idx + 1) % self.tracks.len();
                }
                candidate
            }
            (_, Some(idx)) => (idx + 1) % self.tracks.len(),
            (_, None) => 0,
        };
        let next_track_id = self.tracks[next_idx].id.clone();
        self.start_track(next_track_id, None, 0, now);
    }

    fn advance_prev(&mut self, now: u64) {
        if let Some(prev_id) = self.history.pop() {
            if self.tracks.iter().any(|t| t.id == prev_id) {
                self.start_track(prev_id, None, 0, now);
                return;
            }
        }
        if !self.tracks.is_empty() {
            let current_idx = self
                .playback
                .track_id
                .as_deref()
                .and_then(|id| self.tracks.iter().position(|t| t.id == id))
                .unwrap_or(0);
            let prev_idx = if current_idx == 0 {
                self.tracks.len() - 1
            } else {
                current_idx - 1
            };
            let prev_id = self.tracks[prev_idx].id.clone();
            self.start_track(prev_id, None, 0, now);
        }
    }

    fn effective_position_ms(&self, now: u64) -> u64 {
        if self.playback.status != SyncPlaybackStatus::Playing {
            return self.playback.position_ms;
        }
        let elapsed = now.saturating_sub(self.playback.anchor_server_ms);
        self.clamp_position_ms(self.playback.position_ms.saturating_add(elapsed))
    }

    fn clamp_position_ms(&self, pos_ms: u64) -> u64 {
        let duration = self
            .playback
            .track_id
            .as_deref()
            .and_then(|id| self.tracks.iter().find(|t| t.id == id))
            .map(|t| t.duration_ms)
            .unwrap_or(0);
        if duration > 0 {
            pos_ms.min(duration)
        } else {
            pos_ms
        }
    }

    fn assert_host(&self, member_id: &str) -> Result<(), RoomError> {
        if member_id == self.host_id {
            Ok(())
        } else {
            Err(RoomError::Unauthorized("只有房主可以执行该操作。".to_owned()))
        }
    }

    fn assert_permission(
        &self,
        member_id: &str,
        check: impl FnOnce(&SyncMemberPermissions) -> bool,
    ) -> Result<(), RoomError> {
        if member_id == self.host_id {
            return Ok(());
        }
        let member = self
            .members
            .iter()
            .find(|m| m.id == member_id)
            .ok_or_else(|| RoomError::Unauthorized("请先加入一起听房间。".to_owned()))?;
        if member.role == SyncMemberRole::Host || check(&member.permissions) {
            Ok(())
        } else {
            Err(RoomError::Unauthorized("当前没有该操作权限。".to_owned()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::{SyncTrackSourceRef, SyncTrackSourceType};

    fn sample_track(id: &str, title: &str) -> SyncTrack {
        SyncTrack {
            id: id.to_owned(),
            title: title.to_owned(),
            artist: "周杰伦".to_owned(),
            album: None,
            duration_ms: 240_000,
            artwork_url: None,
            source_type: SyncTrackSourceType::Bilibili,
            source_ref: SyncTrackSourceRef {
                provider: SyncTrackSourceType::Bilibili,
                track_id: format!("BV1xx411c7mD:{id}"),
            },
            lyrics: None,
            translated_lyrics: None,
            romanized_lyrics: None,
            added_by: None,
        }
    }

    #[test]
    fn host_and_member_playback_and_permissions() {
        let mut engine = RoomEngine::new(
            "夜听房".to_owned(),
            vec!["http://192.168.1.8:17890".to_owned()],
            vec![sample_track("t1", "晴天"), sample_track("t2", "夜曲")],
        );
        let secret = engine.host_secret.clone();
        let code = engine.join_code.clone();

        let host_id = engine
            .join_member("host_1".into(), "房主".into(), None, Some(&secret))
            .unwrap();
        let guest_id = engine
            .join_member("guest_1".into(), "小王".into(), Some(&code), None)
            .unwrap();

        engine
            .apply_playback_command(&host_id, SyncPlaybackAction::Play, Some("t1".into()), None, None, None)
            .unwrap();
        assert_eq!(engine.playback.status, SyncPlaybackStatus::Playing);
        assert_eq!(engine.playback.track_id.as_deref(), Some("t1"));

        // Revoke guest playback permission
        engine
            .update_member_permissions(
                &host_id,
                &guest_id,
                SyncMemberPermissions {
                    playback: false,
                    queue: true,
                    library: true,
                },
            )
            .unwrap();
        assert!(engine
            .apply_playback_command(&guest_id, SyncPlaybackAction::Pause, None, None, None, None)
            .is_err());

        // Next track advances cleanly
        engine
            .apply_playback_command(&host_id, SyncPlaybackAction::Next, None, None, None, None)
            .unwrap();
        assert_eq!(engine.playback.track_id.as_deref(), Some("t2"));
    }
}
