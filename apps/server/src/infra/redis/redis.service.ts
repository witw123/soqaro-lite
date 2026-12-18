import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";

type TimedValue<T> = {
  value: T;
  expiresAt: number | null;
};

const cleanupIntervalMs = 60_000;

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly kv = new Map<string, TimedValue<string>>();
  private readonly sets = new Map<string, TimedValue<Set<string>>>();
  private readonly sortedSets = new Map<string, Map<string, number>>();
  private readonly messageHandlers = new Map<string, Set<(payload: unknown) => void>>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  readonly client = {
    get: async (key: string): Promise<string | null> => this.readKv(key),
    incr: async (key: string): Promise<number> => {
      const existing = this.kv.get(key);
      const now = Date.now();
      const isValid = existing && (existing.expiresAt === null || existing.expiresAt > now);
      const nextCount = isValid ? (Number.parseInt(existing.value, 10) || 0) + 1 : 1;
      const expiresAt = isValid ? existing.expiresAt : null;
      this.kv.set(key, { value: String(nextCount), expiresAt });
      return nextCount;
    },
    expire: async (key: string, ttlSeconds: number): Promise<number> => {
      const expiresAt = Date.now() + Math.max(1, Math.floor(ttlSeconds)) * 1000;
      const kvEntry = this.kv.get(key);
      if (kvEntry) {
        kvEntry.expiresAt = expiresAt;
        return 1;
      }
      const setEntry = this.sets.get(key);
      if (setEntry) {
        setEntry.expiresAt = expiresAt;
        return 1;
      }
      return 0;
    },
    sadd: async (key: string, ...values: string[]): Promise<number> => {
      const set = this.getOrCreateSet(key);
      let added = 0;
      for (const value of values) {
        if (!set.has(value)) {
          set.add(value);
          added += 1;
        }
      }
      return added;
    },
    smembers: async (key: string): Promise<string[]> => this.getSetMembers(key),
    del: async (...keys: string[]) => {
      let removed = 0;
      for (const key of keys) {
        const hadKey =
          this.kv.delete(key) ||
          this.sets.delete(key) ||
          this.sortedSets.delete(key);
        if (hadKey) {
          removed += 1;
        }
      }
      return removed;
    },
    scan: async (
      _cursor: string,
      _matchLiteral?: string,
      pattern?: string,
      _countLiteral?: string,
      _count?: number
    ): Promise<[string, string[]]> => {
      const regex = pattern ? globToRegExp(pattern) : null;
      const allKeys = new Set<string>([
        ...this.kv.keys(),
        ...this.sets.keys(),
        ...this.sortedSets.keys()
      ]);
      const matched = regex
        ? Array.from(allKeys).filter((key) => regex.test(key))
        : Array.from(allKeys);
      return ["0", matched];
    }
  };

  async onModuleInit() {
    this.cleanupTimer = setInterval(() => this.pruneExpired(), cleanupIntervalMs);
    this.cleanupTimer.unref?.();
    this.logger.log("In-memory realtime store ready (mode=memory)");
  }

  async onModuleDestroy() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.messageHandlers.clear();
  }

  isAvailable() {
    return true;
  }

  isPubSubAvailable() {
    return true;
  }

  getMode() {
    return "memory" as const;
  }

  async ping(): Promise<number | null> {
    return 0;
  }

  async publish(channel: string, payload: unknown) {
    const handlers = this.messageHandlers.get(channel);
    if (!handlers?.size) {
      return;
    }

    const serialized = JSON.stringify(payload);
    queueMicrotask(() => {
      const currentHandlers = this.messageHandlers.get(channel);
      if (!currentHandlers?.size) {
        return;
      }
      const cloned = JSON.parse(serialized) as unknown;
      currentHandlers.forEach((handler) => handler(cloned));
    });
  }

  async setJson(key: string, payload: unknown, ttlSeconds?: number) {
    const value = JSON.stringify(payload);
    this.writeKv(key, value, ttlSeconds ? ttlSeconds * 1000 : null);
  }

  async setJsonIfRevisionMatches(
    key: string,
    payload: unknown,
    expectedRevision: number,
    ttlSeconds?: number
  ) {
    const current = this.readKv(key);
    if (current !== null) {
      try {
        const decoded = JSON.parse(current) as { room?: { roomRevision?: unknown } };
        const currentRevision = Number(decoded?.room?.roomRevision);
        if (!Number.isFinite(currentRevision) || currentRevision !== expectedRevision) {
          return false;
        }
      } catch {
        return false;
      }
    } else if (expectedRevision !== -1) {
      return false;
    }

    this.writeKv(key, JSON.stringify(payload), ttlSeconds ? ttlSeconds * 1000 : null);
    return true;
  }

  async claimJsonLease(key: string, payload: unknown, ttlMs: number) {
    const previous = this.readKv(key);
    this.writeKv(key, JSON.stringify(payload), Math.max(1, Math.floor(ttlMs)));
    if (!previous) {
      return null;
    }

    try {
      return JSON.parse(previous) as unknown;
    } catch {
      return previous;
    }
  }

  async deleteJsonIfValue(key: string, expectedPayload: unknown) {
    const expected = JSON.stringify(expectedPayload);
    if (this.readKv(key) !== expected) {
      return false;
    }
    this.kv.delete(key);
    return true;
  }

  async renewJsonLeaseIfValue(key: string, expectedPayload: unknown, ttlMs: number) {
    const expected = JSON.stringify(expectedPayload);
    if (this.readKv(key) !== expected) {
      return false;
    }
    this.writeKv(key, expected, Math.max(1, Math.floor(ttlMs)));
    return true;
  }

  async restoreJsonLeaseIfValue(
    key: string,
    expectedPayload: unknown,
    restorePayload: unknown,
    ttlMs: number
  ) {
    const expected = JSON.stringify(expectedPayload);
    if (this.readKv(key) !== expected) {
      return false;
    }
    this.writeKv(key, JSON.stringify(restorePayload), Math.max(1, Math.floor(ttlMs)));
    return true;
  }

  async setString(key: string, value: string, ttlSeconds?: number) {
    this.writeKv(key, value, ttlSeconds ? ttlSeconds * 1000 : null);
  }

  async setStringIfAbsent(key: string, value: string, ttlMs: number) {
    if (this.readKv(key) !== null) {
      return false;
    }
    this.writeKv(key, value, Math.max(1, Math.floor(ttlMs)));
    return true;
  }

  async acquireLock(key: string, ttlMs: number) {
    if (this.readKv(key) !== null) {
      return null;
    }
    const token = randomUUID();
    this.writeKv(key, token, Math.max(1, Math.floor(ttlMs)));
    return token;
  }

  async releaseLock(key: string, token: string) {
    if (this.readKv(key) !== token) {
      return false;
    }
    this.kv.delete(key);
    return true;
  }

  async deleteStringIfValue(key: string, expectedValue: string) {
    if (this.readKv(key) !== expectedValue) {
      return false;
    }
    this.kv.delete(key);
    return true;
  }

  async getString(key: string) {
    return this.readKv(key);
  }

  async getStrings(keys: string[]) {
    return keys.map((key) => this.readKv(key));
  }

  async getJson<T>(key: string): Promise<T | null> {
    const value = this.readKv(key);
    if (!value) {
      return null;
    }
    return JSON.parse(value) as T;
  }

  async delete(key: string) {
    this.kv.delete(key);
    this.sets.delete(key);
    this.sortedSets.delete(key);
  }

  async addToSet(key: string, value: string) {
    const set = this.getOrCreateSet(key);
    set.add(value);
  }

  async addManyToSet(key: string, values: string[], ttlSeconds?: number) {
    if (values.length === 0) {
      return;
    }
    const entry = this.readSetEntry(key) ?? { value: new Set<string>(), expiresAt: null };
    for (const value of values) {
      entry.value.add(value);
    }
    if (ttlSeconds && ttlSeconds > 0) {
      entry.expiresAt = Date.now() + ttlSeconds * 1000;
    }
    this.sets.set(key, entry);
  }

  async removeFromSet(key: string, value: string) {
    const entry = this.readSetEntry(key);
    if (!entry) {
      return;
    }
    entry.value.delete(value);
    if (entry.value.size === 0) {
      this.sets.delete(key);
    }
  }

  async getSetMembers(key: string) {
    const entry = this.readSetEntry(key);
    return entry ? Array.from(entry.value) : [];
  }

  async addSortedSetScore(key: string, score: number, member: string) {
    let zset = this.sortedSets.get(key);
    if (!zset) {
      zset = new Map<string, number>();
      this.sortedSets.set(key, zset);
    }
    zset.set(member, score);
  }

  async getSortedSetMembersByScore(key: string, min: number | string, max: number | string) {
    const zset = this.sortedSets.get(key);
    if (!zset) {
      return [];
    }
    const minBound = parseScoreBound(min, -Infinity);
    const maxBound = parseScoreBound(max, Infinity);
    return Array.from(zset.entries())
      .filter(([, score]) => score >= minBound && score <= maxBound)
      .sort((a, b) => a[1] - b[1])
      .map(([member]) => member);
  }

  async removeSortedSetMembers(key: string, members: string[]) {
    const zset = this.sortedSets.get(key);
    if (!zset || members.length === 0) {
      return;
    }
    for (const member of members) {
      zset.delete(member);
    }
    if (zset.size === 0) {
      this.sortedSets.delete(key);
    }
  }

  async incrementWithTtlMs(key: string, ttlMs: number) {
    const now = Date.now();
    const existing = this.kv.get(key);
    const isValid = existing && (existing.expiresAt === null || existing.expiresAt > now);
    const nextCount = isValid ? (Number.parseInt(existing.value, 10) || 0) + 1 : 1;
    const expiresAt =
      isValid && existing.expiresAt !== null
        ? existing.expiresAt
        : now + Math.max(1, Math.floor(ttlMs));
    this.kv.set(key, { value: String(nextCount), expiresAt });
    return nextCount;
  }

  async subscribe(channel: string, handler: (payload: unknown) => void) {
    const handlers = this.messageHandlers.get(channel) ?? new Set<(payload: unknown) => void>();
    handlers.add(handler);
    this.messageHandlers.set(channel, handlers);

    return async () => {
      const nextHandlers = this.messageHandlers.get(channel);
      if (!nextHandlers) {
        return;
      }
      nextHandlers.delete(handler);
      if (nextHandlers.size === 0) {
        this.messageHandlers.delete(channel);
      }
    };
  }

  private readKv(key: string): string | null {
    const entry = this.kv.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.kv.delete(key);
      return null;
    }
    return entry.value;
  }

  private writeKv(key: string, value: string, ttlMs: number | null) {
    const expiresAt = ttlMs !== null && ttlMs > 0 ? Date.now() + ttlMs : null;
    this.kv.set(key, { value, expiresAt });
  }

  private readSetEntry(key: string): TimedValue<Set<string>> | null {
    const entry = this.sets.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.sets.delete(key);
      return null;
    }
    return entry;
  }

  private getOrCreateSet(key: string): Set<string> {
    const existing = this.readSetEntry(key);
    if (existing) {
      return existing.value;
    }
    const created: TimedValue<Set<string>> = { value: new Set<string>(), expiresAt: null };
    this.sets.set(key, created);
    return created.value;
  }

  private pruneExpired() {
    const now = Date.now();
    for (const [key, entry] of this.kv.entries()) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.kv.delete(key);
      }
    }
    for (const [key, entry] of this.sets.entries()) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.sets.delete(key);
      }
    }
  }
}

function parseScoreBound(bound: number | string, fallback: number): number {
  if (typeof bound === "number") {
    return bound;
  }
  const normalized = bound.trim().toLowerCase();
  if (normalized === "-inf") return -Infinity;
  if (normalized === "+inf" || normalized === "inf") return Infinity;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`);
}
