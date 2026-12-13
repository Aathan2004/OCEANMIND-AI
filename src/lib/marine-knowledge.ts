/**
 * Marine AI knowledge base + retrieval (Phase II RAG).
 *
 * Builds a small document collection from data that already exists in the
 * project and ranks it for a question with BM25. The top documents are given
 * to the LLM as context and shown to the user as sources.
 *
 * Sources used (all local, nothing invented):
 *  - Curated species profiles (src/lib/species-db.ts)
 *  - Genus → family table (src/lib/species-db.ts)
 *  - The model's species class list (ml-py/models/classes.json, copied to src/data)
 *  - NOAA CO-OPS station list used by the Ocean Dashboard (src/lib/noaa-api.ts)
 *  - AquaIntel project documentation (how each module works)
 *  - The user's recent identification history (server-side store)
 */
import classes from "@/data/model-classes.json";
import { NOAA_STATIONS } from "@/lib/noaa-api";
import { listCuratedSpecies, listGenusInfo } from "@/lib/species-db";

export interface KnowledgeDoc {
  id: string;
  title: string;
  source: string;
  text: string;
}

const PROJECT_DOCS: KnowledgeDoc[] = [
  {
    id: "doc-fishid",
    title: "How AquaIntel identifies fish",
    source: "AquaIntel project documentation",
    text: "Fish identification uses an EfficientNet-B0 convolutional neural network (PyTorch) fine-tuned in two phases (head, then full network) for 30 epochs on 215 marine fish species, using about 22,300 training images collected from GBIF occurrence photos, with class-balanced sampling and temperature calibration. Photos are rotated using their EXIF orientation, resized to 256 px, centre-cropped to 224x224 and normalised with ImageNet statistics. The service returns the Top-5 species with softmax confidence. A prediction is accepted only when the top confidence is at least 60% (FISH_CONFIDENCE_THRESHOLD); otherwise the image is rejected or sent to a vision-language model fallback through OpenRouter. Image quality checks reject tiny or blank images and warn about dark, over-exposed or blurry photos.",
  },
  {
    id: "doc-gradcam",
    title: "Grad-CAM explainability",
    source: "AquaIntel project documentation",
    text: "Grad-CAM (Gradient-weighted Class Activation Mapping, Selvaraju et al., 2017) explains a CNN prediction. AquaIntel takes the gradients of the predicted class score with respect to the last convolutional block of EfficientNet-B0 (1280 channels x 7x7), averages them per channel to get weights, computes a weighted sum of the activation maps, applies ReLU, upsamples to 224x224 and overlays it as a heatmap. Red areas influenced the decision most. It helps check whether the model looks at the fish body and fins rather than the background.",
  },
  {
    id: "doc-edna",
    title: "eDNA molecular analysis prototype",
    source: "AquaIntel project documentation",
    text: "Environmental DNA (eDNA) is genetic material shed by organisms into water. DNA barcoding identifies species using a standard gene region; for fish and animals this is usually the mitochondrial cytochrome c oxidase subunit I (COI) gene, about 650 base pairs. AquaIntel's eDNA module validates FASTA input, computes length and GC content, screens all references by shared 8-mers (k-mers), then runs Smith-Waterman local alignment on the best candidates to compute percent identity and query coverage. As a heuristic, 98% or higher identity is reported as a species-level match, 90-98% as a related species, and below 90% as no reliable match. Real references are downloaded from NCBI GenBank with training/fetch_coi_references.py; a synthetic test set exists only for software testing. It is a prototype, not a validated identification system.",
  },
  {
    id: "doc-ocean",
    title: "Ocean Intelligence Dashboard data",
    source: "AquaIntel project documentation",
    text: "The Ocean Dashboard reads live data from the NOAA CO-OPS Tides and Currents API: water temperature, air temperature, wind speed and direction, barometric pressure and water level for selected stations, and lists datasets from NOAA NCEI Climate Data Online (needs a free token). When the live API is unreachable the dashboard shows that it is using fallback values. Population trend charts currently use illustrative sample data, labelled as such, not official stock assessments.",
  },
  {
    id: "doc-sdg",
    title: "Sustainable Development Goals",
    source: "AquaIntel project documentation",
    text: "AquaIntel maps to SDG 14 Life Below Water (target 14.4 end overfishing, 14.a increase scientific knowledge and marine research capacity), SDG 13 Climate Action (13.3 climate education and awareness), SDG 9 Industry, Innovation and Infrastructure (9.5 enhance scientific research) and SDG 2 Zero Hunger (2.4 sustainable food production).",
  },
];

let CACHE: KnowledgeDoc[] | null = null;

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

export function buildKnowledgeBase(): KnowledgeDoc[] {
  if (CACHE) return CACHE;
  const docs: KnowledgeDoc[] = [...PROJECT_DOCS];

  for (const sp of listCuratedSpecies()) {
    const fields = Object.entries(sp)
      .filter(([k, v]) => k !== "key" && v !== undefined && typeof v !== "object")
      .map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`)
      .join(". ");
    const facts = Array.isArray(sp.facts) ? ` Facts: ${sp.facts.join(" ")}` : "";
    docs.push({
      id: `species-${sp.key}`,
      title: `${sp.common_name ?? sp.key} (${sp.scientific_name ?? sp.key.replace(/_/g, " ")})`,
      source: "AquaIntel species database (curated)",
      text: fields + facts,
    });
  }

  const genusTable = listGenusInfo();
  const byGenus = new Map<string, string[]>();
  for (const name of Object.values(classes as Record<string, string>)) {
    const m = /^([A-Z][a-z]+)_([A-Za-z_]+)$/.exec(name);
    if (!m) continue;
    const g = m[1]!;
    const sp = `${g} ${m[2]!.replace(/_/g, " ").toLowerCase()}`;
    byGenus.set(g, [...(byGenus.get(g) ?? []), sp]);
  }
  for (const [genus, species] of byGenus) {
    const info = genusTable.find((x) => x.genus === genus);
    docs.push({
      id: `genus-${genus}`,
      title: `Genus ${genus}${info ? ` — ${info.common} (${info.family})` : ""}`,
      source: info
        ? "AquaIntel genus table + model class list"
        : "EfficientNet-B0 class list (models/classes.json)",
      text:
        `${info ? `Genus ${genus} belongs to family ${info.family}; common name ${info.common}. ` : `Genus ${genus}. `}` +
        `The fish identification model can recognise ${species.length} species of this genus: ${species.join(", ")}.`,
    });
  }
  const total = Object.values(classes as Record<string, string>).filter((n) =>
    /^[A-Z][a-z]+_/.test(n),
  ).length;
  docs.push({
    id: "classes-summary",
    title: "Species the model can recognise",
    source: "EfficientNet-B0 class list (models/classes.json)",
    text: `The model has ${Object.keys(classes).length} output classes, of which ${total} are species names across ${byGenus.size} genera. Example genera: ${[...byGenus.keys()].slice(0, 40).join(", ")}.`,
  });

  for (const st of NOAA_STATIONS) {
    docs.push({
      id: `noaa-${st.id}`,
      title: `NOAA station ${st.name} (${st.id})`,
      source: "NOAA CO-OPS station list (Ocean Dashboard)",
      text: `${st.name}, ${st.state ?? ""} ${st.region ?? ""}. Ocean basin: ${st.oceanBasin ?? "n/a"}. Latitude ${st.lat}, longitude ${st.lon}. Sensors: ${(st.activeSensors ?? []).join(", ")}. Live readings are available on the Ocean Dashboard.`,
    });
  }
  CACHE = docs;
  return docs;
}

const STOP = new Set(
  "the a an and or of to in on for with is are was were be been what which who whom how why when where does do did can could should would about from into that this these those it its as at by your you me my our we they them their i give tell show explain best please also some any much many more most".split(
    " ",
  ),
);

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

/** Okapi BM25 ranking over the knowledge base (plus optional extra docs). */
export function retrieve(
  query: string,
  k = 5,
  extra: KnowledgeDoc[] = [],
): Array<KnowledgeDoc & { score: number }> {
  const docs = [...buildKnowledgeBase(), ...extra];
  const q = [...new Set(tokens(query))];
  if (q.length === 0) return [];
  const toks = docs.map((d) => tokens(`${d.title} ${d.title} ${d.text}`));
  const avg = toks.reduce((a, t) => a + t.length, 0) / toks.length;
  const df = new Map<string, number>();
  for (const t of toks) for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1);
  const N = docs.length;
  const k1 = 1.4;
  const b = 0.75;
  const scored = docs.map((d, i) => {
    const t = toks[i]!;
    const tf = new Map<string, number>();
    for (const w of t) tf.set(w, (tf.get(w) ?? 0) + 1);
    let score = 0;
    for (const w of q) {
      const f = tf.get(w) ?? 0;
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
      score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * t.length) / avg));
    }
    return { ...d, score };
  });
  const ranked = scored.filter((d) => d.score > 0).sort((a, b2) => b2.score - a.score);
  const top = ranked[0]?.score ?? 0;
  // keep only reasonably strong matches (absolute floor + relative to the best hit)
  return ranked.filter((d) => d.score >= 1.5 && d.score >= top * 0.3).slice(0, k);
}
