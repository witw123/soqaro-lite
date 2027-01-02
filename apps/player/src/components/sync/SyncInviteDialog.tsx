import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy } from "lucide-react";
import { NativeDialog } from "./NativeDialog";

export function SyncInviteDialog({
  open,
  onClose,
  roomName,
  joinCode,
  shareUrls
}: {
  open: boolean;
  onClose: () => void;
  roomName: string;
  joinCode: string;
  shareUrls: string[];
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const primaryUrl = shareUrls[0] ?? "";

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      // Clipboard may be unavailable on non-HTTPS LAN origins.
    }
  };

  return (
    <NativeDialog open={open} title="邀请加入" onClose={onClose}>
      <div className="flex flex-col items-center gap-4">
        {primaryUrl ? (
          <div
            className="rounded-xl p-3"
            style={{
              backgroundColor: "#ffffff",
              border: "0.5px solid var(--surface-border)"
            }}
          >
            <QRCodeSVG value={primaryUrl} size={160} level="M" />
          </div>
        ) : null}

        <div className="flex w-full flex-col gap-3">
          <div className="flex items-center justify-between gap-2 rounded-lg border border-surface-border bg-background px-3 py-2">
            <div className="min-w-0">
              <div className="text-xs text-foreground-muted">{roomName}</div>
              <div className="mt-0.5 font-mono text-sm font-semibold tracking-wider text-foreground">
                {joinCode}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void copyValue("code", joinCode)}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-surface-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
            >
              {copiedKey === "code" ? <Check size={12} /> : <Copy size={12} />}
              <span>{copiedKey === "code" ? "已复制" : "复制房间码"}</span>
            </button>
          </div>

          {primaryUrl ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-foreground-muted">局域网地址</span>
              <div className="flex items-center gap-1.5">
                <code className="flex-1 truncate rounded-lg border border-surface-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground">
                  {primaryUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void copyValue("primary", primaryUrl)}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-surface-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors duration-250 ease-out hover:bg-surface-hover cursor-pointer"
                >
                  {copiedKey === "primary" ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedKey === "primary" ? "已复制" : "复制"}</span>
                </button>
              </div>
            </div>
          ) : null}

          {shareUrls.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-foreground-muted">其他网卡地址</span>
              <div className="flex flex-wrap gap-1.5">
                {shareUrls.slice(1).map((altUrl) => (
                  <button
                    key={altUrl}
                    type="button"
                    onClick={() => void copyValue(altUrl, altUrl)}
                    className="rounded-md border border-surface-border bg-background px-2 py-1 font-mono text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
                  >
                    {copiedKey === altUrl ? "已复制" : altUrl}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </NativeDialog>
  );
}
