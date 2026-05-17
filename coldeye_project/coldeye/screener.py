"""
Core screening engine — implements Cold Eye's Five-Star Stocks framework.

The Five Stars (五星级):
    ⭐ 1. Excellent Management        → proxy: ROE ≥ 10%
    ⭐ 2. Growing Business             → revenue & EPS CAGR
    ⭐ 3. Earnings Stability           → consecutive profitable years
    ⭐ 4. Financial Strength           → D/E ≤ 1.0, FCF > 0
    ⭐ 5. Enduring Demand / Scale      → proxy: market cap

Plus Cold Eye's valuation rules:
    • PER (本益比) ≤ 15
    • D/Y (周息率) ≥ 4%
    • Payout Ratio 40–80%
"""

from __future__ import annotations

import logging
import math
import time
from dataclasses import asdict, dataclass, field
from typing import Optional

import pandas as pd
import yfinance as yf

from coldeye.config import ColdEyeConfig

log = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────────────────
# Data model
# ─────────────────────────────────────────────────────────────────────────────


@dataclass
class ColdEyeMetrics:
    """All metrics + screening verdict for a single stock."""

    ticker: str
    name: Optional[str] = None
    sector: Optional[str] = None
    price: Optional[float] = None
    market_cap: Optional[float] = None

    # ⭐1 Management
    roe: Optional[float] = None

    # ⭐2 Growth
    revenue_cagr: Optional[float] = None
    eps_cagr: Optional[float] = None

    # ⭐3 Stability
    profitable_years: int = 0

    # ⭐4 Financial strength
    debt_to_equity: Optional[float] = None
    free_cash_flow: Optional[float] = None

    # Valuation
    per: Optional[float] = None
    dividend_yield: Optional[float] = None
    payout_ratio: Optional[float] = None

    # Scoring
    stars: int = 0
    star_breakdown: dict = field(default_factory=dict)
    valuation_pass: bool = False
    notes: str = ""


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────


def _safe_float(x) -> Optional[float]:
    """Cast to float, returning None for NaN/inf/invalid."""
    try:
        f = float(x)
        if math.isnan(f) or math.isinf(f):
            return None
        return f
    except (TypeError, ValueError):
        return None


def _normalize_yield(raw: Optional[float]) -> Optional[float]:
    """yfinance returns dividendYield as either decimal (0.045) or percent (4.5)."""
    if raw is None:
        return None
    return raw / 100.0 if raw > 1 else raw


def _normalize_de(raw: Optional[float]) -> Optional[float]:
    """yfinance reports debtToEquity as percent (75.3 means 0.753)."""
    if raw is None:
        return None
    return raw / 100.0 if raw > 5 else raw


def _cagr(start: Optional[float], end: Optional[float], years: int) -> Optional[float]:
    """Compound annual growth rate. Returns None on sign change / invalid input."""
    if start is None or end is None or years <= 0:
        return None
    if start <= 0 or end <= 0:
        return None
    try:
        return (end / start) ** (1 / years) - 1
    except (ValueError, ZeroDivisionError):
        return None


# ─────────────────────────────────────────────────────────────────────────────
# Data fetcher
# ─────────────────────────────────────────────────────────────────────────────


def fetch_metrics(ticker: str) -> ColdEyeMetrics:
    """Pull all required data for one ticker."""
    m = ColdEyeMetrics(ticker=ticker)
    try:
        tk = yf.Ticker(ticker)
        info = tk.info or {}

        m.name = info.get("longName") or info.get("shortName")
        m.sector = info.get("sector")
        m.price = _safe_float(
            info.get("currentPrice") or info.get("regularMarketPrice")
        )
        m.market_cap = _safe_float(info.get("marketCap"))
        m.roe = _safe_float(info.get("returnOnEquity"))
        m.debt_to_equity = _normalize_de(_safe_float(info.get("debtToEquity")))
        m.free_cash_flow = _safe_float(info.get("freeCashflow"))
        m.per = _safe_float(info.get("trailingPE"))
        m.dividend_yield = _normalize_yield(_safe_float(info.get("dividendYield")))
        m.payout_ratio = _safe_float(info.get("payoutRatio"))

        # Multi-year history for growth & stability
        try:
            income = tk.income_stmt
            if income is not None and not income.empty:
                # Revenue CAGR
                if "Total Revenue" in income.index:
                    rev = income.loc["Total Revenue"].dropna().sort_index()
                    if len(rev) >= 2:
                        m.revenue_cagr = _cagr(
                            _safe_float(rev.iloc[0]),
                            _safe_float(rev.iloc[-1]),
                            max(1, len(rev) - 1),
                        )

                # EPS history → Net Income / shares outstanding
                shares = _safe_float(info.get("sharesOutstanding"))
                if shares and "Net Income" in income.index:
                    ni = income.loc["Net Income"].dropna().sort_index()
                    if len(ni) >= 2:
                        eps_series = ni / shares
                        m.profitable_years = int((eps_series > 0).sum())
                        m.eps_cagr = _cagr(
                            _safe_float(eps_series.iloc[0]),
                            _safe_float(eps_series.iloc[-1]),
                            max(1, len(eps_series) - 1),
                        )
        except Exception as e:
            log.debug("history error for %s: %s", ticker, e)

    except Exception as e:
        log.warning("fetch failed for %s: %s", ticker, e)
        m.notes = f"fetch error: {e}"
    return m


# ─────────────────────────────────────────────────────────────────────────────
# Cold Eye scoring
# ─────────────────────────────────────────────────────────────────────────────


def evaluate(m: ColdEyeMetrics, cfg: ColdEyeConfig) -> ColdEyeMetrics:
    """Award up to 5 stars + a separate valuation_pass flag."""
    sb: dict[str, bool] = {}

    # ⭐1 Management (ROE proxy)
    sb["star1_management"] = m.roe is not None and m.roe >= cfg.min_roe

    # ⭐2 Growth (both revenue and EPS must grow)
    grew_rev = m.revenue_cagr is not None and m.revenue_cagr >= cfg.min_revenue_cagr
    grew_eps = m.eps_cagr is not None and m.eps_cagr >= cfg.min_eps_cagr
    sb["star2_growth"] = grew_rev and grew_eps

    # ⭐3 Earnings stability
    sb["star3_stability"] = m.profitable_years >= cfg.min_profitable_years

    # ⭐4 Financial strength
    de_ok = m.debt_to_equity is not None and m.debt_to_equity <= cfg.max_debt_to_equity
    fcf_ok = m.free_cash_flow is not None and m.free_cash_flow > cfg.min_free_cash_flow
    sb["star4_financial_strength"] = de_ok and fcf_ok

    # ⭐5 Scale / enduring demand
    sb["star5_scale"] = (
        m.market_cap is not None and m.market_cap >= cfg.min_market_cap_myr
    )

    m.star_breakdown = sb
    m.stars = sum(1 for v in sb.values() if v)

    # Cold Eye's valuation rules (separate from star score)
    per_ok = m.per is not None and 0 < m.per <= cfg.max_per
    yield_ok = (
        m.dividend_yield is not None
        and cfg.min_dividend_yield <= m.dividend_yield <= cfg.max_dividend_yield
    )
    payout_ok = (
        m.payout_ratio is not None
        and cfg.min_payout_ratio <= m.payout_ratio <= cfg.max_payout_ratio
    )
    m.valuation_pass = per_ok and yield_ok and payout_ok

    return m


# ─────────────────────────────────────────────────────────────────────────────
# Orchestration
# ─────────────────────────────────────────────────────────────────────────────


def _flatten(m: ColdEyeMetrics) -> dict:
    d = asdict(m)
    sb = d.pop("star_breakdown", {})
    for k, v in sb.items():
        d[k] = bool(v)
    return d


def screen(
    tickers: list[str],
    cfg: ColdEyeConfig | None = None,
    progress_callback=None,
) -> pd.DataFrame:
    """
    Fetch + evaluate every ticker. Returns full diagnostic DataFrame.

    Args:
        tickers: list of `.KL`-suffixed Bursa Malaysia tickers
        cfg: ColdEyeConfig (uses defaults if None)
        progress_callback: optional `fn(i, total, metrics) -> None`
    """
    cfg = cfg or ColdEyeConfig()
    rows = []
    total = len(tickers)

    for i, ticker in enumerate(tickers, 1):
        log.info("[%d/%d] %s", i, total, ticker)
        m = fetch_metrics(ticker)
        m = evaluate(m, cfg)
        rows.append(_flatten(m))

        if progress_callback:
            progress_callback(i, total, m)

        time.sleep(cfg.api_sleep_sec)

    return pd.DataFrame(rows)


def summarize(df: pd.DataFrame, min_stars: int = 4) -> pd.DataFrame:
    """Filter to 4+ star stocks that ALSO pass Cold Eye valuation rules."""
    if df.empty:
        return df
    winners = df[(df["stars"] >= min_stars) & (df["valuation_pass"])].copy()
    if winners.empty:
        return winners
    winners = winners.sort_values(
        ["stars", "dividend_yield"], ascending=[False, False]
    )
    display_cols = [
        "ticker",
        "name",
        "sector",
        "stars",
        "price",
        "market_cap",
        "per",
        "dividend_yield",
        "payout_ratio",
        "roe",
        "debt_to_equity",
        "free_cash_flow",
        "revenue_cagr",
        "eps_cagr",
        "profitable_years",
    ]
    display_cols = [c for c in display_cols if c in winners.columns]
    return winners[display_cols].reset_index(drop=True)
