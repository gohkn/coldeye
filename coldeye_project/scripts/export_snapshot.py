"""Export full Cold Eye screening results to JSON for the static Angular site."""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path

from coldeye.config import DEFAULT_TICKERS, ColdEyeConfig
from coldeye.screener import fetch_price_history, screen


def _clean(val):
    if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
        return None
    return val


def _build_track_record(
    records: list[dict],
    prior_track_record: list[dict] | None = None,
) -> list[dict]:
    prior_by_ticker = {
        str(item["ticker"]).upper(): item
        for item in (prior_track_record or [])
        if isinstance(item, dict) and item.get("ticker")
    }
    by_ticker = {
        str(r["ticker"]).upper(): r
        for r in records
        if r.get("ticker")
    }

    # Preserve tracked baseline winners (even if price/yield shifted slightly) plus new winners
    ordered_tickers: list[str] = list(prior_by_ticker.keys())
    winners = [
        r for r in records if (r.get("stars") or 0) >= 4 and bool(r.get("valuation_pass"))
    ]
    winners.sort(key=lambda r: (-(r.get("stars") or 0), -(r.get("dividend_yield") or 0.0)))
    for w in winners:
        t = str(w["ticker"]).upper()
        if t not in prior_by_ticker:
            ordered_tickers.append(t)

    entries: list[dict] = []
    for t in ordered_tickers:
        prev = prior_by_ticker.get(t)
        cur = by_ticker.get(t)
        if not cur and not prev:
            continue
        baseline_date = (prev or {}).get("baseline_date") or "2027-01-01"
        baseline_price = (prev or {}).get("baseline_price")
        cur_price = round(float(cur["price"]), 2) if cur and cur.get("price") is not None else (prev or {}).get("current_price")
        if baseline_price is None:
            baseline_price = cur_price
        entries.append(
            {
                "ticker": (cur or prev)["ticker"],
                "name": (cur or {}).get("name") or (prev or {}).get("name"),
                "stars": (cur or {}).get("stars") if cur else (prev or {}).get("stars"),
                "baseline_date": baseline_date,
                "baseline_price": baseline_price,
                "current_price": cur_price,
                "dividend_yield": (cur or {}).get("dividend_yield") if cur else (prev or {}).get("dividend_yield"),
                "per": (cur or {}).get("per") if cur else (prev or {}).get("per"),
            }
        )
    return entries


def build_snapshot_payload(
    records: list[dict],
    prior_payload: dict | None = None,
    now_utc: datetime | None = None,
) -> dict:
    now = now_utc or datetime.now(timezone.utc)
    snapshot_version = now.strftime("%Y%m%d-%H%M")
    prior = prior_payload or {}

    prior_changelog = [
        entry
        for entry in (prior.get("changelog") or [])
        if isinstance(entry, dict) and entry.get("version") != snapshot_version
    ]
    new_entry = {
        "version": snapshot_version,
        "date": now.strftime("%Y-%m-%d %H:%M UTC"),
        "summary": "Scheduled KLSE snapshot refresh via Yahoo Finance (yfinance) preserving baseline track-record anchors and audit history.",
    }
    changelog = [new_entry, *prior_changelog] if prior_changelog else [
        new_entry,
        {
            "version": "20270102-0820",
            "date": "2027-01-02 08:20 UTC",
            "summary": "Documented deliberate 52-stock validated core (replacing unfiltered 986-stock experiment), separated rejected raw sources into audit details, added 5–10pp payout basis notes & winner track record.",
        },
        {
            "version": "20270102-0456",
            "date": "2027-01-02 04:56 UTC",
            "summary": "Added multi-year dividend streak & 5Y DPS CAGR, tightened Payout vs Yield×PER check to 10pp, fixed 2488.KL lookup & 2dp fail rounding.",
        },
        {
            "version": "20270101-1607",
            "date": "2027-01-01 16:07 UTC",
            "summary": "Reconciled Hong Leong (5819.KL) payoutRatio (79.9%→49.3%), fixed Alliance Bank (2488.KL) PER (0.36x→9.31x) & 10.00% ROE rounding boundary.",
        },
        {
            "version": "20270101-0410",
            "date": "2027-01-01 04:10 UTC",
            "summary": "Exempted Financials/REITs from FCF>0, added 52-stock verified large/mid-cap KLSE universe, P/NTA column, and Stressed PER modal math.",
        },
    ]

    return {
        "generated_at": now.isoformat(),
        "snapshot_version": snapshot_version,
        "source_name": "Yahoo Finance (yfinance)",
        "universe_size": len(records),
        "universe_policy": prior.get("universe_policy")
        or "Validated 52-stock Bursa Malaysia large & mid-cap core (excludes unverified small/micro caps and unfiltered 986-stock split/unit noise).",
        "track_record": _build_track_record(records, prior.get("track_record")),
        "changelog": changelog,
        "stocks": records,
    }


def main() -> None:
    out_path = Path(__file__).resolve().parents[2] / "coldeye-web" / "public" / "data" / "coldeye_snapshot.json"
    prior_payload: dict | None = None
    if out_path.exists():
        try:
            prior_payload = json.loads(out_path.read_text(encoding="utf-8"))
        except Exception:
            prior_payload = None

    cfg = ColdEyeConfig.from_env()
    df = screen(DEFAULT_TICKERS, cfg)
    records = [{k: _clean(v) for k, v in row.items()} for row in df.to_dict(orient="records")]
    for rec in records:
        rec["price_history"] = fetch_price_history(rec["ticker"], period="1y", interval="1wk")

    payload = build_snapshot_payload(records, prior_payload=prior_payload)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Wrote {len(records)} records to {out_path}")


if __name__ == "__main__":
    main()

