# Cold Eye Screener — Data Review Process

This repository separates **Fetch → Review/Audit → Publish** so data revisions, overrides, and screening gates are mechanically verified before reaching the live snapshot ([`coldeye_snapshot.json`](../coldeye-web/public/data/coldeye_snapshot.json)).

## 1. Three-Stage Pipeline

1. **Fetch (`coldeye fetch-raw`)**
   - Pulls untouched source fields into `data/raw/YYYY-MM-DD.json` with per-field provenance (`value`, `source`, `field`, `fetchedAt`, `period`).
   - Raw files are immutable snapshots; never hand-edit raw numbers.
   - Any deliberate correction (e.g., `2488.KL` Yahoo `trailingPE` 0.36 → `9.3103`, `5819.KL` payout ratio `0.799` → `0.4933`) lives in [`config/overrides.json`](../config/overrides.json) with `rawValue`, `overrideValue`, `reason`, `approvedBy`, and `date`.

2. **Review (`coldeye audit --strict`)**
   - Applies Rules 1–10 against the raw snapshot, approved overrides, [`config/gates.json`](../config/gates.json), [`config/gates.lock.json`](../config/gates.lock.json), and [`PortfolioService`](../coldeye-web/src/app/core/services/portfolio.service.ts):
     1. **Payout reconciliation**: `|payout - yield × PER|` (`5–10pp` NOTE, `>10pp` FLAG)
     2. **Market cap check**: `|price × shares - mcap| > 2%` FLAG
     3. **PER sanity**: `< 2` or `> 60`, or `> 15%` from `price / EPS` (post-override)
     4. **Yield sanity**: `< 0%` or `> 15%`, or `DPS/price` drift `> 0.5pp`
     5. **ROE sanity & boundary check**: outside `[-50%, +60%]`, or on gate boundary without UI `~` helper
     6. **Range / D/E / Payout**: price outside 52W range, `D/E < 0`, or `payout > 100%` without explanatory note
     7. **Completeness**: any 4–5★ stock missing a displayed metric
     8. **Snapshot diff**: field changes `> 1%` on same price date or any star/valuation status change vs live snapshot
     9. **Gate integrity (Blocking)**: `sha256(config/gates.json)` must match [`config/gates.lock.json`](../config/gates.lock.json) with `approvedBy` & `changelogRef`, and Python `ColdEyeConfig` + Angular `approved-gates.ts` must read directly from it
     10. **Portfolio seed check (Blocking)**: [`defaultInitialState()`](../coldeye-web/src/app/core/services/portfolio.service.ts) must default `capital: null`, `cashBalance: null`, `transactions: []`, `dividends: []`, `latestPrices: {}`
   - Outputs `data/audit/YYYY-MM-DD.md` and the Deploy Checklist.

3. **Publish (`coldeye publish`)**
   - Builds `coldeye_snapshot.json` strictly from audited raw data, approved overrides, and approved gates, refusing to run if Rule 9 or Rule 10 fails (and optionally `--strict-audit` for Rules 1–8).

## 2. CI Integrity Gate

Every push and PR runs:

```bash
coldeye audit --check-code-integrity
```

This blocks unapproved changes to `config/gates.json` (missing KN lock hash / changelog ref) or accidental non-zero portfolio seed defaults.

## 3. Approved Config Changes

When KN approves changing any screening threshold:
1. Edit [`config/gates.json`](../config/gates.json).
2. Update [`config/gates.lock.json`](../config/gates.lock.json) with the new SHA-256 (`sha256sum config/gates.json`), `approvedBy: "KN"`, `approvedDate`, and matching `changelogRef`.
3. Add a matching release entry in [`ChangelogComponent`](../coldeye-web/src/app/features/changelog/changelog.component.ts).

Python [`ColdEyeConfig`](../coldeye_project/coldeye/config.py) and Angular [`APPROVED_GATES`](../coldeye-web/src/app/core/config/approved-gates.ts) automatically inherit `config/gates.json`.

## 4. Second-Source Spot Check

For the decision-relevant set (all 4–5★ winners & near-misses listed in `data/second_source/YYYY-MM-DD.json`), cross-check `price` (±1%), `eps` (±5%), and `dps` (±3%) against Bursa Malaysia announcements / quarterly reports / a second quote source before releasing major data revisions.

## 5. Deploy Checklist

Every publish command prints:

```text
Version: vYYYYMMDD-HHMM (differs from live)
Snapshot: date/time, source, universe size
Audit report: data/audit/YYYY-MM-DD.md, findings count by rule
Diff vs live: stocks whose stars/valuation changed, fields changed >1%
Gate config hash: unchanged / changed with approval reference
Seed defaults: capital/cash/holdings all zero or user-entered
Changelog entry: drafted, stating data/gate changes explicitly
```

## 6. Independent Read-Only Reviewer Prompt

Run this prompt in a separate, read-only session/agent that did **not** write the release changes:

```text
You are auditing, not fixing. Read data/raw/<latest>.json, config/gates.json,
the previous snapshot, and the audit report. Do not edit any file.
Report: (1) every field that changed vs previous snapshot without a price
change to explain it, (2) every gate/threshold that differs from
config/gates.json, (3) every displayed number you cannot trace to raw data
or an approved override, (4) any seeded/default money values.
If you find nothing, say what you checked, rule by rule.
```
