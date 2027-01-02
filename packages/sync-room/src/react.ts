import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SyncRoomClient, type SyncRoomClientState } from "./client";
import { PlaybackDriftController, type AudioSyncAdapter } from "./drift-controller";
import type {
  DiscoveredSyncHost,
  SyncHostInfo,
  SyncMemberPermissions,
  SyncPlaybackAction,
  SyncPlaybackMode,
  SyncTrack
} from "./protocol";

export interface SyncHostController {
  startHost(options: {
    roomName: string;
    hostNickname: string;
    port?: number;
    initialTracks?: SyncTrack[];
  }): Promise<SyncHostInfo & { hostSecret: string }>;
  stopHost(): Promise<void>;
  getHostInfo?(): Promise<(SyncHostInfo & { hostSecret?: string }) | null>;
  discoverLanHosts?(): Promise<DiscoveredSyncHost[]>;
}

export interface UseSyncRoomOptions {
  adapter: AudioSyncAdapter | null;
  clientId: string;
  nickname: string;
  hostController?: SyncHostController | null;
  autoConnectUrl?: string | null;
}

export interface UseSyncRoomResult {
  state: SyncRoomClientState;
  hostInfo: SyncHostInfo | null;
  isHosting: boolean;
  isBusy: boolean;
  autoplayBlocked: boolean;
  driftMs: number | null;
  syncError: string | null;
  discoveredHosts: DiscoveredSyncHost[];
  isDiscovering: boolean;
  startHosting: (roomName: string, initialTracks?: SyncTrack[]) => Promise<void>;
  stopHosting: () => Promise<void>;
  joinRoom: (serverUrl: string, joinCode?: string) => void;
  leaveRoom: () => void;
  refreshDiscovery: () => Promise<void>;
  unlockAudio: () => Promise<void>;
  sendPlaybackCommand: (input: {
    action: SyncPlaybackAction;
    trackId?: string;
    queueItemId?: string;
    positionMs?: number;
    mode?: SyncPlaybackMode;
  }) => boolean;
  upsertTracks: (tracks: SyncTrack[]) => boolean;
  removeTracks: (trackIds: string[]) => boolean;
  addToQueue: (trackIds: string[]) => boolean;
  removeFromQueue: (queueItemIds: string[]) => boolean;
  reorderQueue: (queueItemIds: string[]) => boolean;
  clearQueue: () => boolean;
  updateRoom: (input: {
    roomName?: string;
    newMemberPermissions?: SyncMemberPermissions;
  }) => boolean;
  updateMemberPermissions: (memberId: string, permissions: SyncMemberPermissions) => boolean;
  kickMember: (memberId: string) => boolean;
}

export function useSyncRoom(options: UseSyncRoomOptions): UseSyncRoomResult {
  const { adapter, clientId, nickname, hostController = null, autoConnectUrl = null } = options;

  const clientRef = useRef<SyncRoomClient | null>(null);
  if (!clientRef.current) {
    clientRef.current = new SyncRoomClient();
  }
  const client = clientRef.current;

  const [state, setState] = useState<SyncRoomClientState>(() => client.getState());
  const [hostInfo, setHostInfo] = useState<SyncHostInfo | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [driftMs, setDriftMs] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [discoveredHosts, setDiscoveredHosts] = useState<DiscoveredSyncHost[]>([]);
  const [isDiscovering, setIsDiscovering] = useState(false);

  const controllerRef = useRef<PlaybackDriftController | null>(null);

  useEffect(() => {
    const unsubState = client.subscribe(setState);
    return () => {
      unsubState();
    };
  }, [client]);

  useEffect(() => {
    if (!adapter) {
      controllerRef.current?.stop();
      controllerRef.current = null;
      return;
    }

    const controller = new PlaybackDriftController(adapter, {
      onAutoplayBlocked: setAutoplayBlocked,
      onDriftSample: setDriftMs,
      onError: setSyncError
    });
    controller.start();
    controllerRef.current = controller;

    const unsubSnapshot = client.onSnapshot((snapshot, offsetMs) => {
      void controller.applySnapshot(snapshot, offsetMs);
    });

    const current = client.getState();
    if (current.snapshot) {
      void controller.applySnapshot(current.snapshot, current.clockOffsetMs);
    }

    return () => {
      unsubSnapshot();
      controller.stop();
      controllerRef.current = null;
    };
  }, [adapter, client]);

  useEffect(() => {
    controllerRef.current?.setClockOffsetMs(state.clockOffsetMs);
  }, [state.clockOffsetMs]);

  useEffect(() => {
    if (!autoConnectUrl) return;
    client.connect({
      serverUrl: autoConnectUrl,
      clientId,
      nickname
    });
    return () => {
      client.disconnect();
    };
  }, [autoConnectUrl, client, clientId, nickname]);

  const refreshDiscovery = useCallback(async () => {
    if (!hostController?.discoverLanHosts) return;
    setIsDiscovering(true);
    try {
      const hosts = await hostController.discoverLanHosts();
      setDiscoveredHosts(hosts);
    } catch {
      // Discovery failure should stay non-blocking.
    } finally {
      setIsDiscovering(false);
    }
  }, [hostController]);

  const startHosting = useCallback(
    async (roomName: string, initialTracks?: SyncTrack[]) => {
      if (!hostController) {
        setSyncError("当前环境不支持本机发起一起听，请加入已有房主。");
        return;
      }
      setIsBusy(true);
      setSyncError(null);
      try {
        const started = await hostController.startHost({
          roomName: roomName.trim() || `${nickname || "我"}的音乐房间`,
          hostNickname: nickname.trim() || "房主",
          initialTracks
        });
        setHostInfo(started);
        client.connect({
          serverUrl: started.localUrl,
          clientId,
          nickname: nickname.trim() || "房主",
          joinCode: started.joinCode,
          hostSecret: started.hostSecret
        });
      } catch (error) {
        setSyncError(error instanceof Error ? error.message : "启动一起听主机失败。");
      } finally {
        setIsBusy(false);
      }
    },
    [client, clientId, hostController, nickname]
  );

  const stopHosting = useCallback(async () => {
    setIsBusy(true);
    setSyncError(null);
    try {
      client.disconnect();
      controllerRef.current?.stop();
      if (hostController) {
        await hostController.stopHost();
      }
      setHostInfo(null);
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "停止一起听主机失败。");
    } finally {
      setIsBusy(false);
    }
  }, [client, hostController]);

  const joinRoom = useCallback(
    (serverUrl: string, joinCode?: string) => {
      setSyncError(null);
      client.connect({
        serverUrl,
        clientId,
        nickname: nickname.trim() || "听众",
        joinCode
      });
    },
    [client, clientId, nickname]
  );

  const leaveRoom = useCallback(() => {
    if (hostInfo) {
      void stopHosting();
      return;
    }
    setSyncError(null);
    client.disconnect();
    controllerRef.current?.stop();
  }, [client, hostInfo, stopHosting]);

  const unlockAudio = useCallback(async () => {
    await controllerRef.current?.forceResync();
  }, []);

  const commands = useMemo(
    () => ({
      sendPlaybackCommand: client.sendPlaybackCommand.bind(client),
      upsertTracks: client.upsertTracks.bind(client),
      removeTracks: client.removeTracks.bind(client),
      addToQueue: client.addToQueue.bind(client),
      removeFromQueue: client.removeFromQueue.bind(client),
      reorderQueue: client.reorderQueue.bind(client),
      clearQueue: client.clearQueue.bind(client),
      updateRoom: client.updateRoom.bind(client),
      updateMemberPermissions: client.updateMemberPermissions.bind(client),
      kickMember: client.kickMember.bind(client)
    }),
    [client]
  );

  return {
    state,
    hostInfo,
    isHosting: Boolean(hostInfo),
    isBusy,
    autoplayBlocked,
    driftMs,
    syncError: syncError ?? state.lastError,
    discoveredHosts,
    isDiscovering,
    startHosting,
    stopHosting,
    joinRoom,
    leaveRoom,
    refreshDiscovery,
    unlockAudio,
    ...commands
  };
}
