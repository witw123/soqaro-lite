import { ClockOffsetTracker } from "./clock";
import {
  SYNC_ROOM_PROTOCOL_VERSION,
  normalizeRoomHttpUrl,
  toRoomWebSocketUrl,
  type SyncClientMessage,
  type SyncMemberPermissions,
  type SyncPlaybackAction,
  type SyncPlaybackMode,
  type SyncRoomSnapshot,
  type SyncServerMessage,
  type SyncTrack
} from "./protocol";

export type SyncConnectionState = "disconnected" | "connecting" | "connected" | "reconnecting";

export interface SyncRoomClientState {
  connectionState: SyncConnectionState;
  serverHttpUrl: string | null;
  memberId: string | null;
  snapshot: SyncRoomSnapshot | null;
  clockOffsetMs: number;
  rttMs: number | null;
  lastError: string | null;
}

export interface SyncRoomConnectOptions {
  serverUrl: string;
  clientId: string;
  nickname: string;
  joinCode?: string;
  hostSecret?: string;
}

type StateListener = (state: SyncRoomClientState) => void;
type SnapshotListener = (snapshot: SyncRoomSnapshot, clockOffsetMs: number) => void;

const PING_INTERVAL_MS = 10_000;
const INITIAL_PING_BURST_DELAYS_MS = [0, 350, 800];
const BASE_RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 10_000;

export class SyncRoomClient {
  private ws: WebSocket | null = null;
  private connectOptions: SyncRoomConnectOptions | null = null;
  private manualDisconnect = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private burstTimers: Array<ReturnType<typeof setTimeout>> = [];
  private readonly clockTracker = new ClockOffsetTracker();
  private readonly stateListeners = new Set<StateListener>();
  private readonly snapshotListeners = new Set<SnapshotListener>();

  private state: SyncRoomClientState = {
    connectionState: "disconnected",
    serverHttpUrl: null,
    memberId: null,
    snapshot: null,
    clockOffsetMs: 0,
    rttMs: null,
    lastError: null
  };

  getState(): SyncRoomClientState {
    return this.state;
  }

  subscribe(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  onSnapshot(listener: SnapshotListener): () => void {
    this.snapshotListeners.add(listener);
    return () => {
      this.snapshotListeners.delete(listener);
    };
  }

  connect(options: SyncRoomConnectOptions): void {
    const serverHttpUrl = normalizeRoomHttpUrl(options.serverUrl);
    if (!serverHttpUrl) {
      this.patchState({ lastError: "请输入有效的房间地址。" });
      return;
    }

    this.disconnect();
    this.manualDisconnect = false;
    this.reconnectAttempts = 0;
    this.connectOptions = { ...options, serverUrl: serverHttpUrl };
    this.clockTracker.reset();
    this.patchState({
      connectionState: "connecting",
      serverHttpUrl,
      memberId: null,
      snapshot: null,
      clockOffsetMs: 0,
      rttMs: null,
      lastError: null
    });
    this.openSocket();
  }

  disconnect(): void {
    this.manualDisconnect = true;
    this.clearTimers();
    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try {
        socket.close(1000, "client disconnect");
      } catch {
        // Ignore close error on already-closed socket.
      }
    }
    this.connectOptions = null;
    this.clockTracker.reset();
    this.patchState({
      connectionState: "disconnected",
      serverHttpUrl: null,
      memberId: null,
      snapshot: null,
      clockOffsetMs: 0,
      rttMs: null
    });
  }

  sendPlaybackCommand(input: {
    action: SyncPlaybackAction;
    trackId?: string;
    queueItemId?: string;
    positionMs?: number;
    mode?: SyncPlaybackMode;
  }): boolean {
    return this.send({
      type: "playback.command",
      ...input,
      expectedRevision: this.state.snapshot?.playback.revision
    });
  }

  upsertTracks(tracks: SyncTrack[]): boolean {
    if (tracks.length === 0) return false;
    return this.send({ type: "library.upsert", tracks });
  }

  removeTracks(trackIds: string[]): boolean {
    if (trackIds.length === 0) return false;
    return this.send({ type: "library.remove", trackIds });
  }

  addToQueue(trackIds: string[]): boolean {
    if (trackIds.length === 0) return false;
    return this.send({ type: "queue.add", trackIds });
  }

  removeFromQueue(queueItemIds: string[]): boolean {
    if (queueItemIds.length === 0) return false;
    return this.send({ type: "queue.remove", queueItemIds });
  }

  reorderQueue(queueItemIds: string[]): boolean {
    return this.send({ type: "queue.reorder", queueItemIds });
  }

  clearQueue(): boolean {
    return this.send({ type: "queue.clear" });
  }

  updateRoom(input: {
    roomName?: string;
    newMemberPermissions?: SyncMemberPermissions;
  }): boolean {
    return this.send({ type: "room.update", ...input });
  }

  updateMemberPermissions(memberId: string, permissions: SyncMemberPermissions): boolean {
    return this.send({ type: "member.permissions", memberId, permissions });
  }

  kickMember(memberId: string): boolean {
    return this.send({ type: "member.kick", memberId });
  }

  private openSocket(): void {
    const opts = this.connectOptions;
    if (!opts) return;

    const wsUrl = toRoomWebSocketUrl(opts.serverUrl);
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
    } catch (error) {
      this.patchState({
        connectionState: "disconnected",
        lastError: error instanceof Error ? error.message : "无法建立同步连接。"
      });
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket || !this.connectOptions) return;
      this.reconnectAttempts = 0;
      this.send({
        type: "hello",
        protocolVersion: SYNC_ROOM_PROTOCOL_VERSION,
        clientId: this.connectOptions.clientId,
        nickname: this.connectOptions.nickname.trim() || "听众",
        joinCode: this.connectOptions.joinCode?.trim() || undefined,
        hostSecret: this.connectOptions.hostSecret
      });
      this.startClockSync();
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket || typeof event.data !== "string") return;
      let parsed: SyncServerMessage;
      try {
        parsed = JSON.parse(event.data) as SyncServerMessage;
      } catch {
        return;
      }
      this.handleServerMessage(parsed);
    };

    socket.onerror = () => {
      // Actual reconnect handling occurs in onclose.
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.clearTimers();
      if (this.manualDisconnect) {
        return;
      }
      this.scheduleReconnect();
    };
  }

  private handleServerMessage(message: SyncServerMessage): void {
    switch (message.type) {
      case "welcome": {
        this.patchState({
          connectionState: "connected",
          memberId: message.memberId,
          snapshot: message.snapshot,
          lastError: null
        });
        this.emitSnapshot(message.snapshot);
        break;
      }
      case "snapshot": {
        this.patchState({
          connectionState: "connected",
          snapshot: message.snapshot
        });
        this.emitSnapshot(message.snapshot);
        break;
      }
      case "clock.pong": {
        const now = Date.now();
        const { offsetMs, rttMs } = this.clockTracker.recordSample(
          message.clientSentMs,
          message.serverReceivedMs,
          message.serverSentMs,
          now
        );
        this.patchState({ clockOffsetMs: offsetMs, rttMs });
        break;
      }
      case "error": {
        this.patchState({ lastError: message.message });
        break;
      }
      case "kicked": {
        this.manualDisconnect = true;
        this.patchState({
          connectionState: "disconnected",
          snapshot: null,
          memberId: null,
          lastError: message.reason || "你已被房主移出一起听。"
        });
        this.disconnect();
        break;
      }
    }
  }

  private startClockSync(): void {
    this.clearTimers();
    const sendPing = () => {
      this.send({ type: "clock.ping", clientSentMs: Date.now() });
    };
    for (const delay of INITIAL_PING_BURST_DELAYS_MS) {
      this.burstTimers.push(setTimeout(sendPing, delay));
    }
    this.pingTimer = setInterval(sendPing, PING_INTERVAL_MS);
  }

  private scheduleReconnect(): void {
    if (!this.connectOptions || this.manualDisconnect) return;
    this.reconnectAttempts += 1;
    const delay = Math.min(
      MAX_RECONNECT_DELAY_MS,
      BASE_RECONNECT_DELAY_MS * Math.pow(1.6, this.reconnectAttempts - 1)
    );
    this.patchState({
      connectionState: "reconnecting",
      lastError: "与房主断开连接，正在自动重连…"
    });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manualDisconnect) {
        this.openSocket();
      }
    }, delay);
  }

  private send(message: SyncClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const timer of this.burstTimers) {
      clearTimeout(timer);
    }
    this.burstTimers = [];
  }

  private patchState(patch: Partial<SyncRoomClientState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.stateListeners) {
      listener(this.state);
    }
  }

  private emitSnapshot(snapshot: SyncRoomSnapshot): void {
    const offset = this.clockTracker.getOffsetMs();
    for (const listener of this.snapshotListeners) {
      listener(snapshot, offset);
    }
  }
}
