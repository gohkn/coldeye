"""Runtime helpers for Cold Eye FastAPI deployment (snapshot fallbacks & optional API key guard)."""

from __future__ import annotations

import hmac
import json
import os
from pathlib import Path
from typing import Any

from fastapi import Header, HTTPException

from coldeye.config import ColdEyeConfig, repo_root


def is_authorized(
    x_api_key: str | None = None,
    authorization: str | None = None,
) -> bool:
    """Return True when COLDEYE_API_KEY is unset or matches X-API-Key / Bearer token."""
    expected = os.environ.get("COLDEYE_API_KEY", "").strip()
    if not expected:
        return True

    candidate = (x_api_key or "").strip()
    if not candidate and authorization:
        parts = authorization.strip().split(" ", 1)
        if len(parts) == 2 and parts[0].lower() == "bearer":
            candidate = parts[1].strip()

    return bool(candidate) and hmac.compare_digest(candidate, expected)


def verify_optional_api_key(
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> None:
    """Enforce X-API-Key or Bearer token when COLDEYE_API_KEY env var is configured."""
    if not is_authorized(x_api_key=x_api_key, authorization=authorization):
        raise HTTPException(
            status_code=401,
            detail="Missing or invalid API key.",
            headers={"WWW-Authenticate": "Bearer"},
        )


def _find_json_file(filename: str, output_dir: Path | None = None) -> Path | None:
    candidates: list[Path] = []
    if output_dir is not None:
        candidates.append(output_dir / filename)
    candidates.extend(
        [
            repo_root() / "coldeye-web" / "public" / "data" / filename,
            Path(__file__).resolve().parent / "bundled_data" / filename,
        ]
    )
    for path in candidates:
        if path.is_file():
            return path
    return None


def load_snapshot_payload(cfg: ColdEyeConfig) -> dict[str, Any] | None:
    """Load audited static snapshot JSON from output_dir, web public assets, or bundled package data."""
    path = _find_json_file("coldeye_snapshot.json", cfg.output_dir)
    if path is None:
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def load_news_payload(cfg: ColdEyeConfig) -> dict[str, Any] | None:
    """Load exported consolidated news JSON as cold-start/offline fallback."""
    path = _find_json_file("coldeye_news.json", cfg.output_dir)
    if path is None:
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def snapshot_results_response(cfg: ColdEyeConfig, min_stars: int = 4) -> dict[str, Any] | None:
    """Build an /api/results-compatible payload from the audited snapshot JSON."""
    payload = load_snapshot_payload(cfg)
    if not payload or not isinstance(payload.get("stocks"), list):
        return None
    full_records = [r for r in payload["stocks"] if isinstance(r, dict)]
    winners = [
        r
        for r in full_records
        if int(r.get("stars") or 0) >= min_stars and bool(r.get("valuation_pass"))
    ]
    winners.sort(
        key=lambda r: (
            int(r.get("stars") or 0),
            float(r.get("dividend_yield") or 0.0),
        ),
        reverse=True,
    )
    return {
        "source": "snapshot",
        "snapshot_version": payload.get("snapshot_version"),
        "generated_at": payload.get("generated_at"),
        "full": full_records,
        "winners": winners,
        "total": len(full_records),
        "winners_count": len(winners),
    }


def find_snapshot_stock(cfg: ColdEyeConfig, normalized_ticker: str) -> dict[str, Any] | None:
    """Locate one normalized ticker from the audited snapshot JSON."""
    payload = load_snapshot_payload(cfg)
    if not payload or not isinstance(payload.get("stocks"), list):
        return None
    target = normalized_ticker.strip().upper()
    for row in payload["stocks"]:
        if isinstance(row, dict) and str(row.get("ticker", "")).upper() == target:
            return row
    return None
