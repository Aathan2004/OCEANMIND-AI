import { Link } from "@tanstack/react-router";
import { Bot, Dna, Fish, Lock, MapPin } from "lucide-react";
import { useEffect, useState } from "react";

import { ago, SectionHead } from "@/components/dashboard/common";
import { getChatSessions } from "@/lib/chat-history";
import { clearLocalActivity, getLocalActivity, type ActivityItem } from "@/lib/local-activity";

type Row = { at: string; icon: typeof Fish; title: string; detail: string; to: string };

const VERDICT: Record<string, string> = {
  species_level: "species-level match",
  related: "related species only",
  no_reliable_match: "no reliable match",
  invalid: "invalid sequence",
  no_library: "no reference library",
};

function toRow(a: ActivityItem): Row {
  if (a.kind === "fish") {
    return {
      at: a.at,
      icon: a.located ? MapPin : Fish,
      title: a.identified ? a.species : "Identification not accepted",
      detail: a.identified
        ? `${a.scientific} · ${a.confidence.toFixed(1)}% model confidence${a.located ? " · saved with location" : ""}`
        : `Below the confidence threshold (top guess ${a.species}, ${a.confidence.toFixed(1)}%)`,
      to: a.located ? "/sightings-map" : "/fish-identification",
    };
  }
  return {
    at: a.at,
    icon: Dna,
    title: a.bestMatch ? `eDNA: ${a.bestMatch}` : "eDNA analysis",
    detail: `${a.sequences} sequence${a.sequences === 1 ? "" : "s"} · first result: ${VERDICT[a.verdict] ?? a.verdict}`,
    to: "/edna-analysis",
  };
}

export function RecentActivity() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const load = () => {
    const local = getLocalActivity().map(toRow);
    const chats: Row[] = getChatSessions()
      .filter((s) => s.messages.some((m) => m.role === "user"))
      .map((s) => ({
        at: new Date(s.updatedAt ?? s.createdAt ?? Date.now()).toISOString(),
        icon: Bot,
        title: s.title || "Marine AI conversation",
        detail: `${s.messages.filter((m) => m.role === "user").length} question(s)`,
        to: "/marine-ai",
      }));
    setRows([...local, ...chats].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8));
  };
  useEffect(load, []);

  return (
    <section>
      <SectionHead title="Your recent activity" lede="Kept only in this browser. Other visitors never see it, and it is not sent anywhere." />
      <div className="glass-panel rounded-[1.5rem] p-5 sm:p-6">
        {rows === null ? null : rows.length === 0 ? (
          <div className="py-6 text-center">
            <p className="font-display text-2xl">Nothing here yet</p>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              Identify a fish, analyse a DNA sequence or ask Marine AI a question, and it will be listed here on this device.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2 text-sm">
              <Link to="/fish-identification" className="rounded-full border border-border px-4 py-2 hover:border-ocean-cyan/60">Identify a fish</Link>
              <Link to="/edna-analysis" className="rounded-full border border-border px-4 py-2 hover:border-ocean-cyan/60">Analyse a sequence</Link>
              <Link to="/marine-ai" className="rounded-full border border-border px-4 py-2 hover:border-ocean-cyan/60">Ask Marine AI</Link>
            </div>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-border/60">
              {rows.map((r, i) => (
                <li key={i}>
                  <Link to={r.to as never} className="flex items-center gap-4 rounded-lg py-3 transition-colors hover:bg-secondary/40 sm:px-2">
                    <span className="grid size-9 shrink-0 place-items-center rounded-full border border-border text-ocean-cyan">
                      <r.icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{r.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{r.detail}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{ago(r.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-3" /> Stored on this device only
              </span>
              <button
                onClick={() => {
                  clearLocalActivity();
                  load();
                }}
                className="underline-offset-2 hover:text-foreground hover:underline"
              >
                Clear identifications and analyses
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
