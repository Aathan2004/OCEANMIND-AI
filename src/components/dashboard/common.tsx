import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Section opening used across the dashboard: serif title, one line of context, one action. */
export function SectionHead({
  title,
  lede,
  to,
  action,
  className,
}: {
  title: string;
  lede?: ReactNode;
  to?: string;
  action?: string;
  className?: string;
}) {
  return (
    <div className={cn("mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3", className)}>
      <div className="max-w-2xl">
        <h2 className="font-display text-3xl leading-tight sm:text-4xl">{title}</h2>
        {lede && <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">{lede}</p>}
      </div>
      {to && action && (
        <Link
          to={to as never}
          className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2 text-sm transition-colors hover:border-ocean-cyan/60 hover:text-ocean-cyan"
        >
          {action} <ArrowRight className="size-3.5" />
        </Link>
      )}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span className={cn("block animate-pulse rounded-md bg-secondary/70", className)} aria-hidden="true" />;
}

/** "Model forecast" vs "Measured" badge — the distinction the dashboard must never blur. */
export function KindBadge({ kind }: { kind: "model" | "measured" | "computed" | "index" }) {
  const map = {
    model: ["Model analysis", "border-[color:var(--status-model)]/50 text-[color:var(--status-model)]"],
    measured: ["Measured", "border-[color:var(--status-live)]/50 text-[color:var(--status-live)]"],
    computed: ["Computed", "border-border text-muted-foreground"],
    index: ["Indexed record", "border-border text-muted-foreground"],
  } as const;
  const [label, cls] = map[kind];
  return <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", cls)}>{label}</span>;
}

export function fmtTime(iso: string | null | undefined) {
  if (!iso) return "time unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "time unknown";
  return d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
}

export function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!Number.isFinite(s)) return "";
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

/** Shared Recharts styling that follows the active theme. */
export const chartTheme = {
  grid: "color-mix(in oklab, var(--foreground) 10%, transparent)",
  axis: "var(--muted-foreground)",
  tooltip: {
    contentStyle: {
      background: "var(--popover)",
      border: "1px solid var(--border)",
      borderRadius: 12,
      color: "var(--popover-foreground)",
      fontSize: 12,
    },
    labelStyle: { color: "var(--muted-foreground)" },
  },
};
