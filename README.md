# Cold Eye (冷眼) — Bursa Malaysia Five-Star Stock Screener

Full-stack workspace combining the Python quantitative screener (`coldeye_project`), an Angular 22 web dashboard (`coldeye-web`), and BMad Method v7 skills.

## Structure

- `config/` — Canonical KN-approved screening gates (`gates.json`), approval hash (`gates.lock.json`), and audited overrides (`overrides.json`)
- `data/` — Immutable raw source snapshots (`raw/`), 29-stock second-source checks (`second_source/`), and audit reports (`audit/`)
- `docs/` — [`DATA_REVIEW_PROCESS.md`](docs/DATA_REVIEW_PROCESS.md) documenting the Fetch → Review/Audit → Publish pipeline and read-only reviewer prompt
- `coldeye_project/` — Python screening engine (`yfinance`, `pandas`, `click`, `fastapi`, `uvicorn`), audit pipeline, and news consolidator
- `coldeye-web/` — Angular 22 frontend styled with the Executive Engineering slate-teal design system (`/screener`, `/portfolio`, `/news`, `/framework`, `/changelog`)
- `.agents/skills/` & `skills-lock.json` — BMad Method v7.3.0 (Core Tools, Method, Toolsmith)
- `docker-compose.yml` — Full-stack orchestration (`coldeye-api` on `:8000` + `coldeye-web` Nginx on `:8080`)

## Quick Start

### 1. Run with Docker Compose

```bash
docker compose up --build
# Web UI: http://localhost:8080
# API:    http://localhost:8000/api/health
```

### 2. Local Development

**Python API & Data Review CLI:**
```bash
cd coldeye_project
pip install -e ".[api,dev]"
coldeye audit --check-code-integrity
coldeye serve --port 8000
```

**Angular Frontend:**
```bash
cd coldeye-web
npm install
npm start          # http://localhost:4200 (proxies /api -> localhost:8000)
```

### 3. BMad Method

```bash
npx bmad-method status
```
In your coding agent, say `bmad setup` to finish answering the initial project setup questions.
