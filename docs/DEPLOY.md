# Deploying AquaIntel (free, no local terminal needed)

AquaIntel has two parts, and each goes to the free host that can run it:

| Part | What it is | Free host | Deploys from GitHub by |
|---|---|---|---|
| Website | TanStack Start (React) app with server functions | **Cloudflare Workers** | Cloudflare Workers Builds (connected repo) |
| ML service | Python FastAPI + PyTorch EfficientNet-B0 + eDNA | **Hugging Face Spaces** (Docker, CPU) | `.github/workflows/deploy-ml-hf.yml` |

Cloudflare's free plan cannot run PyTorch, which is why the ML service runs on
Hugging Face. The website's server functions call it through `ML_SERVICE_URL`.

Every `git push` to `phase2-model-upgrade` redeploys both parts automatically.

## 1. ML service on Hugging Face Spaces (once)

1. Create a free account at huggingface.co.
2. Settings → Access Tokens → **Create new token**, type **Write**. Copy it.
3. In GitHub: repo → Settings → Secrets and variables → Actions:
   - **Secrets** tab → New repository secret: `HF_TOKEN` = the token.
   - **Variables** tab → New repository variable: `HF_SPACE` = `<your-hf-username>/aquaintel-ml`.
4. GitHub → Actions → "Deploy ML service to Hugging Face Spaces" → **Run workflow**.
5. Open `https://huggingface.co/spaces/<your-hf-username>/aquaintel-ml`. The first build takes
   about 5–10 minutes. When it says **Running**, check
   `https://<your-hf-username>-aquaintel-ml.hf.space/health`.

The ML service URL is `https://<your-hf-username>-aquaintel-ml.hf.space`.

Free Spaces sleep after about 48 hours without visits. The first request after that wakes the
Space, which takes up to a minute. Open the Space page once before a demo.

## 2. Website on Cloudflare Workers (once)

1. Create a free account at dash.cloudflare.com.
2. Workers & Pages → **Create** → **Import a repository** → connect GitHub → pick this repository.
3. Settings:
   - Production branch: `phase2-model-upgrade`
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy --name aquaintel`
4. After the first deploy, open the Worker → Settings → **Variables and Secrets** and add:
   - `ML_SERVICE_URL` (Text) = the Hugging Face URL from step 1
   - `OPENROUTER_API_KEY` (**Secret**) = your OpenRouter key
5. Redeploy once (Deployments → latest → Retry / or push any commit).

The site is then live at `https://aquaintel.<your-subdomain>.workers.dev`.

## Notes

- `.env` stays on your own computer and is git-ignored. Online, keys live only in Cloudflare
  secrets and GitHub secrets.
- On Cloudflare, identification history is kept in memory, so it resets when the Worker
  restarts. The labelled demo records always show.
- NOAA data is fetched live by the Worker; the maps use keyless OpenStreetMap tiles.
