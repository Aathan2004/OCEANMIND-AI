import { createServerFn } from "@tanstack/react-start";

import { getMlServiceUrl } from "@/lib/server-env";

const offline = (url: string) =>
  `The ML/eDNA service is not reachable at ${url}. Start it with: cd ml-py && uvicorn app.main:app --port 8000`;

/** Forward a FASTA upload or pasted text to the FastAPI eDNA endpoint. */
export const analyzeEdnaServerFn = createServerFn({ method: "POST" })
  .validator((formData: FormData) => formData)
  .handler(async ({ data: formData }) => {
    const url = getMlServiceUrl();
    const file = formData.get("file") as File | null;
    const text = (formData.get("sequence_text") as string | null) || "";
    if ((!file || file.size === 0) && !text.trim()) {
      return { success: false as const, error: "Upload a FASTA file or paste a sequence." };
    }
    const fwd = new FormData();
    if (file && file.size > 0) fwd.append("file", file, file.name);
    else fwd.append("sequence_text", text);
    try {
      const res = await fetch(`${url}/edna/analyze`, {
        method: "POST",
        body: fwd,
        signal: AbortSignal.timeout(60000),
      });
      const json = await res.json().catch(() => null);
      if (!json)
        return { success: false as const, error: `eDNA service returned HTTP ${res.status}` };
      return json;
    } catch {
      return { success: false as const, error: offline(url) };
    }
  });

export const ednaLibraryServerFn = createServerFn({ method: "GET" }).handler(async () => {
  const url = getMlServiceUrl();
  try {
    const res = await fetch(`${url}/edna/library`, { signal: AbortSignal.timeout(10000) });
    return { online: true, ...(await res.json()) };
  } catch {
    return { online: false, error: offline(url) };
  }
});
