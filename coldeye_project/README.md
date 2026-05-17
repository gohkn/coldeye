# 冷眼五星级股票筛选器 — Cold Eye Screener

> *A Bursa Malaysia dividend stock screener built on Cold Eye's (冷眼)*
> *Five-Star Stocks framework from* 《三十年股票投资心得》

[![Python](https://img.shields.io/badge/python-3.10+-blue.svg)](https://www.python.org/downloads/)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Docker](https://img.shields.io/badge/docker-supported-blue.svg)](Dockerfile)

```
反向 + 成长 + 时间 = 财富
Contrarian + Growth + Time = Wealth
```

---

## What it does

Screens KLSE-listed stocks for long-term dividend investments using the
quantitative translation of Cold Eye's qualitative framework:

| ⭐ | Criterion | Metric |
|----|-----------|--------|
| 1 | Excellent Management (卓越管理) | ROE ≥ 10% |
| 2 | Growing Business (成长业务) | Revenue & EPS CAGR |
| 3 | Earnings Stability (盈利稳定) | ≥ 5 profitable years |
| 4 | Financial Strength (财务稳健) | D/E ≤ 1.0, FCF > 0 |
| 5 | Enduring Demand / Scale (规模) | Market cap ≥ RM 1B |

Plus Cold Eye's valuation rules: **PER ≤ 15**, **D/Y ≥ 4%**, **Payout 40-80%**.

---

## Quick start

### Windows (PowerShell)

```powershell
.\setup.ps1 setup              # one-time: create venv, install deps
.\setup.ps1 run                # screen the default universe
.\setup.ps1 info -Ticker 1295.KL   # detail view of Public Bank
.\setup.ps1 test               # run unit tests
.\setup.ps1 docker             # alternative: run via Docker
```

### Linux / macOS (Bash)

```bash
chmod +x setup.sh
./setup.sh setup
./setup.sh run
./setup.sh info 1295.KL
./setup.sh test
```

### Docker (no Python needed)

```bash
docker compose up --build
# OR:
docker build -t coldeye-screener .
docker run --rm -v "$(pwd)/data:/app/data" coldeye-screener screen
```

### Direct pip install

```bash
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
coldeye screen
coldeye info 1295.KL
```

---

## Output

Two CSV files land in `./data/`:

| File | Contents |
|------|----------|
| `coldeye_full.csv` | All scanned tickers + diagnostics (for tuning) |
| `coldeye_winners.csv` | Stocks with ≥ 4 stars AND passing valuation rules |

The CLI also prints a colour-coded table of winners to the terminal.

---

## Configuration

Override defaults three ways (in increasing precedence):

### 1. YAML config

```bash
cp config.example.yaml config.yaml
# Edit thresholds, then:
coldeye screen --config config.yaml
```

### 2. Environment variables

```bash
export COLDEYE_MIN_ROE=0.12
export COLDEYE_MAX_PER=12
export COLDEYE_TICKERS="1295.KL,1155.KL,1023.KL"
coldeye screen
```

### 3. CLI flags

```bash
coldeye screen --tickers 1295.KL,1155.KL --min-stars 5
```

---

## Project structure

```
coldeye-screener/
├── coldeye/                  # main package
│   ├── __init__.py
│   ├── cli.py                # click-based CLI
│   ├── config.py             # config dataclass + env/YAML loaders
│   └── screener.py           # fetch + evaluate + summarize
├── tests/
│   └── test_screener.py      # pure-python unit tests (no network)
├── docs/
│   └── coldeye_knowledge.md  # Cold Eye philosophy knowledge file
├── data/                     # CSV outputs (gitignored)
├── Dockerfile                # multi-stage slim image
├── docker-compose.yml
├── setup.ps1                 # Windows runner
├── setup.sh                  # Linux/macOS runner
├── pyproject.toml            # packaging + tooling
└── config.example.yaml       # example threshold overrides
```

---

## Example session

```
$ coldeye screen

╔══════════════════════════════════════════════════════════════════╗
║          Cold Eye Screener — 41 stocks                           ║
╚══════════════════════════════════════════════════════════════════╝

[1/41] 1155.KL ...
[2/41] 1295.KL ...
...

🌳 Cold Eye Five-Star Winners 五星级股票
┌──────────┬─────────────────┬─────┬───────┬──────┬────────┬─────────┐
│ Ticker   │ Name            │  ⭐ │ Price │ PER  │ Yield  │ ROE     │
├──────────┼─────────────────┼─────┼───────┼──────┼────────┼─────────┤
│ 1295.KL  │ Public Bank     │⭐⭐⭐⭐⭐│ 4.86  │ 12.96│ 4.67%  │ 12.80%  │
│ 1155.KL  │ Maybank         │⭐⭐⭐⭐⭐│ 11.22 │ 11.62│ 5.88%  │ 11.16%  │
│ 1023.KL  │ CIMB Group      │⭐⭐⭐⭐·│ 7.93  │  9.50│ 4.69%  │ 11.00%  │
└──────────┴─────────────────┴─────┴───────┴──────┴────────┴─────────┘
```

---

## Disclaimer

This tool implements a public investing framework for educational use. It is
**not** investment advice. Always verify data and consult a licensed financial
advisor before making investment decisions. Past dividend records do not
guarantee future payouts.

> **Cold Eye's first rule: "不亏本" — Don't lose capital.**

---

## License

MIT — see [LICENSE](LICENSE).
