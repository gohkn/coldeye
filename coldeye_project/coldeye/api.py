"""
FastAPI HTTP bridge for the Cold Eye Screener.

Exposes the existing Python screening engine (`coldeye.screener` & `coldeye.config`)
over JSON endpoints so the Angular web application can trigger screens, inspect
individual Bursa Malaysia tickers, and read CSV results from `./data/`.
"""

from __future__ import annotations

import ast
import math
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from coldeye import __version__
from coldeye.config import DEFAULT_TICKERS, ColdEyeConfig
from coldeye.news import (
    DEFAULT_WATCH_ONLY_TICKERS,
    fetch_consolidated_news,
    official_links_for_ticker,
)
from coldeye.screener import (
    ColdEyeMetrics,
    evaluate,
    fetch_metrics,
    fetch_price_history,
    screen,
    summarize,
)

COLD_EYE_QUOTES: list[dict[str, str]] = [
    {
        "zh": "反向 + 成长 + 时间 = 财富",
        "en": "Contrarian + Growth + Time = Wealth",
        "tag": "Equation",
    },
    {
        "zh": "投资者把注意力集中在 EPS 上，永远错不了。",
        "en": "Investors who focus on EPS can never go wrong.",
        "tag": "Earnings",
    },
    {
        "zh": "价值是本，价格是末，多数人失败在舍本逐末。",
        "en": "Value is the root, price is the branch; most fail by chasing the branch.",
        "tag": "Valuation",
    },
    {
        "zh": "股票投资的第一个原则是『不亏本』。",
        "en": "The first rule of stock investing is: do not lose capital.",
        "tag": "Risk",
    },
    {
        "zh": "五星级股票如根深巨树，即使干旱，亦不枯死。",
        "en": "Five-star stocks are like deep-rooted giant trees; even in drought, they do not wither.",
        "tag": "Quality",
    },
    {
        "zh": "股市赚钱不靠『炒』。",
        "en": "Making money in the stock market does not come from speculation.",
        "tag": "Discipline",
    },
    {
        "zh": "越勤劳，做得越多，收获往往越少。",
        "en": "The busier you trade, the less you often harvest.",
        "tag": "Patience",
    },
    {
        "zh": "领导人是否诚实可靠，永远是选股时首先要考虑的条件。",
        "en": "Whether leadership is honest and reliable is always the first criterion.",
        "tag": "Management",
    },
]

_LIST_FIELDS = {"data_warnings", "basis_notes", "raw_audit_notes", "price_history"}
_BOOL_FIELDS = {
    "valuation_pass",
    "data_sufficient",
    "star1_management",
    "star2_growth",
    "star3_stability",
    "star4_financial_strength",
    "star5_scale",
}


def _normalize_ticker(raw: str) -> str:
    clean = raw.strip().upper()
    return clean if clean.endswith(".KL") else f"{clean}.KL"


def _parse_list_value(v: Any) -> list[Any]:
    if isinstance(v, list):
        return v
    if v is None or (isinstance(v, float) and (math.isnan(v) or math.isinf(v))):
        return []
    if isinstance(v, str):
        text = v.strip()
        if not text:
            return []
        try:
            parsed = ast.literal_eval(text)
            if isinstance(parsed, list):
                return parsed
        except (ValueError, SyntaxError):
            return [text]
    return []


def _parse_bool_value(v: Any) -> bool | None:
    if isinstance(v, bool):
        return v
    if v is None or (isinstance(v, float) and (math.isnan(v) or math.isinf(v))):
        return None
    if isinstance(v, str):
        low = v.strip().lower()
        if low in {"true", "1", "yes"}:
            return True
        if low in {"false", "0", "no"}:
            return False
    return bool(v)


def _clean_value(v: Any, key: str | None = None) -> Any:
    if key in _LIST_FIELDS:
        return _parse_list_value(v)
    if key in _BOOL_FIELDS:
        return _parse_bool_value(v)
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    if isinstance(v, Path):
        return str(v)
    return v


def _clean_record(row: dict[str, Any]) -> dict[str, Any]:
    return {k: _clean_value(v, k) for k, v in row.items()}


def _metrics_to_dict(m: ColdEyeMetrics) -> dict[str, Any]:
    d = asdict(m)
    sb = d.pop("star_breakdown", {})
    for k, v in sb.items():
        d[k] = bool(v)
    return _clean_record(d)


class ScreenRequest(BaseModel):
    tickers: list[str] | None = None
    min_stars: int = Field(default=4, ge=0, le=5)
    no_valuation_filter: bool = False
    min_roe: float | None = None
    min_revenue_cagr: float | None = None
    min_eps_cagr: float | None = None
    max_per: float | None = None
    min_dividend_yield: float | None = None
    max_dividend_yield: float | None = None
    min_payout_ratio: float | None = None
    max_payout_ratio: float | None = None
    max_debt_to_equity: float | None = None
    max_price_to_nta: float | None = None
    min_market_cap_myr: float | None = None
    min_profitable_years: int | None = None


def create_app(config: ColdEyeConfig | None = None) -> FastAPI:
    from fastapi import Request
    from fastapi.responses import JSONResponse

    from coldeye.api_support import (
        find_snapshot_stock,
        is_authorized,
        load_news_payload,
        snapshot_results_response,
    )

    base_cfg = config or ColdEyeConfig.from_env()

    app = FastAPI(
        title="Cold Eye Screener API",
        description="Bursa Malaysia dividend stock screener built on Cold Eye's Five-Star framework.",
        version=__version__,
    )

    @app.middleware("http")
    async def api_key_guard(request: Request, call_next: Any) -> Any:
        path = request.url.path
        if (
            request.method != "OPTIONS"
            and path.startswith("/api/")
            and path != "/api/health"
            and not is_authorized(
                x_api_key=request.headers.get("x-api-key"),
                authorization=request.headers.get("authorization"),
            )
        ):
            return JSONResponse(
                status_code=401,
                content={"detail": "Missing or invalid API key."},
                headers={"WWW-Authenticate": "Bearer"},
            )
        return await call_next(request)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    @app.get("/api/config")
    def get_config() -> dict[str, Any]:
        return {
            "min_roe": base_cfg.min_roe,
            "min_revenue_cagr": base_cfg.min_revenue_cagr,
            "min_eps_cagr": base_cfg.min_eps_cagr,
            "min_profitable_years": base_cfg.min_profitable_years,
            "max_debt_to_equity": base_cfg.max_debt_to_equity,
            "min_free_cash_flow": base_cfg.min_free_cash_flow,
            "min_market_cap_myr": base_cfg.min_market_cap_myr,
            "max_per": base_cfg.max_per,
            "min_dividend_yield": base_cfg.min_dividend_yield,
            "max_dividend_yield": base_cfg.max_dividend_yield,
            "min_payout_ratio": base_cfg.min_payout_ratio,
            "max_payout_ratio": base_cfg.max_payout_ratio,
            "max_price_to_nta": base_cfg.max_price_to_nta,
            "tickers": base_cfg.tickers or DEFAULT_TICKERS,
            "output_dir": str(base_cfg.output_dir),
        }

    @app.get("/api/quotes")
    def get_quotes() -> list[dict[str, str]]:
        return COLD_EYE_QUOTES

    @app.get("/api/results")
    def get_results(min_stars: int = 4) -> dict[str, Any]:
        import pandas as pd

        full_path = base_cfg.output_dir / base_cfg.full_csv
        if not full_path.exists():
            snap = snapshot_results_response(base_cfg, min_stars=min_stars)
            if snap is not None:
                return snap
            return {
                "source": "none",
                "full": [],
                "winners": [],
                "total": 0,
                "winners_count": 0,
            }

        df = pd.read_csv(full_path)
        if "valuation_pass" in df.columns:
            df["valuation_pass"] = df["valuation_pass"].map(
                lambda x: bool(_parse_bool_value(x))
            )
        winners_df = summarize(df, min_stars=min_stars)
        full_records = [_clean_record(r) for r in df.to_dict(orient="records")]
        winner_records = [_clean_record(r) for r in winners_df.to_dict(orient="records")]
        return {
            "source": str(full_path),
            "full": full_records,
            "winners": winner_records,
            "total": len(full_records),
            "winners_count": len(winner_records),
        }

    @app.post("/api/screen")
    def run_screen(req: ScreenRequest) -> dict[str, Any]:
        overrides: dict[str, Any] = {}
        for field_name in (
            "min_roe",
            "min_revenue_cagr",
            "min_eps_cagr",
            "max_per",
            "min_dividend_yield",
            "max_dividend_yield",
            "min_payout_ratio",
            "max_payout_ratio",
            "max_debt_to_equity",
            "max_price_to_nta",
            "min_market_cap_myr",
            "min_profitable_years",
        ):
            val = getattr(req, field_name)
            if val is not None:
                overrides[field_name] = val

        cfg = ColdEyeConfig(**{**base_cfg.__dict__, **overrides})
        ticker_list = req.tickers if req.tickers else (cfg.tickers or DEFAULT_TICKERS)
        ticker_list = [_normalize_ticker(t) for t in ticker_list if t.strip()]

        df = screen(ticker_list, cfg)
        cfg.output_dir.mkdir(parents=True, exist_ok=True)
        full_path = cfg.output_dir / cfg.full_csv
        df.to_csv(full_path, index=False)

        if req.no_valuation_filter:
            winners_df = df[df["stars"] >= req.min_stars].sort_values(["stars"], ascending=False)
        else:
            winners_df = summarize(df, min_stars=req.min_stars)

        if not winners_df.empty:
            winners_df.to_csv(cfg.output_dir / cfg.winners_csv, index=False)

        full_records = [_clean_record(r) for r in df.to_dict(orient="records")]
        winner_records = [_clean_record(r) for r in winners_df.to_dict(orient="records")]
        return {
            "source": "live",
            "full": full_records,
            "winners": winner_records,
            "total": len(full_records),
            "winners_count": len(winner_records),
        }

    @app.get("/api/stocks/{ticker}")
    def get_stock(ticker: str) -> dict[str, Any]:
        normalized = _normalize_ticker(ticker)
        try:
            m = fetch_metrics(normalized)
            m = evaluate(m, base_cfg)
        except Exception:
            m = None
        if m is None or (not m.name and m.price is None):
            snap_row = find_snapshot_stock(base_cfg, normalized)
            if snap_row is not None:
                return snap_row
            raise HTTPException(status_code=404, detail=f"Could not fetch data for {normalized}")
        return _metrics_to_dict(m)

    @app.get("/api/stocks/{ticker}/history")
    def get_stock_history(ticker: str, period: str = "1y", interval: str = "1wk") -> dict[str, Any]:
        normalized = _normalize_ticker(ticker)
        try:
            points = fetch_price_history(normalized, period=period, interval=interval)
        except Exception:
            points = []
        if not points:
            snap_row = find_snapshot_stock(base_cfg, normalized)
            if snap_row and isinstance(snap_row.get("price_history"), list):
                points = list(snap_row["price_history"])
        return {"ticker": normalized, "period": period, "points": points}

    news_cache: dict[str, tuple[float, int, dict[str, Any]]] = {}
    news_ttl_sec = 900.0

    @app.get("/api/news")
    def get_consolidated_news(
        tickers: str | None = None,
        limit: int = 6,
        refresh: bool = False,
    ) -> dict[str, Any]:
        safe_limit = max(1, min(limit, 20))
        raw_list = (
            [t.strip() for t in tickers.split(",") if t.strip()]
            if tickers
            else [*DEFAULT_TICKERS[:8], *DEFAULT_WATCH_ONLY_TICKERS]
        )
        normalized: list[str] = []
        seen: set[str] = set()
        for raw_t in raw_list:
            nt = _normalize_ticker(raw_t)
            if nt and nt not in seen:
                seen.add(nt)
                normalized.append(nt)

        now = time.monotonic()
        stale: list[str] = []
        out_blocks: dict[str, dict[str, Any]] = {}
        for nt in normalized:
            cached = news_cache.get(nt)
            if not refresh and cached and (now - cached[0]) < news_ttl_sec and cached[1] >= safe_limit:
                block = cached[2]
                out_blocks[nt] = {**block, "items": list(block.get("items") or [])[:safe_limit]}
            else:
                stale.append(nt)

        if stale:
            try:
                fetched = fetch_consolidated_news(tickers=stale, limit_per_ticker=safe_limit)
                live_tickers = fetched.get("tickers") or {}
            except Exception:
                live_tickers = {}

            fallback_payload: dict[str, Any] | None = None
            stamp = time.monotonic()
            for nt in stale:
                block = live_tickers.get(nt)
                if not block or not block.get("items"):
                    if fallback_payload is None:
                        fallback_payload = load_news_payload(base_cfg) or {}
                    fb_block = (fallback_payload.get("tickers") or {}).get(nt)
                    if fb_block:
                        block = fb_block
                if block:
                    news_cache[nt] = (stamp, safe_limit, block)
                    out_blocks[nt] = {**block, "items": list(block.get("items") or [])[:safe_limit]}

        ordered = {
            nt: out_blocks.get(
                nt,
                {
                    "ticker": nt,
                    "code": nt.replace(".KL", ""),
                    "name": nt,
                    "links": official_links_for_ticker(nt),
                    "items": [],
                },
            )
            for nt in normalized
        }
        return {
            "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "source": "Yahoo Finance (yfinance) + Google News MY RSS + Bursa Malaysia Announcements",
            "sources_checked": ["yfinance", "google_news_rss", "bursa_announcement"],
            "ticker_count": len(ordered),
            "article_count": sum(len(b["items"]) for b in ordered.values()),
            "tickers": ordered,
        }

    return app


app = create_app()
