import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "../../generated/prisma/index";

const reconnectIntervalMs = 5000;

function ensureSqliteDirectoryExists() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url || !url.startsWith("file:")) {
    return;
  }
  const rawPath = url.slice("file:".length).split("?")[0];
  if (!rawPath || rawPath === ":memory:") {
    return;
  }
  const resolved = path.isAbsolute(rawPath)
    ? rawPath
    : path.resolve(process.cwd(), "prisma", rawPath);
  mkdirSync(path.dirname(resolved), { recursive: true });
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);
  private connected = false;
  private connectPromise: Promise<boolean> | null = null;
  private reconnectTimer: ReturnType<typeof setInterval> | null = null;

  async onModuleInit() {
    const connected = await this.ensureAvailable();
    if (!connected) {
      this.logger.warn("Prisma unavailable during startup; retrying in background.");
      this.startReconnectLoop();
    }
  }

  async onModuleDestroy() {
    if (this.reconnectTimer) {
      clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.connected) {
      await this.$disconnect();
      this.connected = false;
    }
  }

  isAvailable() {
    return this.connected;
  }

  async ensureAvailable() {
    if (this.connected) {
      return true;
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.connectPromise = this.tryConnect().finally(() => {
      this.connectPromise = null;
    });

    return this.connectPromise;
  }

  private async tryConnect() {
    try {
      ensureSqliteDirectoryExists();
      await this.$connect();
      await this.$queryRawUnsafe("PRAGMA journal_mode = WAL;").catch(() => undefined);
      await this.$queryRawUnsafe("PRAGMA busy_timeout = 5000;").catch(() => undefined);
      if (!this.connected) {
        this.logger.log("Prisma connected (SQLite)");
      }
      this.connected = true;
      this.stopReconnectLoop();
      return true;
    } catch (error) {
      this.connected = false;
      this.logger.warn(`Prisma connect attempt failed. ${String(error)}`);
      this.startReconnectLoop();
      return false;
    }
  }

  private startReconnectLoop() {
    if (this.reconnectTimer) {
      return;
    }

    this.reconnectTimer = setInterval(() => {
      void this.ensureAvailable();
    }, reconnectIntervalMs);
  }

  private stopReconnectLoop() {
    if (!this.reconnectTimer) {
      return;
    }

    clearInterval(this.reconnectTimer);
    this.reconnectTimer = null;
  }
}
