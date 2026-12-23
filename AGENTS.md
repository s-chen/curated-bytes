# CuratedBytes (`curatedbytes.dev`)

Aggregates tech news and screens job postings against a CV, served as a static dashboard. An hourly GitHub Actions job produces JSON; the React frontend only reads it.

## Stack & Constraints
- **Cost: strictly £0/month.** No always-on compute or containers (no ECS/Fargate), no database.
- **Pipeline** (`scraper/`): Python 3.11 (`feedparser`, `requests`, Pydantic) run by a GitHub Actions hourly cron.
- **AI:** Gemini Flash via Google AI Studio free tier, called over REST with `requests` (no SDK). Model from `GEMINI_MODEL` (default `gemini-3.8-flash`); overload/rate-limit errors are retried, then each model in `GEMINI_FALLBACK_MODEL` is tried in turn (comma-separated; default `gemini-3.7-flash,gemini-3.5-flash-lite`; empty to disable). After 5 minutes only the last model is still retried, so a run can't outlast its job. Free-tier limits are only shown in AI Studio; check them before adding calls. One request per run reviews new stories and picks top stories.
- **Storage:** flat static JSON. Locally in `web-dashboard/public/news.json` and `scraper/state/site_stats.json` (git-ignored). On GitHub they live on the `data` branch, which the hourly workflow checks out, updates and commits back; main never holds generated data.
- **Frontend** (`web-dashboard/`): React 19, TypeScript, Vite, Tailwind CSS. Dense, responsive, tabbed layout.
  - Tabs: **News** (today and yesterday: top-story cards, then stories new since the last visit and the 100 most important others, with a button for the rest), **Blogs** (blog posts: everything from `engineering` sources, plus items from `blogs` sources that `filters.is_blog_post` accepts, which leaves out papers, videos, releases and the like. A Hacker News story counts too if a `blogs` source also carries it. These don't appear in News or Archive lists. The scraper keeps kept blog posts for up to a year and 3000 posts, separately from the news limits: `--blog-max-age-days`, `--max-blog-items`. At about 23 new posts a day, the 3000 is reached first and posts last 4 to 5 months), **Archive** (older news, which `news.json` keeps for 7 days, up to 1500 items) and **Saved**. There's no Jobs tab until the jobs pipeline (not built yet) exists.
  - **Saved** stories are copied into `localStorage` (`curatedbytes:saved`), so they outlive `news.json` and stay until removed. They're per browser, with no sync across devices (there's no backend). The Saved tab exports them to a JSON file, which another browser can import. Importing merges: it adds stories, and never removes or changes one already saved. Saving asks the browser to keep the site's storage (`navigator.storage.persist()`). The site has a web app manifest, so it can be added to the Home Screen, which exempts it from Safari's 7-day storage clean-up.
- **Hosting:** GitHub Pages behind Cloudflare DNS/proxy, HTTPS + HSTS enforced.
- **Alerts:** Slack incoming webhook (Block Kit) for job matches with score >= 85.

## Data Flow
`RSS + Greenhouse/Lever APIs → dedupe (MD5 of URL) → rule filters (code-hosting links, promotions) → Gemini (review every new story, cluster/summarise top stories, score jobs vs CV) → follow top-story article links to find primary sources → keep top stories on a rolling 24h window (3h sticky, 48h "earlier" list) → news.json / jobs.json → npm run build → GitHub Pages`, with a Slack alert on high-match jobs.

## Hourly workflow
`.github/workflows/hourly.yml` runs at :01 every hour, started by a Cloudflare Worker (`trigger/`) because GitHub's own schedule skips most runs (its schedule, every 6h, is only a backup). It can also be started on demand. Each run checks out the `data` branch, runs the scraper against it, commits the changes back, then builds the dashboard with `news.json` from `data` and deploys it to GitHub Pages. Pushes to main redeploy the dashboard without scraping. Each run uploads Gemini's last request and reply as the `gemini-debug` artifact (kept 7 days). Needs `GEMINI_API_KEY` as a secret in the `gemini` environment (deployments limited to main, so workflows on other branches can't read it) and Pages set to deploy from GitHub Actions.

Setting up the trigger Worker (once):
1. GitHub → Settings → Developer settings → Fine-grained tokens: repository access only `s-chen/curated-bytes`, permission Actions → Read and write, nothing else.
2. Cloudflare → Workers & Pages → Create → Worker named `curated-bytes-trigger`; replace its code with `trigger/worker.js` and deploy.
3. Worker → Settings → Variables and Secrets: add secret `GITHUB_TOKEN` (the token). Settings → Domains & Routes: disable the workers.dev route (it's cron only).
4. Worker → Settings → Triggers → Cron Triggers: add `1 * * * *` (once an hour; not `*/10`, which would mean 144 Gemini calls a day).
5. Check: the Actions tab shows an Hourly run with event `workflow_dispatch` shortly after :01. Failures (e.g. an expired token: 401) appear in the Worker's logs.
`docker run --rm -v "$PWD/trigger":/t -w /t node:22-alpine npm test` runs the Worker's tests. With Node ≥ 22, `npx wrangler deploy` from `trigger/` deploys it instead of steps 2–4 (then `npx wrangler secret put GITHUB_TOKEN`).

## Commands
- News sources live in `scraper/config/news_sources.json` (`id`, `name`, `url`, `category`, optional `enabled`, `weight` 1–3 for how much its coverage counts towards top stories: 3 major outlet, 1 small site, `aggregator: true` for link aggregators like Hacker News, and `engineering: true` for company engineering blogs, whose posts are listed first, and `blogs: true` for sources that carry mostly blog posts, such as Lobsters).
- `docker compose run --rm tests`: scraper test suite.
- `docker compose run --rm scraper`: fetch feeds into `web-dashboard/public/news.json`.
- `docker compose run --rm scraper --sites`: site discovery report. Lists sites our sources cited (via aggregator links and top-story article links, tallied over 7 days in `scraper/state/site_stats.json`) that we don't follow, with each one's feed as a ready-to-paste `news_sources.json` entry. Nothing is added automatically. `--min-links N` sets the threshold, `--find-feeds N` how many sites to look up (0 to skip).
- Locally, each run saves Gemini's last request and reply (or error) to `scraper/.debug/gemini-last.json` (git-ignored).
- Without Docker (from `scraper/`): `pip install -e ".[dev]"`, then `pytest` and `python -m scraper`.
- Type checks: `pyright` from the repo root (config in `pyrightconfig.json`; not run in CI). It finds the libraries in `scraper/.venv` (git-ignored). Create it once, with any Python 3.10+: `python3 -m venv scraper/.venv && scraper/.venv/bin/pip install feedparser requests pydantic pytest`.
- Run the dashboard locally:
  1. `docker compose run --rm scraper` to generate `web-dashboard/public/news.json` (re-run for fresh news, then refresh the page). Export `GEMINI_API_KEY` first: the dashboard only shows stories Gemini has reviewed (`review: "kept"`), so without a key new stories stay pending and hidden.
  2. `docker compose up -d dashboard` (add `--build` after changing dependencies), then open http://localhost:5173. Edits to `web-dashboard/src` reload live.
  3. `docker compose logs -f dashboard` for logs; `docker compose down` to stop.
- `docker compose run --rm dashboard npm test` (or `npm run lint`, `npm run build`): dashboard checks.
- Without Docker (from `web-dashboard/`, Node >= 22.12): `npm ci`, then `npm run dev`, `npm test`, `npm run lint`, `npm run build`.

## Rules
1. **Keep it decoupled.** `scraper/` and `web-dashboard/` share no runtime code. The only contract is the JSON files.
2. **Schema parity.** Pydantic output models in `scraper/` must match the `NewsItem`, `TopStory` and `JobItem` TypeScript interfaces in `web-dashboard/src/App.tsx`. Change both together.
3. **Free-tier discipline.** Batch Gemini calls and throttle to stay under the RPM limit. Prefer the stdlib; justify any new dependency (bundle size and Actions memory both matter).
4. **No backend.** The frontend is 100% static and only `fetch()`es the generated JSON.
5. **Secrets.** `GEMINI_API_KEY` and `SLACK_WEBHOOK_URL` come from environment variables (GitHub Actions secrets). Never commit them or the CV.
