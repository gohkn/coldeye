"""Unit tests for the FastAPI HTTP bridge (`coldeye.api`)."""

from __future__ import annotations

import pandas as pd

from coldeye.api import create_app
from coldeye.config import ColdEyeConfig


def _route_endpoints(app):
    return {route.path: route.endpoint for route in app.routes if hasattr(route, "endpoint")}


def test_health_and_config(tmp_path):
    cfg = ColdEyeConfig(output_dir=tmp_path)
    endpoints = _route_endpoints(create_app(cfg))

    health = endpoints["/api/health"]()
    assert health["status"] == "ok"

    cfg_res = endpoints["/api/config"]()
    assert cfg_res["min_roe"] == 0.10
    assert len(cfg_res["tickers"]) > 0


def test_quotes_and_empty_results(tmp_path):
    cfg = ColdEyeConfig(output_dir=tmp_path)
    endpoints = _route_endpoints(create_app(cfg))

    quotes = endpoints["/api/quotes"]()
    assert len(quotes) >= 5

    results = endpoints["/api/results"](min_stars=4)
    assert results["source"] == "none"
    assert results["total"] == 0


def test_results_from_csv(tmp_path):
    cfg = ColdEyeConfig(output_dir=tmp_path)
    df = pd.DataFrame(
        [
            {
                "ticker": "1295.KL",
                "name": "Public Bank Berhad",
                "sector": "Financial Services",
                "price": 4.5,
                "market_cap": 8e10,
                "roe": 0.12,
                "revenue_cagr": 0.05,
                "eps_cagr": 0.06,
                "profitable_years": 4,
                "debt_to_equity": 0.4,
                "free_cash_flow": 5e9,
                "per": 12.0,
                "dividend_yield": 0.048,
                "payout_ratio": 0.55,
                "stars": 5,
                "valuation_pass": True,
                "data_warnings": [],
            },
            {
                "ticker": "3026.KL",
                "name": "Dutch Lady",
                "sector": "Consumer Defensive",
                "price": 30.0,
                "market_cap": 1.9e9,
                "roe": 0.20,
                "revenue_cagr": 0.04,
                "eps_cagr": 0.04,
                "profitable_years": 4,
                "debt_to_equity": 0.2,
                "free_cash_flow": 1e8,
                "per": 14.6,
                "dividend_yield": 0.027,
                "payout_ratio": 0.27,
                "stars": 4,
                "valuation_pass": False,
                "data_warnings": ["Payout 27.0% vs Yield×PER 39.4% (>10pp gap)"],
            },
        ]
    )
    df.to_csv(tmp_path / cfg.full_csv, index=False)

    endpoints = _route_endpoints(create_app(cfg))
    body = endpoints["/api/results"](min_stars=4)
    assert body["total"] == 2
    assert body["winners_count"] == 1
    assert body["winners"][0]["ticker"] == "1295.KL"
    assert body["full"][0]["data_warnings"] == []
    assert isinstance(body["full"][0]["valuation_pass"], bool)
    assert body["full"][1]["data_warnings"] == ["Payout 27.0% vs Yield×PER 39.4% (>10pp gap)"]


def test_stock_history_endpoint(tmp_path, monkeypatch):
    cfg = ColdEyeConfig(output_dir=tmp_path)
    monkeypatch.setattr(
        "coldeye.api.fetch_price_history",
        lambda ticker, period="1y", interval="1wk": [
            {"date": "2026-01-01", "close": 4.4},
            {"date": "2026-06-01", "close": 4.6},
        ],
    )
    endpoints = _route_endpoints(create_app(cfg))
    res = endpoints["/api/stocks/{ticker}/history"](" 1295.kl ")
    assert res["ticker"] == "1295.KL"
    assert len(res["points"]) == 2


