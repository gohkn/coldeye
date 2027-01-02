"""Three-stage snapshot export orchestrator: Fetch Raw -> Review/Audit -> Publish."""

from __future__ import annotations

import sys

from coldeye.audit import (
    _build_track_record,
    audit_snapshot,
    fetch_raw_snapshot,
    publish_snapshot,
)
from coldeye.config import DEFAULT_TICKERS, ColdEyeConfig, repo_root


def build_snapshot_payload(records: list[dict], prior_payload: dict | None = None, now_utc=None) -> dict:
    """Compatibility helper preserving prior track-record baseline and changelog history."""
    from datetime import datetime, timezone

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
    return {
        "generated_at": now.isoformat(),
        "snapshot_version": snapshot_version,
        "source_name": "Yahoo Finance (yfinance)",
        "universe_size": len(records),
        "universe_policy": prior.get("universe_policy")
        or "Validated 52-stock Bursa Malaysia large & mid-cap core (excludes unverified small/micro caps and unfiltered 986-stock split/unit noise).",
        "track_record": _build_track_record(records, prior.get("track_record")),
        "changelog": [new_entry, *prior_changelog],
        "stocks": records,
    }


def main() -> None:
    root = repo_root()
    cfg = ColdEyeConfig.from_env()
    tickers = cfg.tickers or DEFAULT_TICKERS

    # Step 1: Fetch untouched raw values + provenance
    raw_path = fetch_raw_snapshot(tickers=tickers, sleep_sec=cfg.api_sleep_sec)
    print(f"[1/3 Fetch] Raw snapshot saved to {raw_path}")

    # Step 2: Review rules 1-10 + generate audit report
    audit_res = audit_snapshot(raw_path=raw_path)
    print(f"[2/3 Review] Audit report written to {audit_res.report_path}")
    if audit_res.blocking_failed:
        print("BLOCKED: Gate hash or Seed integrity failed.", file=sys.stderr)
        sys.exit(1)

    # Step 3: Publish using approved gates.json + overrides.json
    out_path = root / "coldeye-web" / "public" / "data" / "coldeye_snapshot.json"
    published_path, checklist = publish_snapshot(
        raw_path=raw_path,
        audit_report_path=audit_res.report_path,
        out_snapshot_path=out_path,
        changelog_summary=f"Audited weekly refresh ({raw_path.stem}) via Fetch -> Audit -> Publish pipeline.",
    )
    print(f"[3/3 Publish] Published snapshot to {published_path}\n")
    print(checklist)

    # Step 4: Refresh static news bundle for planned buys, portfolio candidates, and watchlist
    from coldeye.news import export_news_snapshot

    news_path = export_news_snapshot()
    print(f"[News] Consolidated news bundle saved to {news_path}")


if __name__ == "__main__":
    main()

