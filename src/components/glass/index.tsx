/**
 * AquaIntel 3.0 Liquid Glass component library.
 * Every data display component can carry a source and timestamp so that no
 * value is shown without provenance (see SourceTag / StatTile).
 */
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ChevronRight, Inbox, Loader2, RefreshCw } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

import { cn } from "@/lib/utils";

export function GlassCard({
  children,
  className,
  interactive = false,
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  interactive?: boolean;
  as?: "div" | "section" | "article" | "aside";
}) {
  return (
    <Tag className={cn("glass-panel glass-sheen rounded-3xl p-5", interactive && "glass-interactive", className)}>
      <div className="relative">{children}</div>
    </Tag>
  );
}

export function SectionTitle({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-base font-semibold tracking-tight sm:text-lg">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export type DataKind = "observation" | "model" | "measured" | "historical" | "computed" | "demo";

const KIND_LABEL: Record<DataKind, string> = {
  observation: "Live observation",
  model: "Model forecast",
  measured: "Measured performance",
  historical: "Historical dataset",
  computed: "Computed from stored records",
  demo: "Demonstration data",
};
const KIND_CLASS: Record<DataKind, string> = {
  observation: "border-[color:var(--status-live)]/50 text-[color:var(--status-live)]",
  model: "border-[color:var(--status-model)]/50 text-[color:var(--status-model)]",
  measured: "border-ocean-cyan/50 text-ocean-cyan",
  historical: "border-border text-muted-foreground",
  computed: "border-border text-muted-foreground",
  demo: "border-[color:var(--status-error)]/50 text-[color:var(--status-error)]",
};

/** Small provenance badge: what kind of data this is, where from, and when. */
export function SourceTag({ kind, source, time, className }: { kind: DataKind; source?: string | undefined; time?: string | Date | null | undefined; className?: string | undefined }) {
  const t = time ? (typeof time === "string" ? new Date(time) : time) : null;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5 text-[11px]", className)}>
      <span className={cn("rounded-full border px-2 py-0.5 font-medium", KIND_CLASS[kind])}>{KIND_LABEL[kind]}</span>
      {source && <span className="text-muted-foreground">{source}</span>}
      {t && !Number.isNaN(t.getTime()) && (
        <time className="text-muted-foreground" dateTime={t.toISOString()}>
          · {t.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
        </time>
      )}
    </span>
  );
}

export function StatTile({
  label,
  value,
  unit,
  icon: Icon,
  hint,
  loading,
  kind,
  source,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  icon?: ComponentType<{ className?: string }>;
  hint?: ReactNode;
  loading?: boolean;
  kind?: DataKind;
  source?: string;
}) {
  return (
    <div className="glass-panel glass-sheen rounded-2xl p-4">
      <div className="relative">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{label}</p>
          {Icon && <Icon className="size-4 text-ocean-cyan" />}
        </div>
        <p className="mt-2 font-display text-2xl font-bold tabular-nums">
          {loading ? (
            <span className="inline-block h-7 w-16 animate-pulse rounded-md bg-secondary/70" aria-label="Loading" />
          ) : (
            <>
              {value}
              {unit && <span className="ml-1 text-sm font-medium text-muted-foreground">{unit}</span>}
            </>
          )}
        </p>
        {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
        {kind && <SourceTag className="mt-2" kind={kind} source={source} />}
      </div>
    </div>
  );
}

export function EmptyState({ title, children, icon: Icon = Inbox }: { title: string; children?: ReactNode; icon?: ComponentType<{ className?: string }> }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border/80 px-6 py-10 text-center">
      <Icon className="size-6 text-muted-foreground" />
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="max-w-md text-xs text-muted-foreground">{children}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-[color:var(--status-error)]/40 bg-[color:var(--status-error)]/10 px-4 py-3 text-sm">
      <AlertTriangle className="size-4 shrink-0 text-[color:var(--status-error)]" />
      <span className="flex-1">{message}</span>
      {onRetry && (
        <button onClick={onRetry} className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 text-xs hover:bg-secondary">
          <RefreshCw className="size-3" /> Retry
        </button>
      )}
    </div>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <Loader2 className="size-4 animate-spin" /> {label}
    </p>
  );
}

export function PageHeader({
  title,
  subtitle,
  icon: Icon,
  crumbs,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  crumbs?: Array<{ label: string; to?: string }>;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-6">
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
          {crumbs.map((c, i) => (
            <span key={c.label} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="size-3" />}
              {c.to ? (
                <Link to={c.to as never} className="hover:text-foreground">
                  {c.label}
                </Link>
              ) : (
                <span className="text-foreground">{c.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {Icon && (
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[image:var(--gradient-ocean)] text-primary-foreground shadow-[var(--shadow-glow)]">
              <Icon className="size-5" />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-bold sm:text-3xl">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
