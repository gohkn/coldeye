# Cold Eye Screener — Agent & Developer Guide

## Repository Layout
- `config/` — Canonical KN-approved Cold Eye thresholds (`gates.json`), SHA-256 lock (`gates.lock.json`), and audited anomaly overrides (`overrides.json`). Read by both Python (`coldeye.config`) and Angular (`approved-gates.ts`).
- `data/` — Immutable raw source snapshots (`raw/YYYY-MM-DD.json`), second-source spot-check templates (`second_source/`), and mechanical audit reports (`audit/YYYY-MM-DD.md`).
- `docs/` — Project documentation including [`DATA_REVIEW_PROCESS.md`](docs/DATA_REVIEW_PROCESS.md).
- `coldeye_project/` — Python 3.10+ screening engine, 3-stage Fetch→Audit→Publish pipeline (`coldeye/audit.py`), news consolidator (`coldeye/news.py`), Click CLI (`coldeye`), and FastAPI HTTP bridge (`coldeye serve`).
- `coldeye-web/` — Angular 22 standalone SPA styled with the Executive Engineering slate-teal design system (`Inter` + `JetBrains Mono`, light/dark mode): `/screener`, `/portfolio`, `/news`, `/framework`, `/changelog`.
- `.github/workflows/` — CI (`ci.yml`), GitHub Pages (`deploy.yml`), and weekly KLSE snapshot & news refresh (`refresh-data.yml`).
- `.agents/skills/` — BMad Method v7.3.0 skills (`Core Tools`, `Method`, `Toolsmith`).

## Verified Commands

### Python (`coldeye_project/`)
```bash
python3 -m venv .venv
.venv/bin/pip install -e ".[api,dev]"
.venv/bin/pytest
.venv/bin/ruff check coldeye tests scripts
.venv/bin/coldeye audit --check-code-integrity
.venv/bin/coldeye fetch-raw --out ../data/raw/YYYY-MM-DD.json
.venv/bin/coldeye audit --strict
.venv/bin/coldeye publish --raw ../data/raw/YYYY-MM-DD.json
.venv/bin/coldeye serve --port 8000
```

### Angular (`coldeye-web/`)
```bash
npm ci
npm run typecheck
npm run test:ci
npm run build:gh
npm start   # proxies /api -> http://localhost:8000
```

### Full Stack (Docker)
```bash
docker compose up --build
```

## Conventions
- **Data Review Rule (Never skip Fetch → Review → Publish):** Never hardcode screening gates in Python/TS or hand-edit snapshot values. Update `config/gates.json` + `config/gates.lock.json` (with KN approval & changelog ref) or add audited entries in `config/overrides.json`, then run `coldeye audit --strict` and `coldeye audit --check-code-integrity`.
- **Portfolio Zero-Seed Invariant:** `defaultInitialState()` in `portfolio.service.ts` must keep `capital: null`, `cashBalance: null`, `transactions: []`, `dividends: []`, and `latestPrices: {}`.
- Keep Angular component stylesheets under `4.00 kB`; place shared card, KPI, form-field, table, and theme tokens in `coldeye-web/src/styles.scss`.
- Maintain accessible semantic tables (`<th scope="col">`, `aria-sort`, `role="status"` live region) and native `<dialog>` modals.
- Never commit `.venv/`, `node_modules/`, `dist/`, or generated CSV outputs.

