"use client";

import type { RoomMember, TrackMeta } from "@soqaro/shared";

export type TrackDistributionBadgeProps = {
  roomId?: string | null;
  track: TrackMeta | null | undefined;
  members?: Array<Pick<RoomMember, "id" | "presenceState">> | null;
  currentSessionId?: string | null;
  className?: string;
  onPlay?: () => void;
};

/**
 * Soqaro Lite streams online tracks directly from upstream CDNs without P2P
 * asset distribution, so legacy P2P distribution status badges are omitted.
 */
export function TrackDistributionBadge(_props: TrackDistributionBadgeProps) {
  return null;
}
