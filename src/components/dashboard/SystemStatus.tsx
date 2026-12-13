import { RefreshCw } from "lucide-react";

import { fmtTime, SectionHead, Skeleton } from "@/components/dashboard/common";
import type { ServiceCheck, ServiceState } from "@/lib/service-status-server";

export const STATE_LABEL: Record<ServiceState, string> = {
  operational: "Operational",
  degraded: "Degraded",
  unavailable: "Unavailable",
  not_checked: "Not checked",
};

export const STATE_DOT: Record<ServiceState, string> = {
  operational: "bg-[color:var(--status-live)]",
  degraded: "bg-[color:var(--status-model)]",
  unavailable: "bg-[color:var(--status-error)]",
  not_checked: "bg-muted-foreground/50",
};

export type StatusData = { checkedAt: string; checks: ServiceCheck[] } | null | "error";

export function SystemStatus({
  data,
  openAlex,
  onRefresh,
}: {
  data: StatusData;
  openAlex: ServiceState;
  onRefresh: () => void;
}) {
  const rows: Array<{ name: string; state: ServiceState; detail: string; ms: number | null }> = [
    { name: "Web application", state: "operational", detail: "This page loaded and is running.", ms: null },
    ...(data && data !== "error"
      ? data.checks.map((c) => ({ name: c.name, state: c.state, detail: c.detail, ms: c.latencyMs }))
      : []),
    {
      name: "OpenAlex",
      state: openAlex,
      detail:
        openAlex === "operational"
          ? "Answered directly from your browser."
          : openAlex === "degraded"
            ? "Browser request failed; the server fallback answered."
            : openAlex === "unavailable"
              ? "Neither the browser nor the server request was answered."
              : "Checked when the research section loads.",
      ms: null,
    },
  ];

  return (
    <section>
      <SectionHead title="System status" lede="Each service is actually contacted; nothing is marked operational just because this page loaded." />
      <div className="glass-panel rounded-[1.5rem] p-5 sm:p-6">
        <ul className="grid gap-x-8 sm:grid-cols-2">
          {rows.map((r) => (
            <li key={r.name} className="flex items-start gap-3 border-b border-border/50 py-3">
              <span className={`mt-1.5 size-2 shrink-0 rounded-full ${STATE_DOT[r.state]}`} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-sm">{r.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {STATE_LABEL[r.state]}
                    {r.ms != null ? ` · ${r.ms < 1000 ? `${r.ms} ms` : `${(r.ms / 1000).toFixed(1)} s`}` : ""}
                  </span>
                </span>
                <span className="block text-xs text-muted-foreground">{r.detail}</span>
              </span>
            </li>
          ))}
          {data === null &&
            Array.from({ length: 5 }, (_, i) => (
              <li key={i} className="border-b border-border/50 py-3">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="mt-2 h-3 w-full" />
              </li>
            ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {data === "error"
              ? "The status check itself failed to run."
              : data
                ? `Checked ${fmtTime(data.checkedAt)}. Results are reused for up to a minute.`
                : "Checking services (the ML backend can take up to 30 s to wake)…"}
          </span>
          <button onClick={onRefresh} className="inline-flex items-center gap-1 hover:text-foreground">
            <RefreshCw className="size-3.5" /> Check again
          </button>
        </div>
      </div>
    </section>
  );
}
