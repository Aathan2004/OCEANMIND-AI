import { ExternalLink } from "lucide-react";

import { KIND_LABEL, type Source, type SourceKind } from "@/lib/marine-ai/types";
import { cn } from "@/lib/utils";

const KIND_TONE: Record<SourceKind, string> = {
  "journal-article": "border-emerald-400/50 text-emerald-700 dark:text-emerald-300",
  preprint: "border-amber-400/50 text-amber-700 dark:text-amber-300",
  "research-record": "border-border text-muted-foreground",
  observation: "border-sky-400/50 text-sky-700 dark:text-sky-300",
  model: "border-violet-400/50 text-violet-700 dark:text-violet-300",
  database: "border-border text-muted-foreground",
  document: "border-border text-muted-foreground",
  "knowledge-base": "border-border text-muted-foreground",
};

export function SourceList({ sources, anchor }: { sources: Source[]; anchor: string }) {
  if (!sources.length) return null;
  return (
    <section className="mt-4 rounded-2xl border border-border/70 p-4" aria-label="Sources">
      <h4 className="text-xs font-semibold text-muted-foreground">Sources retrieved for this answer ({sources.length})</h4>
      <ol className="mt-3 space-y-3">
        {sources.map((s) => (
          <li key={s.ref} id={`${anchor}-${s.ref}`} className="scroll-mt-28 text-sm target:rounded-lg target:bg-secondary/60">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="font-semibold text-[var(--ocean-cyan)]">{s.ref}</span>
              {s.url ? (
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="min-w-0 break-words font-medium hover:underline">
                  {s.title}
                  <ExternalLink className="ml-1 inline size-3 align-baseline opacity-70" aria-hidden />
                </a>
              ) : (
                <span className="min-w-0 break-words font-medium">{s.title}</span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className={cn("rounded-full border px-2 py-px text-[11px]", KIND_TONE[s.kind])}>{KIND_LABEL[s.kind]}</span>
              {s.authors?.length ? <span>{s.authors.slice(0, 3).join(", ")}{s.authors.length > 3 ? " et al." : ""}</span> : null}
              <span>{s.venue ?? s.org}</span>
              {s.date && <span>{s.date.length > 10 ? `${s.date.slice(0, 16).replace("T", " ")} UTC` : s.date}</span>}
            </div>
            {s.note && <p className="mt-0.5 text-xs text-muted-foreground">{s.note}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
