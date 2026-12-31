use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredTrack {
    pub id: String,
    pub title: String,
    pub artist: String,
    #[serde(default)]
    pub album: Option<String>,
    pub duration_ms: u64,
    #[serde(default)]
    pub artwork_url: Option<String>,
    pub source_type: String,
    pub provider_track_id: String,
    #[serde(default)]
    pub quality: Option<String>,
    #[serde(default)]
    pub lyrics: Option<String>,
    #[serde(default)]
    pub translated_lyrics: Option<String>,
    #[serde(default)]
    pub romanized_lyrics: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalPlaylist {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub cover_url: Option<String>,
    pub tracks: Vec<StoredTrack>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredProviderAccount {
    pub provider: String,
    pub user_id: Option<String>,
    pub nickname: Option<String>,
    pub avatar_url: Option<String>,
    pub cookie: String,
    pub updated_at_ms: i64,
}

pub struct LocalDatabase {
    conn: Mutex<Connection>,
}

impl LocalDatabase {
    /// Portable-aware data directory resolution:
    /// - If `portable.txt` or `./data` exists alongside the executable (portable build),
    ///   keep all user data right beside the `.exe`.
    /// - Otherwise use the OS user data dir (`%APPDATA%/com.soqaro.lite`).
    pub fn resolve_data_dir(fallback_app_data: PathBuf) -> PathBuf {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(exe_dir) = exe.parent() {
                if exe_dir.join("portable.txt").exists() || exe_dir.join("data").is_dir() {
                    return exe_dir.join("data");
                }
            }
        }
        fallback_app_data
    }

    pub fn open(data_dir: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&data_dir)
            .map_err(|e| format!("failed to create data directory {}: {e}", data_dir.display()))?;
        let db_path = data_dir.join("soqaro-lite.db");
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("failed to open SQLite database {}: {e}", db_path.display()))?;

        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA busy_timeout = 5000;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS playlists (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                description TEXT,
                cover_url TEXT,
                created_at_ms INTEGER NOT NULL,
                updated_at_ms INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS playlist_tracks (
                playlist_id TEXT NOT NULL,
                position INTEGER NOT NULL,
                track_id TEXT NOT NULL,
                track_json TEXT NOT NULL,
                PRIMARY KEY (playlist_id, track_id),
                FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS favorites (
                provider TEXT NOT NULL,
                provider_track_id TEXT NOT NULL,
                track_json TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL,
                PRIMARY KEY (provider, provider_track_id)
            );

            CREATE TABLE IF NOT EXISTS play_history (
                id TEXT PRIMARY KEY,
                track_key TEXT NOT NULL UNIQUE,
                track_json TEXT NOT NULL,
                played_at_ms INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS provider_accounts (
                provider TEXT PRIMARY KEY,
                user_id TEXT,
                nickname TEXT,
                avatar_url TEXT,
                cookie TEXT NOT NULL,
                updated_at_ms INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS kv_settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at_ms INTEGER NOT NULL
            );
            "#,
        )
        .map_err(|e| format!("failed to initialize SQLite schema: {e}"))?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn list_playlists(&self) -> Result<Vec<LocalPlaylist>, String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        let mut stmt = conn
            .prepare("SELECT id, title, description, cover_url, created_at_ms, updated_at_ms FROM playlists ORDER BY updated_at_ms DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, i64>(4)?,
                    row.get::<_, i64>(5)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        let mut playlists = Vec::new();
        for row in rows {
            let (id, title, description, cover_url, created_at_ms, updated_at_ms) =
                row.map_err(|e| e.to_string())?;
            let tracks = load_playlist_tracks(&conn, &id)?;
            playlists.push(LocalPlaylist {
                id,
                title,
                description,
                cover_url,
                tracks,
                created_at_ms,
                updated_at_ms,
            });
        }
        Ok(playlists)
    }

    pub fn create_playlist(
        &self,
        title: String,
        description: Option<String>,
    ) -> Result<LocalPlaylist, String> {
        let title = title.trim().to_owned();
        if title.is_empty() {
            return Err("歌单名称不能为空。".to_owned());
        }
        let id = format!("pl_{}", Uuid::new_v4().simple());
        let now = now_ms();
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        conn.execute(
            "INSERT INTO playlists (id, title, description, cover_url, created_at_ms, updated_at_ms) VALUES (?1, ?2, ?3, NULL, ?4, ?4)",
            params![id, title, description, now],
        )
        .map_err(|e| e.to_string())?;
        Ok(LocalPlaylist {
            id,
            title,
            description,
            cover_url: None,
            tracks: Vec::new(),
            created_at_ms: now,
            updated_at_ms: now,
        })
    }

    pub fn rename_playlist(
        &self,
        playlist_id: &str,
        title: String,
        description: Option<String>,
    ) -> Result<(), String> {
        let title = title.trim().to_owned();
        if title.is_empty() {
            return Err("歌单名称不能为空。".to_owned());
        }
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        conn.execute(
            "UPDATE playlists SET title = ?1, description = ?2, updated_at_ms = ?3 WHERE id = ?4",
            params![title, description, now_ms(), playlist_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_playlist(&self, playlist_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        conn.execute("DELETE FROM playlists WHERE id = ?1", params![playlist_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn add_tracks_to_playlist(
        &self,
        playlist_id: &str,
        tracks: Vec<StoredTrack>,
    ) -> Result<LocalPlaylist, String> {
        let mut conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let max_pos: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(position), -1) FROM playlist_tracks WHERE playlist_id = ?1",
                params![playlist_id],
                |row| row.get(0),
            )
            .unwrap_or(-1);

        let mut next_pos = max_pos + 1;
        let mut first_cover: Option<String> = None;
        for track in tracks {
            if first_cover.is_none() {
                first_cover = track.artwork_url.clone();
            }
            let json = serde_json::to_string(&track).map_err(|e| e.to_string())?;
            let changed = tx
                .execute(
                    "INSERT OR REPLACE INTO playlist_tracks (playlist_id, position, track_id, track_json) VALUES (?1, ?2, ?3, ?4)",
                    params![playlist_id, next_pos, track.id, json],
                )
                .map_err(|e| e.to_string())?;
            if changed > 0 {
                next_pos += 1;
            }
        }

        let now = now_ms();
        tx.execute(
            "UPDATE playlists SET updated_at_ms = ?1, cover_url = COALESCE(cover_url, ?2) WHERE id = ?3",
            params![now, first_cover, playlist_id],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;

        let (title, description, cover_url, created_at_ms, updated_at_ms): (
            String,
            Option<String>,
            Option<String>,
            i64,
            i64,
        ) = conn
            .query_row(
                "SELECT title, description, cover_url, created_at_ms, updated_at_ms FROM playlists WHERE id = ?1",
                params![playlist_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)),
            )
            .map_err(|e| e.to_string())?;
        let all_tracks = load_playlist_tracks(&conn, playlist_id)?;
        Ok(LocalPlaylist {
            id: playlist_id.to_owned(),
            title,
            description,
            cover_url,
            tracks: all_tracks,
            created_at_ms,
            updated_at_ms,
        })
    }

    pub fn remove_track_from_playlist(
        &self,
        playlist_id: &str,
        track_id: &str,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1 AND track_id = ?2",
            params![playlist_id, track_id],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "UPDATE playlists SET updated_at_ms = ?1 WHERE id = ?2",
            params![now_ms(), playlist_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_favorites(&self) -> Result<Vec<StoredTrack>, String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        let mut stmt = conn
            .prepare("SELECT track_json FROM favorites ORDER BY created_at_ms DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        let mut items = Vec::new();
        for row in rows {
            if let Ok(json) = row {
                if let Ok(track) = serde_json::from_str::<StoredTrack>(&json) {
                    items.push(track);
                }
            }
        }
        Ok(items)
    }

    pub fn toggle_favorite(&self, track: StoredTrack) -> Result<bool, String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        let exists: Option<i64> = conn
            .query_row(
                "SELECT 1 FROM favorites WHERE provider = ?1 AND provider_track_id = ?2",
                params![track.source_type, track.provider_track_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if exists.is_some() {
            conn.execute(
                "DELETE FROM favorites WHERE provider = ?1 AND provider_track_id = ?2",
                params![track.source_type, track.provider_track_id],
            )
            .map_err(|e| e.to_string())?;
            Ok(false)
        } else {
            let json = serde_json::to_string(&track).map_err(|e| e.to_string())?;
            conn.execute(
                "INSERT INTO favorites (provider, provider_track_id, track_json, created_at_ms) VALUES (?1, ?2, ?3, ?4)",
                params![track.source_type, track.provider_track_id, json, now_ms()],
            )
            .map_err(|e| e.to_string())?;
            Ok(true)
        }
    }

    pub fn record_play_history(&self, track: StoredTrack) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        let track_key = format!("{}:{}", track.source_type, track.provider_track_id);
        let json = serde_json::to_string(&track).map_err(|e| e.to_string())?;
        let id = format!("hist_{}", Uuid::new_v4().simple());
        conn.execute(
            "INSERT INTO play_history (id, track_key, track_json, played_at_ms) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(track_key) DO UPDATE SET track_json = excluded.track_json, played_at_ms = excluded.played_at_ms",
            params![id, track_key, json, now_ms()],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "DELETE FROM play_history WHERE id NOT IN (SELECT id FROM play_history ORDER BY played_at_ms DESC LIMIT 200)",
            [],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_play_history(&self, limit: usize) -> Result<Vec<StoredTrack>, String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        let mut stmt = conn
            .prepare("SELECT track_json FROM play_history ORDER BY played_at_ms DESC LIMIT ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![limit.min(200) as i64], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        let mut items = Vec::new();
        for row in rows {
            if let Ok(json) = row {
                if let Ok(track) = serde_json::from_str::<StoredTrack>(&json) {
                    items.push(track);
                }
            }
        }
        Ok(items)
    }

    pub fn get_provider_account(&self, provider: &str) -> Result<Option<StoredProviderAccount>, String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        conn.query_row(
            "SELECT provider, user_id, nickname, avatar_url, cookie, updated_at_ms FROM provider_accounts WHERE provider = ?1",
            params![provider],
            |row| {
                Ok(StoredProviderAccount {
                    provider: row.get(0)?,
                    user_id: row.get(1)?,
                    nickname: row.get(2)?,
                    avatar_url: row.get(3)?,
                    cookie: row.get(4)?,
                    updated_at_ms: row.get(5)?,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())
    }

    pub fn save_provider_account(&self, account: &StoredProviderAccount) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        conn.execute(
            "INSERT INTO provider_accounts (provider, user_id, nickname, avatar_url, cookie, updated_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(provider) DO UPDATE SET
               user_id = excluded.user_id,
               nickname = excluded.nickname,
               avatar_url = excluded.avatar_url,
               cookie = excluded.cookie,
               updated_at_ms = excluded.updated_at_ms",
            params![
                account.provider,
                account.user_id,
                account.nickname,
                account.avatar_url,
                account.cookie,
                account.updated_at_ms
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_provider_account(&self, provider: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        conn.execute(
            "DELETE FROM provider_accounts WHERE provider = ?1",
            params![provider],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<Value>, String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM kv_settings WHERE key = ?1",
                params![key],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        match raw {
            Some(s) => serde_json::from_str(&s).map(Some).map_err(|e| e.to_string()),
            None => Ok(None),
        }
    }

    pub fn set_setting(&self, key: &str, value: &Value) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "database lock poisoned".to_owned())?;
        let json = serde_json::to_string(value).map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO kv_settings (key, value_json, updated_at_ms) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at_ms = excluded.updated_at_ms",
            params![key, json, now_ms()],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }
}

fn load_playlist_tracks(conn: &Connection, playlist_id: &str) -> Result<Vec<StoredTrack>, String> {
    let mut stmt = conn
        .prepare("SELECT track_json FROM playlist_tracks WHERE playlist_id = ?1 ORDER BY position ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![playlist_id], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    let mut tracks = Vec::new();
    for row in rows {
        if let Ok(json) = row {
            if let Ok(track) = serde_json::from_str::<StoredTrack>(&json) {
                tracks.push(track);
            }
        }
    }
    Ok(tracks)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playlists_favorites_and_settings_roundtrip() {
        let tmp = std::env::temp_dir().join(format!("soqaro_db_test_{}", Uuid::new_v4().simple()));
        let db = LocalDatabase::open(tmp.clone()).unwrap();

        let pl = db.create_playlist("夜听清单".into(), None).unwrap();
        let track = StoredTrack {
            id: "bilibili:BV1xx411c7mD:1".into(),
            title: "晴天".into(),
            artist: "周杰伦".into(),
            album: None,
            duration_ms: 269_000,
            artwork_url: None,
            source_type: "bilibili".into(),
            provider_track_id: "BV1xx411c7mD:1".into(),
            quality: Some("exhigh".into()),
            lyrics: None,
            translated_lyrics: None,
            romanized_lyrics: None,
        };
        let updated = db.add_tracks_to_playlist(&pl.id, vec![track.clone()]).unwrap();
        assert_eq!(updated.tracks.len(), 1);

        assert!(db.toggle_favorite(track.clone()).unwrap());
        assert_eq!(db.list_favorites().unwrap().len(), 1);
        assert!(!db.toggle_favorite(track).unwrap());
        assert_eq!(db.list_favorites().unwrap().len(), 0);

        let _ = fs::remove_dir_all(tmp);
    }
}
