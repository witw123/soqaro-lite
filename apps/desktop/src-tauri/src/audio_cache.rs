use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedAudioEntry {
    pub file_name: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageBreakdown {
    pub data_dir: String,
    pub db_bytes: u64,
    pub audio_cache_bytes: u64,
    pub audio_cache_count: usize,
    pub total_bytes: u64,
    pub audio_files: Vec<CachedAudioEntry>,
}

pub struct AudioCacheManager {
    data_dir: PathBuf,
    audio_dir: PathBuf,
}

impl AudioCacheManager {
    pub fn new(data_dir: PathBuf) -> Result<Self, String> {
        let audio_dir = data_dir.join("cache").join("audio");
        fs::create_dir_all(&audio_dir)
            .map_err(|e| format!("failed to create audio cache dir: {e}"))?;
        Ok(Self {
            data_dir,
            audio_dir,
        })
    }

    pub fn breakdown(&self) -> Result<StorageBreakdown, String> {
        let db_path = self.data_dir.join("soqaro-lite.db");
        let db_wal = self.data_dir.join("soqaro-lite.db-wal");
        let db_bytes = file_len(&db_path) + file_len(&db_wal);

        let mut audio_files = Vec::new();
        let mut audio_cache_bytes = 0u64;

        if let Ok(entries) = fs::read_dir(&self.audio_dir) {
            for entry in entries.flatten() {
                if let Ok(meta) = entry.metadata() {
                    if meta.is_file() {
                        let size = meta.len();
                        audio_cache_bytes += size;
                        let modified_ms = meta
                            .modified()
                            .ok()
                            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                            .map(|d| d.as_millis() as u64)
                            .unwrap_or(0);
                        audio_files.push(CachedAudioEntry {
                            file_name: entry.file_name().to_string_lossy().to_string(),
                            size_bytes: size,
                            modified_ms,
                        });
                    }
                }
            }
        }
        audio_files.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));

        Ok(StorageBreakdown {
            data_dir: self.data_dir.to_string_lossy().to_string(),
            db_bytes,
            audio_cache_bytes,
            audio_cache_count: audio_files.len(),
            total_bytes: db_bytes + audio_cache_bytes,
            audio_files,
        })
    }

    pub fn clear_audio_cache(&self) -> Result<usize, String> {
        let mut removed = 0usize;
        if let Ok(entries) = fs::read_dir(&self.audio_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() && fs::remove_file(&path).is_ok() {
                    removed += 1;
                }
            }
        }
        Ok(removed)
    }

    pub fn remove_cached_file(&self, file_name: &str) -> Result<(), String> {
        if file_name.contains('/') || file_name.contains('\\') || file_name.contains("..") {
            return Err("Invalid cache file name".to_owned());
        }
        let target = self.audio_dir.join(file_name);
        if target.is_file() {
            fs::remove_file(&target).map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

fn file_len(path: &Path) -> u64 {
    fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}
