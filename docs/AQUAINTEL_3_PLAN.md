# AquaIntel 3.0 — Stage A audit and implementation plan

Status date: 14 Dec 2026. Branch: `aquaintel-3.0-dev`. Production untouched.

## Environments

| | Production (do not touch without approval) | Staging |
|---|---|---|
| Website | Cloudflare Worker `aquaintel` ← branch `phase2-model-upgrade` (aquaintel.aathancapt.workers.dev) | Worker `aquaintel-staging` ← `aquaintel-3.0-dev` (aquaintel-staging.aathancapt.workers.dev) |
| ML service | Render `aquaintel-ml` ← `phase2-model-upgrade` (synthetic eDNA only) | Render `aquaintel-ml-staging` ← `ncbi-coi-references`, `FETCH_COI=1` (48 NCBI + 6 synthetic refs) |
| Secrets | `OPENROUTER_API_KEY`, `ML_SERVICE_URL` | `ML_SERVICE_URL` only (no OpenRouter key yet) |
| Storage | KV binding not on production code yet | KV `aquaintel-history` (`HISTORY_KV`, via root `wrangler.json`) |

Repository: github.com/Aathan2004/OCEANMIND-AI (the dinesh93426 repo is read-only for us).

## Architecture (keep)

- React 19 + TypeScript, TanStack Start/Router (file routes in `src/routes`), Vite, Tailwind, shadcn/ui (46 components incl. command, sidebar, sheet, drawer, chart, tooltip), Recharts, Leaflet, `motion` (single animation library), CesiumJS 1.148 from CDN (lazy).
- Server functions (`createServerFn`) on Cloudflare Workers; nitro cloudflare preset; secrets read server-side (`src/lib/server-env.ts`).
- FastAPI ML service (`ml-py/app`): EfficientNet-B0 215 classes, temperature 0.9562, Grad-CAM, quality + fish/non-fish gate, eDNA (k-mer + Smith-Waterman).

## Feature inventory

### Working (tested on staging)
- Fish ID pipeline (ML service, Top-5, Grad-CAM, rejection reasons, vision fallback) — UI flow not re-tested with a fish photo this session.
- eDNA: FASTA validation, k-mer, Smith-Waterman, verdict thresholds; staging: real NCBI match verified (PX362987.1 → *Thunnus albacares* 100%), protein input rejected, NCBI-failure fallback verified locally.
- 3D Earth Explorer: 8 imagery modes (GIBS, GEBCO, Black Marble, MUR SST), day/night, 1,660 NOAA stations, NDBC observations, Open-Meteo per point, fly-to, search, time control for daily layers, quality presets.
- Ocean Intelligence: worldwide Open-Meteo current + 7-day forecast, nearest reporting NDBC buoy 5-day history, US CO-OPS section.
- Occurrence Trends (GBIF), Research Library (OpenAlex, browser-first), Analytics (measured model metrics), Dashboard (live status, retry, timestamps), Sightings (real records only, KV-persisted), About (accurate).
- Marine AI Copilot: server-side tools (Open-Meteo, NOAA, GBIF, model eval, KB, history, globe actions), citations, data cards, follow-ups, no-key data mode, proper tables.

### Partially implemented
- Copilot with an LLM on staging: untested (no OpenRouter key on staging).
- KV history persistence: deployed, not yet exercised by a real identification.
- 3D terrain/bathymetric relief: needs a free Cesium ion token (`VITE_CESIUM_ION_TOKEN`); currently smooth ellipsoid.
- Analytics: no full confusion matrix stored; `evaluation_report.json` has `top_confusions`, `worst_species_by_f1`, `threshold_analysis`; `per_class_metrics.csv` has per-class P/R/F1.

### Missing
- Streaming chat, stop/regenerate, conversation search, PDF/DOCX/image upload in Copilot, report export.
- Command palette, collapsible sidebar navigation, theme options (Ocean Dark / Deep Navy / Light Scientific), design tokens for glass system, page transitions, reduced-motion handling audit.
- Fish ID: drag-and-drop polish, report download. eDNA: report export, library version + analysis timestamp display.
- Underwater mode beyond GEBCO imagery (contours, depth labels) — limited without ion bathymetry terrain.
- Automated frontend tests (none exist); ML tests: 17 Python tests.

### Broken / risky
- **Security:** `openrouter-api.ts` and `noaa-api.ts` store visitor-entered API keys in `localStorage`, and Fish ID/Marine AI send a `clientKey` to the server. Spec requires removing this (server-side keys only).
- No user authentication exists (all data is site-wide; KV history is shared). Spec mentions per-user isolation: needs a decision (anonymous device ID vs real auth).
- Render free tier sleeps (≈30 s wake); Cloudflare egress rate-limited by OpenAlex (handled browser-first).
- Lint has pre-existing warnings.

## Data sources (all real, labelled)
Open-Meteo Marine/Forecast/Geocoding (model), NOAA NDBC + CO-OPS (in-situ), NASA GIBS, GEBCO WMS, GBIF, OpenAlex, NCBI GenBank (staging ML), OpenRouter (LLM), Nominatim (globe search).

## Design direction (from the reference images — style only)
Deep navy base, electric-cyan/teal accents, translucent glass panels with fine luminous borders, floating left navigation, globe-centred command centre, compact KPI cards, dark charts with cyan lines. **Not copied:** the reference images contain invented numbers (fleet efficiency, vessels, revenue) — AquaIntel shows only sourced values or empty states.

## Implementation plan (stages, each verified on staging)

| Stage | Scope | Key risks |
|---|---|---|
| B | Design tokens (CSS variables for 3 themes), glass primitives (`GlassCard`, `GlassPanel`, `StatTile`, `SourceTag`, `EmptyState`, `ErrorState`), floating collapsible sidebar + mobile drawer, ⌘K command palette (`cmdk`), page header + breadcrumbs, reduced-motion | Must not break existing routes; contrast in Light theme |
| C | Dashboard command centre (globe preview, ocean summary for a chosen place, service health, KV identifications, eDNA library, GBIF/OpenAlex quick panels); restyle every page with the primitives | Every value needs source/timestamp |
| D | 3D Earth: ion token (user creates free token), terrain + World Bathymetry, underwater mode (GEBCO contours via WMS style / depth readout via ion sampling), timeline polish | Free ion quota; mobile GPU |
| E | Fish ID drag-drop + progress + PDF/JSON report export; eDNA library version, timestamps, CSV/JSON export | Keep model untouched |
| F | Copilot streaming (SSE from a server route), stop/regenerate, conversation search, PDF (pdf.js) / DOCX (mammoth) extraction client-side with size limits, untrusted-content wrapping, report export, Quick/Deep/Globe modes | Requires OpenRouter key on staging |
| G | GBIF/OpenAlex/Ocean/Analytics refinements; analytics top confusions + per-class F1 from real evaluation files | No new numbers invented |
| H | Remove client-side API keys; rate limits; file validation; responsive audit (320–1440 px); performance (code-split Cesium, charts) | — |
| I | Tests: add Vitest unit tests for parsers (GBIF, OpenAlex abstract, NDBC, FASTA via ML), Playwright smoke tests if browsers installable; typecheck, lint, build | Test infra cost |
| J | Staging release report; production readiness assessment; production merge only on explicit approval | — |

## Decisions needed from the owner
1. Add the OpenRouter key to `aquaintel-staging` (needed for Stage F tests).
2. Create a free Cesium ion account/token for real terrain and bathymetry (Stage D), or accept imagery-only relief.
3. User accounts: keep the site public with shared history, or add sign-in (adds scope).
4. Approve removing the "enter your own API key" settings from the browser (security, Stage H).
