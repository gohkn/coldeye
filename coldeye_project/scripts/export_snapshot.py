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


def _build_track_record(records: list[dict]) -> list[dict]:
    winners = [
        r for r in records if (r.get("stars") or 0) >= 4 and bool(r.get("valuation_pass"))
    ]
    winners.sort(key=lambda r: (-(r.get("stars") or 0), -(r.get("dividend_yield") or 0.0)))
    return [
        {
            "ticker": r["ticker"],
            "name": r.get("name"),
            "stars": r.get("stars"),
            "baseline_date": "2027-01-01",
            "baseline_price": round(float(r["price"]), 2) if r.get("price") is not None else None,
            "current_price": round(float(r["price"]), 2) if r.get("price") is not None else None,
            "dividend_yield": r.get("dividend_yield"),
            "per": r.get("per"),
        }
        for r in winners
    ]


def main() -> None:
    cfg = ColdEyeConfig.from_env()
    df = screen(DEFAULT_TICKERS, cfg)
    records = [{k: _clean(v) for k, v in row.items()} for row in df.to_dict(orient="records")]
    for rec in records:
        rec["price_history"] = fetch_price_history(rec["ticker"], period="1y", interval="1wk")

    now_utc = datetime.now(timezone.utc)
    snapshot_version = now_utc.strftime("%Y%m%d-%H%M")
    payload = {
        "generated_at": now_utc.isoformat(),
        "snapshot_version": snapshot_version,
        "source_name": "Yahoo Finance (yfinance)",
        "universe_size": len(records),
        "universe_policy": "Validated 52-stock Bursa Malaysia large & mid-cap core (excludes unverified small/micro caps and unfiltered 986-stock split/unit noise).",
        "track_record": _build_track_record(records),
        "changelog": [
            {
                "version": snapshot_version,
                "date": now_utc.strftime("%Y-%m-%d %H:%M UTC"),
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
        ],
        "stocks": records,
    }
    out_path = Path(__file__).resolve().parents[2] / "coldeye-web" / "public" / "data" / "coldeye_snapshot.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Wrote {len(records)} records to {out_path}")


if __name__ == "__main__":
    main()

