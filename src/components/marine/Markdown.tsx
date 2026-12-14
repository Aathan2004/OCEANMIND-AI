import "katex/dist/katex.min.css";

import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

import type { Source } from "@/lib/marine-ai/types";

/**
 * Renders assistant answers. Raw HTML in the text is never rendered (react-markdown's default),
 * links open in a new tab, and [S1]-style markers become chips that jump to the cited source.
 */
export function Markdown({ text, sources, anchor }: { text: string; sources?: Source[] | undefined; anchor: string }) {
  const known = new Set((sources ?? []).map((s) => s.ref));
  // [S1] / [S1, S3] → individual links, but only for refs that really exist in this answer's sources
  const withCites = text.replace(/\[((?:S\d+)(?:\s*,\s*S\d+)*)\]/g, (_m, inner: string) =>
    inner
      .split(/\s*,\s*/)
      .map((r) => (known.has(r) ? `[${r}](#${anchor}-${r})` : `[${r}?]`))
      .join(""),
  );
  return (
    <div className="marine-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }]]}
        components={{
          a: ({ href, children }) => {
            if (href?.startsWith(`#${anchor}-`)) {
              const ref = href.slice(anchor.length + 2);
              const s = sources?.find((x) => x.ref === ref);
              return (
                <a
                  href={href}
                  className="cite"
                  title={s ? `${s.title} — ${s.org}` : ref}
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(href.slice(1))?.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                >
                  {ref}
                </a>
              );
            }
            const safe = href && /^(https?:|mailto:)/i.test(href) ? href : undefined;
            return safe ? (
              <a href={safe} target="_blank" rel="noopener noreferrer nofollow">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            );
          },
          table: ({ children }) => (
            <div className="table-wrap">
              <table>{children}</table>
            </div>
          ),
          img: () => null, // the model cannot embed remote images
        }}
      >
        {withCites}
      </ReactMarkdown>
    </div>
  );
}
