"use client";

import type { ReactNode } from "react";

/**
 * Soqaro Lite streams directly from upstream providers without requiring
 * a local audio directory handle.
 */
export function StorageRootGate({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
