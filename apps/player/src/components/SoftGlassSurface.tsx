import {
  forwardRef,
  useEffect,
  useRef,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode
} from "react";
import { Glass } from "glisse";
import { isLightTheme, useResolvedTheme } from "@/lib/theme-profiles";
import { useSettingsStore } from "@/stores/settings-store";

export function useSoftGlassState() {
  const uiTheme = useSettingsStore((s) => s.uiTheme);
  const theme = useSettingsStore((s) => s.theme);
  const resolved = useResolvedTheme(theme);
  const enabled = uiTheme === "soft-glass";
  const mode: "dark" | "light" = isLightTheme(resolved) ? "light" : "dark";
  return { enabled, mode, resolvedTheme: resolved };
}

export function SoftGlassBackdrop() {
  const { enabled, mode, resolvedTheme } = useSoftGlassState();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const width = Math.max(640, Math.min(1440, window.innerWidth));
      const height = Math.max(480, Math.min(960, window.innerHeight));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      const rootStyle = getComputedStyle(document.documentElement);
      const accent = rootStyle.getPropertyValue("--accent").trim() || "#0090ff";
      const accentMuted = rootStyle.getPropertyValue("--accent-muted").trim() || accent;
      const bg =
        rootStyle.getPropertyValue("--background").trim() ||
        (mode === "dark" ? "#111113" : "#fcfcfd");
      const slate3 =
        rootStyle.getPropertyValue("--slate-3").trim() ||
        (mode === "dark" ? "#212225" : "#f0f0f3");

      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = mode === "dark" ? bg : slate3;
      ctx.fillRect(0, 0, width, height);

      const pools =
        mode === "dark"
          ? [
              { x: width * 0.14, y: height * 0.16, r: width * 0.48, color: accent, alpha: 0.34 },
              { x: width * 0.84, y: height * 0.24, r: width * 0.42, color: accentMuted, alpha: 0.2 },
              { x: width * 0.52, y: height * 0.86, r: width * 0.5, color: accent, alpha: 0.24 }
            ]
          : [
              { x: width * 0.14, y: height * 0.14, r: width * 0.46, color: accent, alpha: 0.18 },
              { x: width * 0.84, y: height * 0.2, r: width * 0.42, color: accentMuted, alpha: 0.12 },
              { x: width * 0.5, y: height * 0.88, r: width * 0.48, color: accent, alpha: 0.14 }
            ];

      for (const pool of pools) {
        const grad = ctx.createRadialGradient(pool.x, pool.y, 0, pool.x, pool.y, pool.r);
        grad.addColorStop(0, pool.color);
        grad.addColorStop(1, "transparent");
        ctx.globalAlpha = pool.alpha;
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.globalAlpha = 1;
    };

    draw();
    const rafId = window.requestAnimationFrame(draw);
    window.addEventListener("resize", draw);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", draw);
    };
  }, [enabled, mode, resolvedTheme]);

  if (!enabled) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-glisse-backdrop=""
      className="pointer-events-none fixed inset-0 -z-10 h-full w-full"
    />
  );
}

export interface SoftGlassSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  variant?: "regular" | "clear";
  interactive?: boolean;
  glassRadius?: number | string;
  fallbackClassName?: string;
  glassClassName?: string;
  children?: ReactNode;
}

export const SoftGlassSurface = forwardRef<HTMLDivElement, SoftGlassSurfaceProps>(
  function SoftGlassSurface(
    {
      variant = "regular",
      interactive = false,
      glassRadius = 16,
      className = "",
      fallbackClassName = "",
      glassClassName = "",
      style,
      children,
      ...rest
    },
    ref
  ) {
    const { enabled, mode } = useSoftGlassState();
    if (!enabled) {
      return (
        <div
          ref={ref}
          className={`${className} ${fallbackClassName}`.trim()}
          style={style}
          {...rest}
        >
          {children}
        </div>
      );
    }
    const mergedStyle: CSSProperties = { borderRadius: glassRadius, ...style };
    return (
      <Glass
        ref={ref}
        variant={variant}
        interactive={interactive}
        data-theme={mode}
        data-glisse-surface="true"
        className={`${className} ${glassClassName}`.trim()}
        style={mergedStyle}
        {...rest}
      >
        {children}
      </Glass>
    );
  }
);
