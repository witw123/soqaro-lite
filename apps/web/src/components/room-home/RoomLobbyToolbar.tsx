"use client";

import { memo, type ReactNode } from "react";
import Link from "next/link";
import { Plus, RotateCw, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { RoomFilterValue } from "./room-gallery-layout";

type RoomLobbyToolbarProps = {
  activeFilter: RoomFilterValue;
  counts: Record<RoomFilterValue, number>;
  roomsLoaded: boolean;
  isRefreshing: boolean;
  announcementBell?: ReactNode;
  onFilterChange: (next: RoomFilterValue) => void;
  onCreatePublicRoom: () => void;
  onOpenJoinDialog: () => void;
  onRefresh: () => void;
};

export const RoomLobbyToolbar = memo(function RoomLobbyToolbar({
  isRefreshing,
  announcementBell,
  onCreatePublicRoom,
  onOpenJoinDialog,
  onRefresh
}: RoomLobbyToolbarProps) {
  return (
    <>
      {/* Mobile Header */}
      <div className="flex flex-col gap-3 md:hidden">
        <header className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-foreground">房间大厅</h1>
          <div className="flex items-center gap-1.5">
            <button
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-accent px-2.5 text-xs font-medium text-white transition-colors duration-[250ms] ease-out hover:bg-accent-hover active:scale-95 cursor-pointer"
              onClick={onCreatePublicRoom}
              type="button"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>创建</span>
            </button>
            <button
              className="inline-flex h-8 items-center gap-1 rounded-lg border-hairline border-surface-border bg-surface px-2.5 text-xs font-medium text-foreground-muted transition-colors duration-[250ms] ease-out hover:bg-surface-hover hover:text-foreground active:scale-95 cursor-pointer"
              onClick={onOpenJoinDialog}
              type="button"
            >
              <span>房间码</span>
            </button>
            <button
              aria-label="刷新房间列表"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border-hairline border-surface-border bg-surface text-foreground-muted transition-colors duration-[250ms] ease-out hover:bg-surface-hover hover:text-foreground active:scale-95 cursor-pointer"
              onClick={onRefresh}
              title="刷新房间列表"
              type="button"
            >
              <RotateCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            </button>
            {announcementBell}
            <Link
              aria-label="打开设置"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border-hairline border-surface-border bg-surface text-foreground-muted transition-colors duration-[250ms] ease-out hover:bg-surface-hover hover:text-foreground active:scale-95"
              href="/app/settings"
            >
              <Settings className="h-3.5 w-3.5" />
            </Link>
          </div>
        </header>
      </div>

      {/* Desktop Top Navigation Deck */}
      <div className="hidden items-center justify-between gap-4 md:flex">
        <h1 className="text-lg font-semibold tracking-tight text-foreground">房间大厅</h1>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            data-testid="create-public-room"
            size="sm"
            className="h-8 rounded-lg px-3.5 text-xs font-medium bg-accent hover:bg-accent-hover text-white transition-colors duration-[250ms] ease-out"
            onClick={onCreatePublicRoom}
            type="button"
          >
            创建房间
          </Button>
          <Button
            data-testid="open-join-room-dialog"
            variant="outline"
            size="sm"
            className="h-8 rounded-lg px-3 border-hairline border-surface-border bg-surface hover:bg-surface-hover text-foreground text-xs font-medium transition-colors duration-[250ms] ease-out"
            onClick={onOpenJoinDialog}
            type="button"
          >
            输入房间码加入
          </Button>
          <Button
            aria-label="刷新房间列表"
            variant="ghost"
            size="sm"
            className="h-8 rounded-lg px-2.5 text-foreground-muted hover:text-foreground hover:bg-surface text-xs inline-flex items-center gap-1.5 transition-colors duration-[250ms] ease-out"
            onClick={onRefresh}
            type="button"
          >
            <RotateCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>刷新</span>
          </Button>
          {announcementBell}
        </div>
      </div>
    </>
  );
});
