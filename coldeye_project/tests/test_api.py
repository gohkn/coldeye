"""Tests for FastAPI HTTP bridge Cloud Run hardening and fallback behavior."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import coldeye.api as api_mod
from coldeye.api import create_app
from coldeye.config import ColdEyeConfig
from coldeye.screener import ColdEyeMetrics


def _call_asgi(
    app: Any,
    method: str,
    target: str,
    headers: dict[str, str] | None = None,
) -> tuple[int, dict[str, str], Any]:
    """Invoke an ASGI app synchronously without external httpx/httpx2 test deps."""
    parts = urlsplit(target)
    path = parts.path
    raw_qs = parts.query
    hdr_list = [
        (k.lower().encode("latin-1"), v.encode("latin-1"))
        for k, v in (headers or {}).items()
    ]
    scope: dict[str, Any] = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method.upper(),
        "scheme": "http",
        "path": path,
        "raw_path": path.encode("latin-1"),
        "query_string": (raw_qs or "").encode("latin-1"),
        "headers": hdr_list,
        "client": ("127.0.0.1", 12345),
        "server": ("testserver", 80),
    }
    sent: list[dict[str, Any]] = []

    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: dict[str, Any]) -> None:
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    start = next(m for m in sent if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    resp_headers = {
        k.decode("latin-1"): v.decode("latin-1")
        for k, v in start.get("headers", [])
    }
    payload = json.loads(body.decode("utf-8")) if body else None
    return int(start["status"]), resp_headers, payload


def test_health_open_and_api_key_guard_enforced_when_configured(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setenv("COLDEYE_API_KEY", "test-secret-123")
    app = create_app(ColdEyeConfig(output_dir=tmp_path))

    status, _, health_json = _call_asgi(app, "GET", "/api/health")
    assert status == 200
    assert health_json["status"] == "ok"

    status, _, _ = _call_asgi(app, "GET", "/api/quotes")
    assert status == 401

    status, _, _ = _call_asgi(app, "GET", "/api/quotes", headers={"X-API-Key": "wrong"})
    assert status == 401

    status, _, quotes_json = _call_asgi(
        app, "GET", "/api/quotes", headers={"X-API-Key": "test-secret-123"}
    )
    assert status == 200
    assert len(quotes_json) > 0

    status, _, _ = _call_asgi(
        app, "GET", "/api/quotes", headers={"Authorization": "Bearer test-secret-123"}
    )
    assert status == 200


def test_results_falls_back_to_snapshot_when_no_csv(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.delenv("COLDEYE_API_KEY", raising=False)
    app = create_app(ColdEyeConfig(output_dir=tmp_path))

    status, _, payload = _call_asgi(app, "GET", "/api/results?min_stars=4")
    assert status == 200
    assert payload["source"] == "snapshot"
    assert payload["total"] >= 50
    assert payload["winners_count"] == 8

    by_ticker = {row["ticker"]: row for row in payload["full"]}
    assert "2488.KL" in by_ticker
    assert by_ticker["1295.KL"]["price"] == 4.67


def test_stock_and_history_fallback_to_snapshot_when_live_empty(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.delenv("COLDEYE_API_KEY", raising=False)
    monkeypatch.setattr(api_mod, "fetch_metrics", lambda ticker: ColdEyeMetrics(ticker=ticker))
    monkeypatch.setattr(api_mod, "fetch_price_history", lambda *args, **kwargs: [])

    app = create_app(ColdEyeConfig(output_dir=tmp_path))

    status, _, stock_json = _call_asgi(app, "GET", "/api/stocks/2488.KL")
    assert status == 200
    assert stock_json["ticker"] == "2488.KL"
    assert stock_json["stars"] == 5

    status, _, hist_json = _call_asgi(app, "GET", "/api/stocks/1295.KL/history")
    assert status == 200
    assert hist_json["ticker"] == "1295.KL"


def test_news_fallback_and_bursa_metadata(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.delenv("COLDEYE_API_KEY", raising=False)
    monkeypatch.setattr(
        api_mod,
        "fetch_consolidated_news",
        lambda **kwargs: {"tickers": {}},
    )

    app = create_app(ColdEyeConfig(output_dir=tmp_path))
    status, _, data = _call_asgi(app, "GET", "/api/news?tickers=1295.KL,0107.KL&limit=4")
    assert status == 200
    assert "bursa_announcement" in data["sources_checked"]
    assert "Bursa Malaysia Announcements" in data["source"]
    assert len(data["tickers"]["1295.KL"]["items"]) > 0
    assert len(data["tickers"]["0107.KL"]["items"]) > 0
