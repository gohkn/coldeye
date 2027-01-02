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
    name: str | None = None
    sector: str | None = None
    price: float | None = None
    market_cap: float | None = None

    # ⭐1 Management
    roe: float | None = None

    # ⭐2 Growth
    revenue_cagr: float | None = None
    eps_cagr: float | None = None

    # ⭐3 Stability
    profitable_years: int = 0

    # ⭐4 Financial strength
    debt_to_equity: float | None = None
    free_cash_flow: float | None = None

    # Valuation
    per: float | None = None
    dividend_yield: float | None = None
    payout_ratio: float | None = None
    nta_per_share: float | None = None
    price_to_nta: float | None = None

    # Scoring
    stars: int = 0
    star_breakdown: dict = field(default_factory=dict)
    valuation_pass: bool = False
    valuation_status: str = "fail"  # "pass" | "fail" | "insufficient"
    data_sufficient: bool = True
    data_warnings: list[str] = field(default_factory=list)
    basis_notes: list[str] = field(default_factory=list)
    raw_audit_notes: list[str] = field(default_factory=list)
    dividend_streak_years: int | None = None
    dps_cagr_5y: float | None = None
    data_period: str | None = None
    per_source: str | None = None
    payout_source: str | None = None
    notes: str = ""


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────


def _safe_float(x) -> float | None:
    """Cast to float, returning None for NaN/inf/invalid."""
    try:
        f = float(x)
        if math.isnan(f) or math.isinf(f):
            return None
        return f
    except (TypeError, ValueError):
        return None


def _normalize_yield(raw: float | None) -> float | None:
    """yfinance returns dividendYield as either decimal (0.045) or percent (4.5)."""
    if raw is None:
        return None
    return raw / 100.0 if raw > 1 else raw


def _normalize_de(raw: float | None) -> float | None:
    """yfinance reports debtToEquity as percent (75.3 means 0.753)."""
    if raw is None:
        return None
    return raw / 100.0 if raw > 5 else raw


def _cagr(start: float | None, end: float | None, years: int) -> float | None:
    """Compound annual growth rate. Returns None on sign change / invalid input."""
    if start is None or end is None or years <= 0:
        return None
    if start <= 0 or end <= 0:
        return None
    try:
        return (end / start) ** (1 / years) - 1
    except (ValueError, ZeroDivisionError):
        return None


def _first_latest(df: pd.DataFrame, keys: list[str]) -> float | None:
    """Return the most recent non-null value for the first matching row key."""
    if df is None or df.empty:
        return None
    for key in keys:
        if key in df.index:
            series = df.loc[key].dropna().sort_index()
            if not series.empty:
                return _safe_float(series.iloc[-1])
    return None


def _extract_balance_sheet_metrics(
    balance_sheet: pd.DataFrame | None,
    shares: float | None,
    price: float | None,
) -> tuple[float | None, float | None, float | None]:
    """Derive (debt_to_equity, nta_per_share, price_to_nta) from balance sheet."""
    if balance_sheet is None or balance_sheet.empty:
        return None, None, None

    equity = _first_latest(
        balance_sheet,
        ["Stockholders Equity", "Total Equity Gross Minority Interest", "Common Stock Equity"],
    )
    total_debt = _first_latest(balance_sheet, ["Total Debt", "Long Term Debt"])

    de_val: float | None = None
    if total_debt is not None and equity is not None and equity > 0:
        de_val = total_debt / equity

    nta_ps: float | None = None
    p_nta: float | None = None
    if equity is not None and shares is not None and shares > 0:
        goodwill = _first_latest(balance_sheet, ["Goodwill"]) or 0.0
        intangibles = _first_latest(balance_sheet, ["Other Intangible Assets", "Intangible Assets"]) or 0.0
        nta = equity - goodwill - intangibles
        if nta > 0:
            nta_ps = nta / shares
            if price is not None and price > 0:
                p_nta = price / nta_ps

    return de_val, nta_ps, p_nta


def _extract_cashflow_fcf(cashflow: pd.DataFrame | None) -> float | None:
    """Derive Free Cash Flow from cashflow statement when info['freeCashflow'] is missing."""
    if cashflow is None or cashflow.empty:
        return None
    direct_fcf = _first_latest(cashflow, ["Free Cash Flow"])
    if direct_fcf is not None:
        return direct_fcf
    op_cf = _first_latest(cashflow, ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"])
    capex = _first_latest(cashflow, ["Capital Expenditure"])
    if op_cf is not None and capex is not None:
        return op_cf - abs(capex)
    return None


def load_overrides(path) -> dict[str, dict]:
    """Load optional per-ticker metric overrides from YAML."""
    from pathlib import Path

    if not path:
        return {}
    p = Path(path)
    if not p.exists():
        return {}
    import yaml

    data = yaml.safe_load(p.read_text(encoding="utf-8")) or {}
    return {str(k).upper(): v for k, v in data.items() if isinstance(v, dict)}


def apply_overrides(m: ColdEyeMetrics, overrides: dict[str, dict]) -> ColdEyeMetrics:
    """Patch ColdEyeMetrics fields from an overrides dictionary."""
    ov = overrides.get(m.ticker.upper())
    if not ov:
        return m
    allowed = {
        "name",
        "sector",
        "price",
        "market_cap",
        "roe",
        "revenue_cagr",
        "eps_cagr",
        "profitable_years",
        "debt_to_equity",
        "free_cash_flow",
        "per",
        "dividend_yield",
        "payout_ratio",
        "nta_per_share",
        "price_to_nta",
        "valuation_status",
        "dividend_streak_years",
        "dps_cagr_5y",
        "data_period",
        "notes",
    }
    for k, v in ov.items():
        if k in allowed and v is not None:
            setattr(m, k, v)
    return m


# ─────────────────────────────────────────────────────────────────────────────
# Data fetcher
# ─────────────────────────────────────────────────────────────────────────────


def _format_epoch_date(ts) -> str | None:
    """Convert Unix epoch seconds from Yahoo info to YYYY-MM-DD."""
    val = _safe_float(ts)
    if val is None or val <= 0:
        return None
    from datetime import datetime, timezone

    try:
        return datetime.fromtimestamp(val, tz=timezone.utc).strftime("%Y-%m-%d")
    except (OverflowError, OSError, ValueError):
        return None


def _extract_dividend_quality(
    divs: pd.Series | None, current_year: int | None = None
) -> tuple[int, float | None]:
    """Compute uninterrupted dividend streak (completed years) and 5Y DPS CAGR."""
    if divs is None or divs.empty:
        return 0, None
    from datetime import datetime, timezone

    cur_yr = current_year or datetime.now(timezone.utc).year
    try:
        annual = divs.groupby(divs.index.year).sum()
        full_yrs = {
            int(y): float(v)
            for y, v in annual.items()
            if int(y) < cur_yr and _safe_float(v) is not None and float(v) > 0
        }
    except Exception:
        return 0, None

    if not full_yrs:
        return 0, None

    latest_yr = cur_yr - 1
    if full_yrs.get(latest_yr, 0) <= 0:
        # Handle fiscal lag where previous calendar year hasn't settled yet
        latest_yr = max(full_yrs.keys())
        if latest_yr < cur_yr - 2:
            return 0, None

    streak = 0
    yr = latest_yr
    while full_yrs.get(yr, 0) > 0:
        streak += 1
        yr -= 1

    dps_now = full_yrs.get(latest_yr)
    dps_5y = full_yrs.get(latest_yr - 5)
    cagr5 = _cagr(dps_5y, dps_now, 5)
    return streak, round(cagr5, 4) if cagr5 is not None else None


def _extract_cash_dividend_payout(
    income: pd.DataFrame | None, cashflow: pd.DataFrame | None
) -> float | None:
    """Compute FY cash payout ratio as abs(Cash Dividends Paid) / Net Income."""
    if income is None or income.empty or cashflow is None or cashflow.empty:
        return None
    net_inc = _first_latest(income, ["Net Income"])
    div_paid = _first_latest(
        cashflow, ["Cash Dividends Paid", "Common Stock Dividend Paid"]
    )
    if net_inc is None or net_inc <= 0 or div_paid is None:
        return None
    return abs(div_paid) / net_inc


def fetch_metrics(ticker: str) -> ColdEyeMetrics:
    """Pull all required data for one ticker, with balance sheet and cashflow fallbacks."""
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
        raw_per = _safe_float(info.get("trailingPE"))
        m.per = raw_per
        if raw_per is not None:
            m.per_source = "Yahoo trailingPE (TTM)"
        m.dividend_yield = _normalize_yield(_safe_float(info.get("dividendYield")))
        raw_payout = _safe_float(info.get("payoutRatio"))
        m.payout_ratio = raw_payout
        if raw_payout is not None:
            m.payout_source = "Yahoo payoutRatio (TTM)"

        shares = _safe_float(info.get("sharesOutstanding"))
        raw_eps = _safe_float(info.get("trailingEps"))
        ttm_dps = _safe_float(
            info.get("trailingAnnualDividendRate") or info.get("dividendRate")
        )

        fy_label: str | None = _format_epoch_date(info.get("lastFiscalYearEnd"))
        mrq_label: str | None = _format_epoch_date(info.get("mostRecentQuarter"))
        latest_fy_eps: float | None = None
        income: pd.DataFrame | None = None

        # Multi-year history for growth & stability
        try:
            income = tk.income_stmt
            if income is not None and not income.empty:
                try:
                    cols_sorted = sorted(income.columns)
                    if cols_sorted:
                        col_date = str(cols_sorted[-1])[:10]
                        if len(col_date) == 10:
                            fy_label = col_date
                except Exception:
                    pass

                for rev_key in ("Total Revenue", "Operating Revenue", "Net Interest Income"):
                    if rev_key in income.index:
                        rev = income.loc[rev_key].dropna().sort_index()
                        if len(rev) >= 2:
                            m.revenue_cagr = _cagr(
                                _safe_float(rev.iloc[0]),
                                _safe_float(rev.iloc[-1]),
                                max(1, len(rev) - 1),
                            )
                            if m.revenue_cagr is not None:
                                break

                latest_fy_eps = _first_latest(income, ["Basic EPS", "Diluted EPS"])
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
                    if latest_fy_eps is None and not ni.empty:
                        ni_latest = _safe_float(ni.iloc[-1])
                        if ni_latest is not None and shares > 0:
                            latest_fy_eps = ni_latest / shares
        except Exception as e:
            log.debug("history error for %s: %s", ticker, e)

        period_parts = []
        if fy_label:
            period_parts.append(f"FY {fy_label}")
        if mrq_label:
            period_parts.append(f"MRQ {mrq_label}")
        if period_parts:
            m.data_period = " · ".join(period_parts)

        # Dividend streak & 5Y DPS CAGR from multi-year cash dividends
        try:
            streak, dps_cagr5 = _extract_dividend_quality(tk.dividends)
            m.dividend_streak_years = streak
            m.dps_cagr_5y = dps_cagr5
        except Exception as e:
            log.debug("dividend history error for %s: %s", ticker, e)

        # PER sanity recovery: fix Yahoo trailingPE when trailingEps unit/split is broken
        # (e.g., 2488.KL Yahoo trailingEps=12.78 -> PER=0.36x vs FY Basic EPS=0.493 -> PER=9.31x)
        if m.price is not None and m.price > 0 and latest_fy_eps is not None and latest_fy_eps > 0:
            fy_per = m.price / latest_fy_eps
            per_is_anomalous = raw_per is None or raw_per < 1.5 or raw_per > 100.0
            eps_mismatch = raw_eps is not None and raw_eps > 0 and max(raw_eps / latest_fy_eps, latest_fy_eps / raw_eps) > 2.5
            if (per_is_anomalous and 1.5 <= fy_per <= 100.0) and (raw_per is None or eps_mismatch or raw_per < 1.5):
                m.per = round(fy_per, 4)
                old_txt = f"{raw_per:.2f}x" if raw_per is not None else "missing"
                m.per_source = "FY Basic EPS (sanity fallback)"
                m.raw_audit_notes.append(
                    f"PER switched from Yahoo trailingPE ({old_txt}) to FY Basic EPS ({fy_per:.2f}x)"
                )

        # Balance sheet fallback (D/E & NTA)
        try:
            bs = tk.balance_sheet
            bs_de, nta_ps, p_nta = _extract_balance_sheet_metrics(bs, shares, m.price)
            if m.debt_to_equity is None and bs_de is not None:
                m.debt_to_equity = bs_de
            m.nta_per_share = nta_ps
            m.price_to_nta = p_nta
        except Exception as e:
            log.debug("balance sheet error for %s: %s", ticker, e)

        # Cashflow extraction (FCF + FY Cash Dividend Payout cross-check)
        cf: pd.DataFrame | None = None
        try:
            cf = tk.cashflow
            if m.free_cash_flow is None:
                m.free_cash_flow = _extract_cashflow_fcf(cf)
        except Exception as e:
            log.debug("cashflow error for %s: %s", ticker, e)

        # Payout reconciliation: replace anomalous Yahoo payoutRatio when BOTH TTM DPS/EPS
        # and FY Cash Dividends/Net Income agree within 15pp and disagree >20pp with Yahoo
        cash_pr = _extract_cash_dividend_payout(income, cf)
        ref_eps = (
            raw_eps
            if (raw_eps is not None and raw_eps > 0 and (raw_per is None or raw_per >= 1.5))
            else latest_fy_eps
        )
        ttm_pr = (ttm_dps / ref_eps) if (ttm_dps is not None and ttm_dps > 0 and ref_eps is not None and ref_eps > 0) else None
        if (
            raw_payout is not None
            and cash_pr is not None
            and ttm_pr is not None
            and abs(raw_payout - cash_pr) > 0.20
            and abs(raw_payout - ttm_pr) > 0.20
            and abs(ttm_pr - cash_pr) <= 0.15
        ):
            m.payout_ratio = round(ttm_pr, 4)
            m.payout_source = "Reconciled TTM DPS/EPS"
            m.raw_audit_notes.append(
                f"Payout reconciled to {ttm_pr:.1%} (Yahoo payoutRatio {raw_payout:.1%} vs Cash Div/NI {cash_pr:.1%})"
            )

    except Exception as e:
        log.warning("fetch failed for %s: %s", ticker, e)
        m.notes = f"fetch error: {e}"
    return m


def fetch_price_history(
    ticker: str, period: str = "1y", interval: str = "1wk"
) -> list[dict[str, float | str]]:
    """Fetch compact OHLC close history via free yfinance endpoint."""
    try:
        tk = yf.Ticker(ticker)
        hist = tk.history(period=period, interval=interval)
        if hist is None or hist.empty or "Close" not in hist.columns:
            return []
        points: list[dict[str, float | str]] = []
        for idx, close_val in hist["Close"].dropna().items():
            val = _safe_float(close_val)
            if val is not None:
                date_str = idx.strftime("%Y-%m-%d") if hasattr(idx, "strftime") else str(idx)[:10]
                points.append({"date": date_str, "close": round(val, 4)})
        return points
    except Exception as e:
        log.debug("history fetch failed for %s: %s", ticker, e)
        return []


# ─────────────────────────────────────────────────────────────────────────────
# Cold Eye scoring
# ─────────────────────────────────────────────────────────────────────────────


def evaluate(m: ColdEyeMetrics, cfg: ColdEyeConfig) -> ColdEyeMetrics:
    """Award up to 5 stars + a separate valuation_pass flag."""
    sb: dict[str, bool] = {}

    # ⭐1 Management (ROE proxy — compare at 2dp display precision so 9.999% -> 10.00% passes >= 10.00%)
    sb["star1_management"] = m.roe is not None and round(m.roe, 4) >= round(cfg.min_roe, 4)

    # ⭐2 Growth (both revenue and EPS must grow)
    grew_rev = m.revenue_cagr is not None and round(m.revenue_cagr, 4) >= round(cfg.min_revenue_cagr, 4)
    grew_eps = m.eps_cagr is not None and round(m.eps_cagr, 4) >= round(cfg.min_eps_cagr, 4)
    sb["star2_growth"] = grew_rev and grew_eps

    # ⭐3 Earnings stability
    sb["star3_stability"] = m.profitable_years >= cfg.min_profitable_years

    # ⭐4 Financial strength (banks & REITs exempt from FCF > 0; D/E excludes bank customer deposits)
    if m.sector in ("Financial Services", "Real Estate"):
        de_ok = (
            round(m.debt_to_equity, 2) <= round(cfg.max_debt_to_equity, 2)
            if m.debt_to_equity is not None
            else (m.roe is not None and round(m.roe, 4) >= round(cfg.min_roe, 4))
        )
        sb["star4_financial_strength"] = de_ok
        if "FCF N/A" not in m.notes:
            m.notes = (m.notes + "; " if m.notes else "") + f"{m.sector}: FCF N/A (exempt); D/E ex-deposits"
    else:
        de_ok = m.debt_to_equity is not None and round(m.debt_to_equity, 2) <= round(cfg.max_debt_to_equity, 2)
        fcf_ok = m.free_cash_flow is not None and m.free_cash_flow > cfg.min_free_cash_flow
        sb["star4_financial_strength"] = de_ok and fcf_ok

    # ⭐5 Scale / enduring demand
    sb["star5_scale"] = (
        m.market_cap is not None and m.market_cap >= cfg.min_market_cap_myr
    )

    m.star_breakdown = sb
    m.stars = sum(1 for v in sb.values() if v)

    # Cold Eye's valuation rules (separate from star score)
    has_val_data = (
        m.per is not None
        and m.dividend_yield is not None
        and m.payout_ratio is not None
    )
    per_ok = m.per is not None and 0 < round(m.per, 2) <= round(cfg.max_per, 2)
    yield_ok = (
        m.dividend_yield is not None
        and round(cfg.min_dividend_yield, 4) <= round(m.dividend_yield, 4) <= round(cfg.max_dividend_yield, 4)
    )
    payout_ok = (
        m.payout_ratio is not None
        and round(cfg.min_payout_ratio, 4) <= round(m.payout_ratio, 4) <= round(cfg.max_payout_ratio, 4)
    )
    p_nta_ok = m.price_to_nta is None or round(m.price_to_nta, 2) <= round(cfg.max_price_to_nta, 2)
    if not has_val_data:
        m.valuation_pass = False
        m.valuation_status = "insufficient"
    elif per_ok and yield_ok and payout_ok and p_nta_ok:
        m.valuation_pass = True
        m.valuation_status = "pass"
    else:
        m.valuation_pass = False
        m.valuation_status = "fail"

    is_bank_or_reit = m.sector in ("Financial Services", "Real Estate")
    has_core = (
        m.roe is not None
        and m.revenue_cagr is not None
        and m.eps_cagr is not None
        and m.market_cap is not None
    )
    has_strength = is_bank_or_reit or (
        m.debt_to_equity is not None and m.free_cash_flow is not None
    )
    m.data_sufficient = bool(has_val_data and has_core and has_strength)

    warnings: list[str] = []
    basis_notes: list[str] = []
    if m.per is not None and (m.per < 2.0 or m.per > 100.0):
        warnings.append(f"Extreme PER ({m.per:.2f}x) — verify earnings base")
    if (
        m.payout_ratio is not None
        and m.dividend_yield is not None
        and m.per is not None
        and m.per > 0
    ):
        implied_payout = m.dividend_yield * m.per
        gap = abs(m.payout_ratio - implied_payout)
        if gap > 0.10:
            warnings.append(
                f"Payout {m.payout_ratio:.1%} vs Yield×PER {implied_payout:.1%} (>10pp gap)"
            )
        elif gap > 0.05:
            basis_notes.append(
                f"Basis differs ({gap:.1%} gap): Stated TTM Payout {m.payout_ratio:.1%} vs Trailing Yield×PER {implied_payout:.1%}"
            )
    if m.dividend_yield is not None and m.dividend_yield > 0.07:
        warnings.append(f"High trailing yield ({m.dividend_yield:.1%}) — verify sustainability")
    m.data_warnings = warnings
    m.basis_notes = basis_notes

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
    from pathlib import Path

    cfg = cfg or ColdEyeConfig()
    overrides = load_overrides(cfg.overrides_file or Path("overrides.yaml"))
    rows = []
    total = len(tickers)

    for i, ticker in enumerate(tickers, 1):
        log.info("[%d/%d] %s", i, total, ticker)
        m = fetch_metrics(ticker)
        m = apply_overrides(m, overrides)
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
    val_mask = df["valuation_pass"].fillna(False).astype(bool)
    winners = df[(df["stars"] >= min_stars) & val_mask].copy()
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
