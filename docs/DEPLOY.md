# Deploying AquaIntel (free, runs from GitHub)

Live links:
- Website: https://aquaintel.aathancapt.workers.dev
- ML service: https://aquaintel-ml.onrender.com (try /health or /model-info)

| Part | What it is | Free host | How it deploys |
|---|---|---|---|
| Website | TanStack Start (React) app with server functions | Cloudflare Workers (`aquaintel`) | Cloudflare Workers Builds, connected to this GitHub repo |
| ML service | Python FastAPI + PyTorch EfficientNet-B0 + eDNA | Render free web service (`aquaintel-ml`, Docker, Singapore) | Render auto-deploy from this GitHub repo (`ml-py/Dockerfile`) |

Every `git push` to `phase2-model-upgrade` redeploys both automatically.
Cloudflare's free plan cannot run PyTorch, and Hugging Face Docker Spaces now need a paid plan,
so the ML service runs on Render's free plan.

## Settings

Cloudflare Worker `aquaintel`:
- Build command: `npm run build`
- Deploy command: `npx wrangler deploy --name aquaintel`
- Variables (Settings → Variables and Secrets, both stored as Secrets so deploys keep them):
  - `ML_SERVICE_URL` = `https://aquaintel-ml.onrender.com`
  - `OPENROUTER_API_KEY` = your OpenRouter key

Render service `aquaintel-ml`:
- Runtime: Docker, context `ml-py`, Dockerfile `ml-py/Dockerfile`, plan Free
- Env: `PORT=7860`, `OMP_NUM_THREADS=1`, `MKL_NUM_THREADS=1`

## Free-plan limits

- Render free services sleep after 15 minutes without traffic. The first request after that takes
  about a minute. Open https://aquaintel-ml.onrender.com/health a minute before a demo.
- Render free has 512 MB of memory.
- On Cloudflare, identification history is kept in memory and resets when the Worker restarts.
  The labelled demo records always show.
- `.env` stays on your own computer and is git-ignored.

## Staging (AquaIntel 3.0 development)

- Branch: `aquaintel-3.0-dev` → Cloudflare Worker `aquaintel-staging`
  (https://aquaintel-staging.aathancapt.workers.dev), deploy command
  `npx wrangler deploy --name aquaintel-staging`.
- Production (`aquaintel`) only deploys `phase2-model-upgrade`. Merge dev → production only after approval.
- Optional: `VITE_CESIUM_ION_TOKEN` (build variable) enables Cesium World Terrain and World Bathymetry
  in the 3D Earth Explorer. Without it the globe uses a smooth ellipsoid with relief-shaded imagery.
- Optional: `COPILOT_MODELS` (comma list of OpenRouter model ids; first = default, rest = fallbacks).
