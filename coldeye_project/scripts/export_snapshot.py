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


def main() -> None:
    cfg = ColdEyeConfig.from_env()
    df = screen(DEFAULT_TICKERS, cfg)
    records = [{k: _clean(v) for k, v in row.items()} for row in df.to_dict(orient="records")]
    for rec in records:
        rec["price_history"] = fetch_price_history(rec["ticker"], period="1y", interval="1wk")

    now_utc = datetime.now(timezone.utc)
    payload = {
        "generated_at": now_utc.isoformat(),
        "snapshot_version": now_utc.strftime("%Y%m%d-%H%M"),
        "source_name": "Yahoo Finance (yfinance)",
        "universe_size": len(records),
        "stocks": records,
    }
    out_path = Path(__file__).resolve().parents[2] / "coldeye-web" / "public" / "data" / "coldeye_snapshot.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Wrote {len(records)} records to {out_path}")


if __name__ == "__main__":
    main()
