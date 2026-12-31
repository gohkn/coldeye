# Cold Eye Screener — Agent & Developer Guide

## Repository Layout
- `coldeye_project/` — Python 3.10+ screening engine, Click CLI (`coldeye`), and FastAPI HTTP bridge (`coldeye serve`).
- `coldeye-web/` — Angular 22 standalone SPA styled with the Executive Engineering slate-teal design system (`Inter` + `JetBrains Mono`, light/dark mode).
- `.github/workflows/` — CI (`ci.yml`), GitHub Pages (`deploy.yml`), and weekly KLSE snapshot refresh (`refresh-data.yml`).
- `.agents/skills/` — BMad Method v7.3.0 skills (`Core Tools`, `Method`, `Toolsmith`).

## Verified Commands

### Python (`coldeye_project/`)
```bash
python3 -m venv .venv
.venv/bin/pip install -e ".[api,dev]"
.venv/bin/pytest
.venv/bin/ruff check coldeye tests
.venv/bin/coldeye serve --port 8000
```

### Angular (`coldeye-web/`)
```bash
npm ci
npm test -- --watch=false
npm run build
npm run build:gh
npm start   # proxies /api -> http://localhost:8000
```

### Full Stack (Docker)
```bash
docker compose up --build
```

## Conventions
- Keep Angular component stylesheets under `4.00 kB`; place shared control/theme tokens in `coldeye-web/src/styles.scss`.
- Maintain accessible semantic tables (`<th scope="col">`, `aria-sort`, `role="status"` live region) and native `<dialog>` modals.
- Never commit `.venv/`, `node_modules/`, `dist/`, or generated CSV outputs.
