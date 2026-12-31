import { Play, Trash2, Upload } from "lucide-react";
import { SyncRoomPanel } from "@soqaro/sync-room";
import { isTauriRuntime } from "@/lib/bridge";
import { formatDurationMs, trackToSyncTrack } from "@/lib/format";
import { usePlayerStore } from "@/stores/player-store";
import { useSettingsStore } from "@/stores/settings-store";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";

export function SyncRoomView({ controller }: { controller: UnifiedAudioController }) {
  const nickname = useSettingsStore((s) => s.nickname);
  const setNickname = useSettingsStore((s) => s.setNickname);
  const localQueue = usePlayerStore((s) => s.queue);

  const snapshot = controller.sync.state.snapshot;
  const isDesktop = isTauriRuntime();

  const handleImportLocalQueue = () => {
    if (localQueue.length === 0) return;
    const tracks = localQueue.map(trackToSyncTrack);
    controller.sync.upsertTracks(tracks);
    controller.sync.addToQueue(tracks.map((t) => t.id));
  };

  return (
    <div className="app-scroll flex h-full flex-col gap-4 overflow-y-auto pr-1">
      <SyncRoomPanel
        sync={controller.sync}
        nickname={nickname}
        onNicknameChange={setNickname}
        canHost={isDesktop}
        initialTracksProvider={() => localQueue.map(trackToSyncTrack)}
      />

      {controller.isSyncMode && snapshot ? (
        <section
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{
            border: "0.5px solid var(--surface-border)",
            backgroundColor: "var(--background-secondary)"
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">房间共享曲库 ({snapshot.tracks.length})</h3>
            {isDesktop && localQueue.length > 0 ? (
              <button
                type="button"
                onClick={handleImportLocalQueue}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs cursor-pointer"
                style={{
                  border: "0.5px solid var(--surface-border)",
                  color: "var(--foreground-muted)"
                }}
              >
                <Upload size={13} />
                <span>同步当前本地队列</span>
              </button>
            ) : null}
          </div>

          {snapshot.tracks.length === 0 ? (
            <div className="py-8 text-center text-xs text-foreground-muted">
              前往搜歌页搜索曲目即可添加到共享房间
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: "var(--surface-border)" }}>
              {snapshot.tracks.map((track) => {
                const isCurrent = snapshot.playback.trackId === track.id;
                return (
                  <div
                    key={track.id}
                    className="flex items-center justify-between gap-3 py-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        controller.sync.sendPlaybackCommand({
                          action: "play",
                          trackId: track.id
                        })
                      }
                      className="flex flex-1 min-w-0 items-center gap-2.5 text-left cursor-pointer"
                    >
                      <Play
                        size={13}
                        className="shrink-0"
                        style={{
                          color: isCurrent ? "var(--accent)" : "var(--foreground-muted)"
                        }}
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className="truncate text-sm font-medium"
                          style={{ color: isCurrent ? "var(--accent)" : "var(--foreground)" }}
                        >
                          {track.title}
                        </div>
                        <div className="truncate text-xs text-foreground-muted">
                          {track.artist}
                        </div>
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-2">
                      {track.durationMs > 0 ? (
                        <span className="tabular-nums text-foreground-muted">
                          {formatDurationMs(track.durationMs)}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        aria-label="移出房间曲库"
                        onClick={() => controller.sync.removeTracks([track.id])}
                        className="text-foreground-muted hover:text-foreground cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
