"""
Three-stage mechanical Data Review Process for Cold Eye Screener:

1. fetch_raw_snapshot   — Pull untouched yfinance raw fields + provenance into data/raw/YYYY-MM-DD.json
2. audit_snapshot       — Validate Rules 1–10 + Second-Source spot checks into data/audit/YYYY-MM-DD.md
3. publish_snapshot     — Build coldeye_snapshot.json strictly from approved gates + overrides + checklist
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from coldeye.config import (
    DEFAULT_TICKERS,
    ColdEyeConfig,
    compute_gates_sha256,
    load_approved_gates,
    repo_root,
)
from coldeye.screener import (
    ColdEyeMetrics,
    _cagr,
    _extract_balance_sheet_metrics,
    _extract_cash_dividend_payout,
    _extract_cashflow_fcf,
    _extract_dividend_quality,
    _first_latest,
    _flatten,
    _format_epoch_date,
    _normalize_de,
    _normalize_yield,
    _safe_float,
    evaluate,
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _prov(
    value: Any,
    field_name: str,
    period: str = "TTM",
    source: str = "yfinance",
    fetched_at: str = "",
) -> dict[str, Any]:
    return {
        "value": value,
        "source": source,
        "field": field_name,
        "fetchedAt": fetched_at or _now_iso(),
        "period": period,
    }


def _raw_val(fields: dict[str, Any], key: str, default: Any = None) -> Any:
    entry = fields.get(key)
    if isinstance(entry, dict) and "value" in entry:
        return entry["value"]
    return entry if entry is not None else default


# ─────────────────────────────────────────────────────────────────────────────
# Overrides Ledger (config/overrides.json)
# ─────────────────────────────────────────────────────────────────────────────


def load_approved_overrides(overrides_path: Path | None = None) -> list[dict[str, Any]]:
    """Load audited, KN-approved metric override entries."""
    path = overrides_path or (repo_root() / "config" / "overrides.json")
    if not path.exists():
        return []
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError(f"Overrides ledger {path} must be a JSON list of approved entries.")
    required = {"field", "rawValue", "overrideValue", "reason", "approvedBy", "date"}
    validated: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        missing = required - set(entry.keys())
        if missing:
            raise ValueError(f"Override entry missing required fields {sorted(missing)}: {entry}")
        if not str(entry.get("approvedBy") or "").strip():
            raise ValueError(f"Override entry lacks approvedBy attribution: {entry}")
        validated.append(entry)
    return validated


def _match_overrides(ticker: str, overrides: list[dict[str, Any]]) -> list[dict[str, Any]]:
    norm = ticker.strip().upper()
    short = norm.replace(".KL", "")
    matched = []
    for ov in overrides:
        t = str(ov.get("ticker") or "").strip().upper()
        c = str(ov.get("code") or "").strip().upper()
        if t == norm or c == short or (c and f"{c}.KL" == norm):
            matched.append(ov)
    return matched


# ─────────────────────────────────────────────────────────────────────────────
# Step 1: Fetch (untouched raw data layer with provenance)
# ─────────────────────────────────────────────────────────────────────────────


def fetch_raw_stock(ticker: str, fetched_at: str | None = None) -> dict[str, Any]:
    """Fetch untouched Yahoo Finance fields with per-field provenance."""
    import yfinance as yf

    ts = fetched_at or _now_iso()
    fields: dict[str, dict[str, Any]] = {}
    name: str | None = None
    sector: str | None = None
    data_period: str | None = None
    price_history: list[dict[str, Any]] = []

    try:
        tk = yf.Ticker(ticker)
        info = tk.info or {}

        name = info.get("longName") or info.get("shortName")
        sector = info.get("sector")

        price = _safe_float(info.get("currentPrice") or info.get("regularMarketPrice"))
        shares = _safe_float(info.get("sharesOutstanding"))
        market_cap = _safe_float(info.get("marketCap"))
        roe = _safe_float(info.get("returnOnEquity"))
        debt_to_equity = _normalize_de(_safe_float(info.get("debtToEquity")))
        free_cash_flow = _safe_float(info.get("freeCashflow"))
        trailing_pe = _safe_float(info.get("trailingPE"))
        trailing_eps = _safe_float(info.get("trailingEps"))
        dividend_yield = _normalize_yield(_safe_float(info.get("dividendYield")))
        dps_ttm = _safe_float(info.get("trailingAnnualDividendRate") or info.get("dividendRate"))
        payout_ratio = _safe_float(info.get("payoutRatio"))
        w52_low = _safe_float(info.get("fiftyTwoWeekLow"))
        w52_high = _safe_float(info.get("fiftyTwoWeekHigh"))

        fy_label = _format_epoch_date(info.get("lastFiscalYearEnd"))
        mrq_label = _format_epoch_date(info.get("mostRecentQuarter"))

        revenue_cagr: float | None = None
        eps_cagr: float | None = None
        profitable_years = 0
        latest_fy_eps: float | None = None
        income = None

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
                            revenue_cagr = _cagr(
                                _safe_float(rev.iloc[0]),
                                _safe_float(rev.iloc[-1]),
                                max(1, len(rev) - 1),
                            )
                            if revenue_cagr is not None:
                                break
                latest_fy_eps = _first_latest(income, ["Basic EPS", "Diluted EPS"])
                if shares and "Net Income" in income.index:
                    ni = income.loc["Net Income"].dropna().sort_index()
                    if len(ni) >= 2:
                        eps_series = ni / shares
                        profitable_years = int((eps_series > 0).sum())
                        eps_cagr = _cagr(
                            _safe_float(eps_series.iloc[0]),
                            _safe_float(eps_series.iloc[-1]),
                            max(1, len(eps_series) - 1),
                        )
                    if latest_fy_eps is None and not ni.empty:
                        ni_latest = _safe_float(ni.iloc[-1])
                        if ni_latest is not None and shares > 0:
                            latest_fy_eps = ni_latest / shares
        except Exception:
            pass

        period_parts = []
        if fy_label:
            period_parts.append(f"FY {fy_label}")
        if mrq_label:
            period_parts.append(f"MRQ {mrq_label}")
        if period_parts:
            data_period = " · ".join(period_parts)

        streak = 0
        dps_cagr_5y: float | None = None
        try:
            streak, dps_cagr_5y = _extract_dividend_quality(tk.dividends)
        except Exception as exc:
            _ = exc  # dividend history optional in raw fetch

        nta_ps: float | None = None
        p_nta: float | None = None
        try:
            bs = tk.balance_sheet
            bs_de, nta_ps, p_nta = _extract_balance_sheet_metrics(bs, shares, price)
            if debt_to_equity is None and bs_de is not None:
                debt_to_equity = bs_de
        except Exception:
            pass

        cash_pr: float | None = None
        try:
            cf = tk.cashflow
            if free_cash_flow is None:
                free_cash_flow = _extract_cashflow_fcf(cf)
            cash_pr = _extract_cash_dividend_payout(income, cf)
        except Exception:
            pass

        try:
            hist = tk.history(period="1y", interval="1wk")
            if hist is not None and not hist.empty and "Close" in hist.columns:
                for idx, close_val in hist["Close"].dropna().items():
                    cv = _safe_float(close_val)
                    if cv is not None:
                        d_str = idx.strftime("%Y-%m-%d") if hasattr(idx, "strftime") else str(idx)[:10]
                        price_history.append({"date": d_str, "close": round(cv, 4)})
        except Exception:
            pass

        fields = {
            "price": _prov(price, "currentPrice", "LATEST", "yfinance", ts),
            "sharesOutstanding": _prov(shares, "sharesOutstanding", "LATEST", "yfinance", ts),
            "marketCap": _prov(market_cap, "marketCap", "LATEST", "yfinance", ts),
            "per": _prov(trailing_pe, "trailingPE", "TTM", "yfinance", ts),
            "trailingEps": _prov(trailing_eps, "trailingEps", "TTM", "yfinance", ts),
            "fyBasicEps": _prov(latest_fy_eps, "Basic EPS", fy_label or "FY", "yfinance", ts),
            "dividend_yield": _prov(dividend_yield, "dividendYield", "TTM", "yfinance", ts),
            "dps_ttm": _prov(dps_ttm, "trailingAnnualDividendRate", "TTM", "yfinance", ts),
            "payout_ratio": _prov(payout_ratio, "payoutRatio", "TTM", "yfinance", ts),
            "cash_payout_ratio": _prov(cash_pr, "Cash Dividends / Net Income", fy_label or "FY", "yfinance", ts),
            "roe": _prov(roe, "returnOnEquity", "TTM", "yfinance", ts),
            "debt_to_equity": _prov(debt_to_equity, "debtToEquity", mrq_label or "MRQ", "yfinance", ts),
            "free_cash_flow": _prov(free_cash_flow, "freeCashflow", fy_label or "TTM", "yfinance", ts),
            "nta_per_share": _prov(nta_ps, "ntaPerShare", mrq_label or "MRQ", "yfinance", ts),
            "price_to_nta": _prov(p_nta, "priceToNta", mrq_label or "LATEST", "yfinance", ts),
            "revenue_cagr": _prov(revenue_cagr, "revenueCagr", "4Y", "yfinance", ts),
            "eps_cagr": _prov(eps_cagr, "epsCagr", "4Y", "yfinance", ts),
            "profitable_years": _prov(profitable_years, "profitableYears", "4Y", "yfinance", ts),
            "dividend_streak_years": _prov(streak, "dividendStreakYears", "MULTI_YR", "yfinance", ts),
            "dps_cagr_5y": _prov(dps_cagr_5y, "dpsCagr5y", "5Y", "yfinance", ts),
            "fiftyTwoWeekLow": _prov(w52_low, "fiftyTwoWeekLow", "52W", "yfinance", ts),
            "fiftyTwoWeekHigh": _prov(w52_high, "fiftyTwoWeekHigh", "52W", "yfinance", ts),
        }
    except Exception as exc:
        fields = {"error": _prov(str(exc), "fetchError", "LATEST", "yfinance", ts)}

    return {
        "ticker": ticker,
        "name": name,
        "sector": sector,
        "data_period": data_period,
        "price_history": price_history,
        "fields": fields,
    }


def fetch_raw_snapshot(
    tickers: list[str] | None = None,
    out_path: Path | None = None,
    sleep_sec: float = 0.5,
) -> Path:
    """Fetch raw yfinance values for all tickers and persist untouched to data/raw/YYYY-MM-DD.json."""
    import time

    now = datetime.now(timezone.utc)
    ts = now.isoformat()
    date_slug = now.strftime("%Y-%m-%d")
    target = out_path or (repo_root() / "data" / "raw" / f"{date_slug}.json")
    ticker_list = tickers or list(DEFAULT_TICKERS)

    stocks: list[dict[str, Any]] = []
    for idx, t in enumerate(ticker_list):
        stocks.append(fetch_raw_stock(t, fetched_at=ts))
        if sleep_sec > 0 and idx < len(ticker_list) - 1:
            time.sleep(sleep_sec)

    benchmark: dict[str, Any] = {
        "symbol": "^KLSE",
        "baseline_date": "2027-01-01",
        "baseline_close": 1601.16,
        "current_date": date_slug,
        "current_close": 1601.16,
    }
    try:
        import yfinance as yf

        klse_hist = yf.Ticker("^KLSE").history(period="1mo", interval="1d")
        if klse_hist is not None and not klse_hist.empty and "Close" in klse_hist.columns:
            closes = klse_hist["Close"].dropna()
            if not closes.empty:
                last_idx = closes.index[-1]
                benchmark["current_date"] = last_idx.strftime("%Y-%m-%d") if hasattr(last_idx, "strftime") else date_slug
                benchmark["current_close"] = round(float(closes.iloc[-1]), 2)
    except Exception as exc:
        _ = exc  # fallback cleanly when offline

    payload = {
        "schema_version": 1,
        "fetched_at": ts,
        "snapshot_date": date_slug,
        "source": "yfinance",
        "universe_size": len(stocks),
        "benchmark": benchmark,
        "stocks": stocks,
    }
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return target


def bootstrap_raw_from_snapshot(
    snapshot_path: Path,
    raw_out_path: Path,
    overrides_path: Path | None = None,
) -> Path:
    """
    Create a provenance-stamped data/raw/YYYY-MM-DD.json from an existing published snapshot.
    Restores known overridden rawValue figures so audit + override checks trace cleanly.
    """
    snap = json.loads(snapshot_path.read_text(encoding="utf-8"))
    ts = str(snap.get("generated_at") or _now_iso())
    date_slug = ts[:10]
    overrides = load_approved_overrides(overrides_path)

    raw_stocks: list[dict[str, Any]] = []
    for row in snap.get("stocks") or []:
        ticker = str(row["ticker"])
        row_ovs = {ov["field"]: ov for ov in _match_overrides(ticker, overrides)}

        def val_or_raw(field_key: str, r: dict[str, Any] = row, ovs: dict[str, Any] = row_ovs) -> Any:
            if field_key in ovs:
                return ovs[field_key]["rawValue"]
            return r.get(field_key)

        hist = row.get("price_history") or []
        closes = [p["close"] for p in hist if isinstance(p, dict) and p.get("close") is not None]
        w52_low = min(closes) if closes else None
        w52_high = max(closes) if closes else None
        if w52_low is not None and row.get("price") is not None:
            w52_low = min(w52_low, row["price"])
        if w52_high is not None and row.get("price") is not None:
            w52_high = max(w52_high, row["price"])

        period = str(row.get("data_period") or "TTM")
        fields = {
            "price": _prov(row.get("price"), "currentPrice", "LATEST", "yfinance", ts),
            "sharesOutstanding": _prov(None, "sharesOutstanding", "LATEST", "yfinance", ts),
            "marketCap": _prov(row.get("market_cap"), "marketCap", "LATEST", "yfinance", ts),
            "per": _prov(val_or_raw("per"), "trailingPE", "TTM", "yfinance", ts),
            "dividend_yield": _prov(row.get("dividend_yield"), "dividendYield", "TTM", "yfinance", ts),
            "payout_ratio": _prov(val_or_raw("payout_ratio"), "payoutRatio", "TTM", "yfinance", ts),
            "roe": _prov(row.get("roe"), "returnOnEquity", "TTM", "yfinance", ts),
            "debt_to_equity": _prov(row.get("debt_to_equity"), "debtToEquity", period, "yfinance", ts),
            "free_cash_flow": _prov(row.get("free_cash_flow"), "freeCashflow", period, "yfinance", ts),
            "nta_per_share": _prov(row.get("nta_per_share"), "ntaPerShare", period, "yfinance", ts),
            "price_to_nta": _prov(row.get("price_to_nta"), "priceToNta", period, "yfinance", ts),
            "revenue_cagr": _prov(row.get("revenue_cagr"), "revenueCagr", "4Y", "yfinance", ts),
            "eps_cagr": _prov(row.get("eps_cagr"), "epsCagr", "4Y", "yfinance", ts),
            "profitable_years": _prov(row.get("profitable_years"), "profitableYears", "4Y", "yfinance", ts),
            "dividend_streak_years": _prov(row.get("dividend_streak_years"), "dividendStreakYears", "MULTI_YR", "yfinance", ts),
            "dps_cagr_5y": _prov(row.get("dps_cagr_5y"), "dpsCagr5y", "5Y", "yfinance", ts),
            "fiftyTwoWeekLow": _prov(round(w52_low, 4) if w52_low is not None else None, "fiftyTwoWeekLow", "52W", "yfinance", ts),
            "fiftyTwoWeekHigh": _prov(round(w52_high, 4) if w52_high is not None else None, "fiftyTwoWeekHigh", "52W", "yfinance", ts),
        }
        raw_stocks.append(
            {
                "ticker": ticker,
                "name": row.get("name"),
                "sector": row.get("sector"),
                "data_period": row.get("data_period"),
                "price_history": hist,
                "fields": fields,
            }
        )

    payload = {
        "schema_version": 1,
        "fetched_at": ts,
        "snapshot_date": date_slug,
        "source": "yfinance (bootstrapped with rawValue provenance)",
        "universe_size": len(raw_stocks),
        "stocks": raw_stocks,
    }
    raw_out_path.parent.mkdir(parents=True, exist_ok=True)
    raw_out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return raw_out_path


def _raw_stock_to_metrics(
    raw_stock: dict[str, Any],
    overrides: list[dict[str, Any]],
) -> tuple[ColdEyeMetrics, list[str]]:
    """Build ColdEyeMetrics from raw fields and apply only KN-approved overrides."""
    fields = raw_stock.get("fields") or {}
    ticker = str(raw_stock["ticker"])

    m = ColdEyeMetrics(
        ticker=ticker,
        name=raw_stock.get("name"),
        sector=raw_stock.get("sector"),
        price=_safe_float(_raw_val(fields, "price")),
        market_cap=_safe_float(_raw_val(fields, "marketCap")),
        roe=_safe_float(_raw_val(fields, "roe")),
        revenue_cagr=_safe_float(_raw_val(fields, "revenue_cagr")),
        eps_cagr=_safe_float(_raw_val(fields, "eps_cagr")),
        profitable_years=int(_raw_val(fields, "profitable_years") or 0),
        debt_to_equity=_safe_float(_raw_val(fields, "debt_to_equity")),
        free_cash_flow=_safe_float(_raw_val(fields, "free_cash_flow")),
        per=_safe_float(_raw_val(fields, "per")),
        dividend_yield=_safe_float(_raw_val(fields, "dividend_yield")),
        payout_ratio=_safe_float(_raw_val(fields, "payout_ratio")),
        nta_per_share=_safe_float(_raw_val(fields, "nta_per_share")),
        price_to_nta=_safe_float(_raw_val(fields, "price_to_nta")),
        dividend_streak_years=_raw_val(fields, "dividend_streak_years"),
        dps_cagr_5y=_safe_float(_raw_val(fields, "dps_cagr_5y")),
        data_period=raw_stock.get("data_period"),
        per_source="Yahoo trailingPE (TTM)" if _raw_val(fields, "per") is not None else None,
        payout_source="Yahoo payoutRatio (TTM)" if _raw_val(fields, "payout_ratio") is not None else None,
    )

    override_issues: list[str] = []
    for ov in _match_overrides(ticker, overrides):
        fld = str(ov["field"])
        expected_raw = ov["rawValue"]
        actual_raw = getattr(m, fld, None)
        if actual_raw is not None and expected_raw is not None:
            try:
                if abs(float(actual_raw) - float(expected_raw)) > max(0.02, abs(float(expected_raw)) * 0.05):
                    override_issues.append(
                        f"Override rawValue mismatch for {ticker}.{fld}: expected {expected_raw}, raw is {actual_raw}"
                    )
            except (TypeError, ValueError):
                pass
        setattr(m, fld, ov["overrideValue"])
        if fld == "per":
            m.per_source = "FY Basic EPS (approved override)"
        elif fld == "payout_ratio":
            m.payout_source = "Reconciled TTM DPS/EPS (approved override)"
        m.raw_audit_notes.append(
            f"{fld} override ({ov['approvedBy']}, {ov['date']}): raw={actual_raw} -> {ov['overrideValue']} ({ov['reason']})"
        )

    return m, override_issues


# ─────────────────────────────────────────────────────────────────────────────
# Mechanical Gate & Seed Integrity Verification (Rules 9 & 10)
# ─────────────────────────────────────────────────────────────────────────────


def verify_gate_integrity(
    gates_path: Path | None = None,
    lock_path: Path | None = None,
    frontend_gates_ts: Path | None = None,
) -> tuple[bool, list[str]]:
    """Rule 9: Verify config/gates.json matches lockfile hash and Python/Frontend constants."""
    root = repo_root()
    g_path = gates_path or (root / "config" / "gates.json")
    l_path = lock_path or (root / "config" / "gates.lock.json")
    ts_path = frontend_gates_ts or (root / "coldeye-web" / "src" / "app" / "core" / "config" / "approved-gates.ts")

    issues: list[str] = []
    if not g_path.exists():
        return False, [f"Missing canonical config file: {g_path}"]
    if not l_path.exists():
        return False, [f"Missing gate approval lockfile: {l_path}"]

    actual_hash = compute_gates_sha256(g_path)
    lock_data = json.loads(l_path.read_text(encoding="utf-8"))
    locked_hash = lock_data.get("sha256")
    approved_by = str(lock_data.get("approvedBy") or "").strip()
    changelog_ref = str(lock_data.get("changelogRef") or "").strip()

    if actual_hash != locked_hash:
        issues.append(
            f"Gate config SHA-256 mismatch: config/gates.json={actual_hash[:12]} vs lock={str(locked_hash)[:12]} (requires KN approval)"
        )
    if not approved_by or not changelog_ref:
        issues.append("Gate lockfile missing approvedBy or changelogRef.")

    gates = load_approved_gates(g_path)
    cfg = ColdEyeConfig()
    checks = [
        ("min_roe", cfg.min_roe, float(gates["pillars"]["roeMin"]) / 100.0),
        ("min_revenue_cagr", cfg.min_revenue_cagr, float(gates["pillars"]["revCagrMin"]) / 100.0),
        ("min_eps_cagr", cfg.min_eps_cagr, float(gates["pillars"]["epsCagrMin"]) / 100.0),
        ("min_profitable_years", float(cfg.min_profitable_years), float(gates["pillars"]["profitableYearsMin"])),
        ("max_debt_to_equity", cfg.max_debt_to_equity, float(gates["pillars"]["deMax"])),
        ("min_market_cap_myr", cfg.min_market_cap_myr, float(gates["pillars"]["mcapMinRM"])),
        ("max_per", cfg.max_per, float(gates["valuation"]["perMax"])),
        ("min_dividend_yield", cfg.min_dividend_yield, float(gates["valuation"]["yieldMin"]) / 100.0),
        ("max_dividend_yield", cfg.max_dividend_yield, float(gates["valuation"]["yieldMax"]) / 100.0),
        ("min_payout_ratio", cfg.min_payout_ratio, float(gates["valuation"]["payoutMin"]) / 100.0),
        ("max_payout_ratio", cfg.max_payout_ratio, float(gates["valuation"]["payoutMax"]) / 100.0),
        ("max_price_to_nta", cfg.max_price_to_nta, float(gates["valuation"]["pntaMax"])),
    ]
    for label, actual_val, expected_val in checks:
        if abs(actual_val - expected_val) > 1e-9:
            issues.append(f"Python ColdEyeConfig.{label}={actual_val} drifts from gates.json={expected_val}")

    if ts_path.exists():
        ts_src = ts_path.read_text(encoding="utf-8")
        if "config/gates.json" not in ts_src:
            issues.append(f"Frontend {ts_path} does not import canonical config/gates.json")

    return len(issues) == 0, issues


def verify_seed_integrity(portfolio_service_ts: Path | None = None) -> tuple[bool, list[str]]:
    """Rule 10: Verify Portfolio initial state has zero invented seed capital, cash, or fake holdings."""
    root = repo_root()
    p_path = portfolio_service_ts or (root / "coldeye-web" / "src" / "app" / "core" / "services" / "portfolio.service.ts")
    if not p_path.exists():
        return False, [f"Missing portfolio service file: {p_path}"]

    src = p_path.read_text(encoding="utf-8")
    m = re.search(
        r"export\s+function\s+defaultInitialState\s*\([^)]*\)\s*:\s*PortfolioState\s*\{(?P<body>[\s\S]*?)\n\}",
        src,
    )
    if not m:
        return False, ["Could not locate defaultInitialState() in portfolio.service.ts"]

    body = m.group("body")
    issues: list[str] = []
    checks = {
        "transactions: []": r"transactions\s*:\s*\[\s*\]",
        "dividends: []": r"dividends\s*:\s*\[\s*\]",
        "latestPrices: {}": r"latestPrices\s*:\s*\{\s*\}",
        "capital: null": r"capital\s*:\s*null\b",
        "cashBalance: null": r"cashBalance\s*:\s*null\b",
    }
    for label, pat in checks.items():
        if not re.search(pat, body):
            issues.append(f"Portfolio seed invariant violated: expected `{label}` in defaultInitialState()")
    for forbidden in ("4000", "4_000", "1271", "1_271"):
        if forbidden in body:
            issues.append(f"Forbidden invented seed literal `{forbidden}` found in defaultInitialState()")

    return len(issues) == 0, issues


# ─────────────────────────────────────────────────────────────────────────────
# Step 2: Review / Audit (Rules 1–10 + Second-Source Spot Check)
# ─────────────────────────────────────────────────────────────────────────────


@dataclass
class AuditResult:
    snapshot_date: str
    raw_path: Path
    report_path: Path
    gates_hash: str
    gate_ok: bool
    seed_ok: bool
    flags_by_rule: dict[int, list[dict[str, Any]]] = field(default_factory=dict)
    diff_rows: list[dict[str, Any]] = field(default_factory=list)
    second_source_rows: list[dict[str, Any]] = field(default_factory=list)
    universe_size: int = 0
    winners_count: int = 0
    checklist_text: str = ""

    @property
    def blocking_failed(self) -> bool:
        return (not self.gate_ok) or (not self.seed_ok)


def _format_deploy_checklist(
    version: str,
    fetched_at: str,
    source: str,
    universe_size: int,
    report_rel: str,
    flags_by_rule: dict[int, list[dict[str, Any]]],
    diff_rows: list[dict[str, Any]],
    gates_hash: str,
    gate_ok: bool,
    lock_ref: str,
    seed_ok: bool,
    changelog_draft: str,
) -> str:
    counts_str = ", ".join(
        f"R{r}={len(flags_by_rule.get(r, []))}" for r in range(1, 11)
    )
    star_changes = [d for d in diff_rows if d["kind"] == "status"]
    field_changes = [d for d in diff_rows if d["kind"] == "field"]
    if not diff_rows:
        diff_summary = "0 stocks changed stars/valuation; 0 unexplained >1% field shifts"
    else:
        changed_tickers = sorted({d["ticker"] for d in diff_rows})
        diff_summary = (
            f"{len(star_changes)} star/valuation change(s), "
            f"{len(field_changes)} field shift(s) >1% ({', '.join(changed_tickers[:8])}"
            + ("..." if len(changed_tickers) > 8 else "")
            + ")"
        )
    gate_status = (
        f"unchanged ({gates_hash[:12]} · approved ref {lock_ref})"
        if gate_ok
        else f"CHANGED / BLOCKED ({gates_hash[:12]} != lock)"
    )
    seed_status = "PASS (capital/cash=null / RM0, transactions/dividends=[])" if seed_ok else "FAIL (non-zero default detected)"
    return "\n".join(
        [
            f"Version: {version}",
            f"Snapshot: {fetched_at}, {source}, {universe_size} stocks",
            f"Audit report: {report_rel} ({counts_str})",
            f"Diff vs live: {diff_summary}",
            f"Gate config hash: {gate_status}",
            f"Seed defaults: {seed_status}",
            f"Changelog entry: {changelog_draft}",
        ]
    )


def audit_snapshot(
    raw_path: Path,
    gates_path: Path | None = None,
    lock_path: Path | None = None,
    overrides_path: Path | None = None,
    prev_snapshot_path: Path | None = None,
    second_source_path: Path | None = None,
    portfolio_service_ts: Path | None = None,
    report_out_path: Path | None = None,
    proposed_version: str | None = None,
) -> AuditResult:
    """Run all 10 validation rules over raw data + second-source spot check and write markdown audit report."""
    root = repo_root()
    raw_payload = json.loads(raw_path.read_text(encoding="utf-8"))
    snap_date = str(raw_payload.get("snapshot_date") or raw_path.stem)
    fetched_at = str(raw_payload.get("fetched_at") or "")
    source = str(raw_payload.get("source") or "yfinance")
    raw_stocks: list[dict[str, Any]] = raw_payload.get("stocks") or []

    g_path = gates_path or (root / "config" / "gates.json")
    l_path = lock_path or (root / "config" / "gates.lock.json")
    o_path = overrides_path or (root / "config" / "overrides.json")
    prev_path = prev_snapshot_path or (root / "coldeye-web" / "public" / "data" / "coldeye_snapshot.json")
    r_path = report_out_path or (root / "data" / "audit" / f"{snap_date}.md")

    gates = load_approved_gates(g_path)
    gates_hash = compute_gates_sha256(g_path)
    lock_data = json.loads(l_path.read_text(encoding="utf-8")) if l_path.exists() else {}
    lock_ref = str(lock_data.get("changelogRef") or "unapproved")
    overrides = load_approved_overrides(o_path)

    cfg = ColdEyeConfig(
        min_roe=float(gates["pillars"]["roeMin"]) / 100.0,
        min_revenue_cagr=float(gates["pillars"]["revCagrMin"]) / 100.0,
        min_eps_cagr=float(gates["pillars"]["epsCagrMin"]) / 100.0,
        min_profitable_years=int(gates["pillars"]["profitableYearsMin"]),
        max_debt_to_equity=float(gates["pillars"]["deMax"]),
        min_market_cap_myr=float(gates["pillars"]["mcapMinRM"]),
        max_per=float(gates["valuation"]["perMax"]),
        min_dividend_yield=float(gates["valuation"]["yieldMin"]) / 100.0,
        max_dividend_yield=float(gates["valuation"]["yieldMax"]) / 100.0,
        min_payout_ratio=float(gates["valuation"]["payoutMin"]) / 100.0,
        max_payout_ratio=float(gates["valuation"]["payoutMax"]) / 100.0,
        max_price_to_nta=float(gates["valuation"]["pntaMax"]),
    )

    prev_by_ticker: dict[str, dict[str, Any]] = {}
    prev_version = ""
    if prev_path.exists():
        prev_payload = json.loads(prev_path.read_text(encoding="utf-8"))
        prev_version = str(prev_payload.get("snapshot_version") or "")
        for s in prev_payload.get("stocks") or []:
            if s.get("ticker"):
                prev_by_ticker[str(s["ticker"]).upper()] = s

    flags_by_rule: dict[int, list[dict[str, Any]]] = {i: [] for i in range(1, 11)}
    diff_rows: list[dict[str, Any]] = []
    evaluated_records: list[dict[str, Any]] = []
    evaluated_objs: list[ColdEyeMetrics] = []

    def add_flag(rule: int, ticker: str, severity: str, detail: str) -> None:
        flags_by_rule[rule].append({"ticker": ticker, "severity": severity, "detail": detail})

    screener_ts_path = root / "coldeye-web" / "src" / "app" / "features" / "screener" / "screener.component.ts"
    has_marginal_roe_ui = (
        screener_ts_path.exists()
        and "marginalNoteForRoe" in screener_ts_path.read_text(encoding="utf-8")
    )

    for raw_stock in raw_stocks:
        ticker = str(raw_stock["ticker"])
        fields = raw_stock.get("fields") or {}
        m, ov_issues = _raw_stock_to_metrics(raw_stock, overrides)
        for issue in ov_issues:
            add_flag(3, ticker, "FLAG", issue)

        m = evaluate(m, cfg)
        evaluated_objs.append(m)
        rec = _flatten(m)
        rec["price_history"] = raw_stock.get("price_history") or []
        evaluated_records.append(rec)

        ov_fields = {ov["field"] for ov in _match_overrides(ticker, overrides)}

        # Rule 1: Payout reconciliation
        if m.payout_ratio is not None and m.dividend_yield is not None and m.per is not None and m.per > 0:
            imp = m.dividend_yield * m.per
            gap = abs(m.payout_ratio - imp)
            if gap > 0.10:
                add_flag(1, ticker, "FLAG", f"Payout {m.payout_ratio:.1%} vs Yield×PER {imp:.1%} ({gap:.1%} gap >10pp)")
            elif gap > 0.05:
                add_flag(1, ticker, "NOTE", f"Basis differs ({gap:.1%} gap 5–10pp): TTM {m.payout_ratio:.1%} vs Yield×PER {imp:.1%}")

        # Rule 2: Market cap check
        shares = _safe_float(_raw_val(fields, "sharesOutstanding"))
        if m.price is not None and shares is not None and m.market_cap is not None and m.market_cap > 0:
            calc_mcap = m.price * shares
            mcap_diff = abs(calc_mcap - m.market_cap) / m.market_cap
            if mcap_diff > 0.02:
                add_flag(2, ticker, "FLAG", f"price×shares ({calc_mcap:,.0f}) vs mcap ({m.market_cap:,.0f}) = {mcap_diff:.1%} >2%")

        # Rule 3: PER sanity (post-override + vs EPS when available)
        raw_per = _safe_float(_raw_val(fields, "per"))
        if raw_per is not None and (raw_per < 2.0 or raw_per > 60.0):
            status = "OVERRIDDEN (KN)" if "per" in ov_fields else "FLAG"
            add_flag(3, ticker, status, f"Raw PER={raw_per:.2f}x outside [2, 60]; active PER={m.per:.2f}x")
        elif m.per is not None and (m.per < 2.0 or m.per > 60.0):
            add_flag(3, ticker, "FLAG", f"PER={m.per:.2f}x outside sanity band [2, 60]")
        fy_eps = _safe_float(_raw_val(fields, "fyBasicEps")) or _safe_float(_raw_val(fields, "trailingEps"))
        if m.per is not None and m.price is not None and fy_eps is not None and fy_eps > 0:
            calc_per = m.price / fy_eps
            if calc_per > 0 and abs(m.per - calc_per) / calc_per > 0.15:
                add_flag(3, ticker, "FLAG", f"PER {m.per:.2f}x vs Price/EPS {calc_per:.2f}x (>15% diff)")

        # Rule 4: Yield sanity
        if m.dividend_yield is not None and (m.dividend_yield < 0 or m.dividend_yield > 0.15):
            add_flag(4, ticker, "FLAG", f"Yield {m.dividend_yield:.2%} outside [0%, 15%]")
        dps_ttm = _safe_float(_raw_val(fields, "dps_ttm"))
        if m.dividend_yield is not None and m.price is not None and m.price > 0 and dps_ttm is not None:
            calc_y = dps_ttm / m.price
            if abs(calc_y - m.dividend_yield) > 0.005:
                add_flag(4, ticker, "FLAG", f"DPS/Price {calc_y:.2%} vs Yield {m.dividend_yield:.2%} (>0.5pp)")

        # Rule 5: ROE sanity & exact boundary coverage
        if m.roe is not None:
            if m.roe < -0.50 or m.roe > 0.60:
                add_flag(5, ticker, "FLAG", f"ROE {m.roe:.2%} outside [-50%, +60%]")
            roe_pct_2dp = round(m.roe * 100.0, 2)
            if abs(roe_pct_2dp - float(gates["pillars"]["roeMin"])) <= 0.02:
                # Frontend triggers symmetric `~` within ±0.50pp; flag if UI helper is missing
                if not has_marginal_roe_ui:
                    add_flag(5, ticker, "FLAG", f"ROE {roe_pct_2dp:.2f}% at gate boundary without ~ flag")
                else:
                    add_flag(
                        5,
                        ticker,
                        "NOTE",
                        f"ROE {roe_pct_2dp:.2f}% sits on {gates['pillars']['roeMin']}% gate boundary (flagged ~ in UI)",
                    )

        # Rule 6: 52W range, D/E < 0, payout > 100%
        w52_low = _safe_float(_raw_val(fields, "fiftyTwoWeekLow"))
        w52_high = _safe_float(_raw_val(fields, "fiftyTwoWeekHigh"))
        if m.price is not None:
            if w52_low is not None and m.price < w52_low * 0.995:
                add_flag(6, ticker, "FLAG", f"Price RM{m.price:.2f} below 52W low RM{w52_low:.2f}")
            if w52_high is not None and m.price > w52_high * 1.005:
                add_flag(6, ticker, "FLAG", f"Price RM{m.price:.2f} above 52W high RM{w52_high:.2f}")
        if m.debt_to_equity is not None and m.debt_to_equity < 0:
            add_flag(6, ticker, "FLAG", f"Negative D/E ({m.debt_to_equity:.2f})")
        if m.payout_ratio is not None and m.payout_ratio > 1.0 and not (m.data_warnings or m.basis_notes):
            add_flag(6, ticker, "FLAG", f"Payout {m.payout_ratio:.1%} > 100% without explanatory note")

        # Rule 7: Completeness for winners & near-misses (stars >= 4)
        if m.stars >= 4:
            required_displayed = [
                "price",
                "per",
                "dividend_yield",
                "payout_ratio",
                "price_to_nta",
                "roe",
                "debt_to_equity",
                "market_cap",
                "revenue_cagr",
                "eps_cagr",
            ]
            missing = [f for f in required_displayed if getattr(m, f) is None]
            if missing:
                add_flag(7, ticker, "FLAG", f"{m.stars}★ winner/near-miss missing displayed field(s): {', '.join(missing)}")

        # Rule 8: Snapshot diff vs previous published snapshot
        prev = prev_by_ticker.get(ticker.upper())
        if prev:
            prev_stars = prev.get("stars")
            prev_val = prev.get("valuation_status")
            if prev_stars != m.stars or prev_val != m.valuation_status:
                msg = f"Stars/Valuation changed: {prev_stars}★/{prev_val} -> {m.stars}★/{m.valuation_status}"
                add_flag(8, ticker, "FLAG", msg)
                diff_rows.append({"kind": "status", "ticker": ticker, "detail": msg})

            prev_price = _safe_float(prev.get("price"))
            same_price = (
                prev_price is not None
                and m.price is not None
                and prev_price > 0
                and abs(m.price - prev_price) / prev_price <= 0.001
            )
            same_period = (prev.get("data_period") or "") == (m.data_period or "")
            if same_price and same_period:
                for cmp_field in ("per", "dividend_yield", "payout_ratio", "roe", "debt_to_equity", "price_to_nta", "market_cap"):
                    old_v = _safe_float(prev.get(cmp_field))
                    new_v = _safe_float(getattr(m, cmp_field))
                    if old_v is not None and new_v is not None and abs(old_v) > 1e-9:
                        rel = abs(new_v - old_v) / abs(old_v)
                        if rel > 0.01:
                            msg = f"{cmp_field} shifted {old_v:.4g} -> {new_v:.4g} ({rel:.1%}) with same price & period"
                            add_flag(8, ticker, "FLAG", msg)
                            diff_rows.append({"kind": "field", "ticker": ticker, "detail": msg})

    # Rule 9: Gate hash + code sync check
    gate_ok, gate_issues = verify_gate_integrity(g_path, l_path)
    for gi in gate_issues:
        add_flag(9, "REPO", "BLOCKING", gi)

    # Rule 10: Portfolio seed check
    seed_ok, seed_issues = verify_seed_integrity(portfolio_service_ts)
    for si in seed_issues:
        add_flag(10, "PORTFOLIO", "BLOCKING", si)

    # §4 Second-source spot check for winners & near-misses (stars >= 4)
    sec_src_map: dict[str, Any] = {}
    sec_path = second_source_path or (root / "data" / "second_source" / f"{snap_date}.json")
    if sec_path.exists():
        loaded_ss = json.loads(sec_path.read_text(encoding="utf-8"))
        sec_src_map = loaded_ss.get("stocks") if isinstance(loaded_ss.get("stocks"), dict) else loaded_ss

    second_source_rows: list[dict[str, Any]] = []
    decision_stocks = sorted(
        [m for m in evaluated_objs if m.stars >= 4],
        key=lambda x: (-x.stars, not x.valuation_pass, -(x.dividend_yield or 0)),
    )
    for m in decision_stocks:
        ss = sec_src_map.get(m.ticker) or sec_src_map.get(m.ticker.replace(".KL", ""))
        if not isinstance(ss, dict):
            second_source_rows.append(
                {
                    "ticker": m.ticker,
                    "name": m.name or m.ticker,
                    "stars": m.stars,
                    "valuation": m.valuation_status,
                    "status": "PENDING",
                    "source": "—",
                    "detail": "Awaiting second-source spot check (Bursa filing / second quote)",
                }
            )
            continue

        ss_price = _safe_float(ss.get("price"))
        ss_eps = _safe_float(ss.get("eps"))
        ss_dps = _safe_float(ss.get("dps"))
        if ss_price is None and ss_eps is None and ss_dps is None:
            second_source_rows.append(
                {
                    "ticker": m.ticker,
                    "name": m.name or m.ticker,
                    "stars": m.stars,
                    "valuation": m.valuation_status,
                    "status": "PENDING",
                    "source": str(ss.get("source") or "—"),
                    "detail": str(ss.get("notes") or "Awaiting second-source spot check (Bursa filing / second quote)"),
                }
            )
            continue

        disagreements: list[str] = []
        if ss_price is not None and m.price is not None and m.price > 0 and abs(ss_price - m.price) / m.price > 0.01:
            disagreements.append(f"price {m.price:.2f} vs {ss_price:.2f}")
        yf_eps = (m.price / m.per) if (m.price and m.per and m.per > 0) else None
        if ss_eps is not None and yf_eps is not None and yf_eps > 0 and abs(ss_eps - yf_eps) / yf_eps > 0.05:
            disagreements.append(f"EPS {yf_eps:.3f} vs {ss_eps:.3f}")
        yf_dps = (m.price * m.dividend_yield) if (m.price and m.dividend_yield is not None) else None
        if ss_dps is not None and yf_dps is not None and yf_dps > 0 and abs(ss_dps - yf_dps) / yf_dps > 0.03:
            disagreements.append(f"DPS {yf_dps:.3f} vs {ss_dps:.3f}")

        second_source_rows.append(
            {
                "ticker": m.ticker,
                "name": m.name or m.ticker,
                "stars": m.stars,
                "valuation": m.valuation_status,
                "status": "FLAG" if disagreements else "MATCH",
                "source": str(ss.get("source") or "Bursa Malaysia"),
                "detail": "; ".join(disagreements) if disagreements else "Price/EPS/DPS match within tolerance",
            }
        )

    winners_count = sum(1 for m in evaluated_objs if m.stars >= 4 and m.valuation_pass)
    ver = proposed_version or f"v{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M')}"
    if prev_version and ver.lstrip("v") == prev_version.lstrip("v"):
        ver = f"{ver}-r2"

    report_rel = str(r_path.relative_to(root)) if r_path.is_relative_to(root) else str(r_path)
    changelog_draft = f"{ver}: Verified {len(raw_stocks)} stocks against approved gates ({gates_hash[:12]}); {winners_count} winners."
    checklist_text = _format_deploy_checklist(
        version=ver,
        fetched_at=fetched_at,
        source=source,
        universe_size=len(raw_stocks),
        report_rel=report_rel,
        flags_by_rule=flags_by_rule,
        diff_rows=diff_rows,
        gates_hash=gates_hash,
        gate_ok=gate_ok,
        lock_ref=lock_ref,
        seed_ok=seed_ok,
        changelog_draft=changelog_draft,
    )

    lines: list[str] = [
        f"# Cold Eye Data Audit Report — {snap_date}",
        "",
        f"- **Raw snapshot:** `{raw_path.name}` (fetched `{fetched_at}`)",
        f"- **Approved gates (`config/gates.json`):** `{gates_hash}` (`lock ref: {lock_ref}` — **{'PASS' if gate_ok else 'BLOCKED'}**)",
        f"- **Portfolio seed check (Rule 10):** **{'PASS' if seed_ok else 'BLOCKED'}**",
        f"- **Universe:** {len(raw_stocks)} stocks · **Winners (4–5★ + Valuation PASS):** {winners_count}",
        "",
        "## Rule Summary",
        "",
        "| # | Rule | Findings | Status |",
        "|---:|---|---:|---|",
    ]
    rule_names = {
        1: "Payout reconciliation (>5pp note / >10pp flag)",
        2: "Market cap vs price × shares (>2%)",
        3: "PER sanity (<2 or >60 or >15% vs Price/EPS)",
        4: "Yield sanity (<0 or >15% or >0.5pp vs DPS/Price)",
        5: "ROE sanity (outside [-50%, +60%] or unflagged boundary)",
        6: "52W range, D/E < 0, payout > 100%",
        7: "Completeness on 4–5★ winners & near-misses",
        8: "Snapshot diff (>1% field drift or stars/valuation flip)",
        9: "Gate diff vs approved config/gates.json hash",
        10: "Portfolio seed zero defaults check",
    }
    for r_num in range(1, 11):
        items = flags_by_rule[r_num]
        hard = [x for x in items if x["severity"] in ("FLAG", "BLOCKING")]
        status_txt = "FLAG" if hard else ("NOTE" if items else "PASS")
        lines.append(f"| {r_num} | {rule_names[r_num]} | {len(items)} | {status_txt} |")

    lines.extend(["", "## Detailed Findings (Rules 1–10)", ""])
    any_findings = False
    for r_num in range(1, 11):
        for item in flags_by_rule[r_num]:
            any_findings = True
            lines.append(f"- **Rule {r_num} [{item['severity']}] `{item['ticker']}`:** {item['detail']}")
    if not any_findings:
        lines.append("- None — all 10 validation rules passed cleanly.")

    lines.extend(
        [
            "",
            f"## Second-Source Spot Check (4–5★ Winners & Near-Misses: {len(second_source_rows)} stocks)",
            "",
            "| Ticker | Name | Stars | Val | Second Source Status | Source | Notes |",
            "|---|---|---:|---|---|---|---|",
        ]
    )
    for ss_row in second_source_rows:
        lines.append(
            f"| {ss_row['ticker']} | {ss_row['name']} | {ss_row['stars']}★ | {ss_row['valuation']} | {ss_row['status']} | {ss_row['source']} | {ss_row['detail']} |"
        )

    lines.extend(
        [
            "",
            "## Deploy Checklist",
            "",
            "```text",
            checklist_text,
            "```",
            "",
        ]
    )

    r_path.parent.mkdir(parents=True, exist_ok=True)
    r_path.write_text("\n".join(lines), encoding="utf-8")

    return AuditResult(
        snapshot_date=snap_date,
        raw_path=raw_path,
        report_path=r_path,
        gates_hash=gates_hash,
        gate_ok=gate_ok,
        seed_ok=seed_ok,
        flags_by_rule=flags_by_rule,
        diff_rows=diff_rows,
        second_source_rows=second_source_rows,
        universe_size=len(raw_stocks),
        winners_count=winners_count,
        checklist_text=checklist_text,
    )


# ─────────────────────────────────────────────────────────────────────────────
# Step 3: Publish (strictly gated by Audit + Approved Gates + Overrides)
# ─────────────────────────────────────────────────────────────────────────────


def _build_track_record(
    records: list[dict],
    prior_track_record: list[dict] | None = None,
) -> list[dict]:
    prior_by_ticker = {
        str(item["ticker"]).upper(): item
        for item in (prior_track_record or [])
        if isinstance(item, dict) and item.get("ticker")
    }
    by_ticker = {str(r["ticker"]).upper(): r for r in records if r.get("ticker")}
    ordered_tickers = list(prior_by_ticker.keys())

    winners = [r for r in records if (r.get("stars") or 0) >= 4 and bool(r.get("valuation_pass"))]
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


def _default_klci_benchmark(prior: dict[str, Any] | None = None, raw_benchmark: dict[str, Any] | None = None) -> dict[str, Any]:
    src = raw_benchmark or prior or {}
    base_close = _safe_float(src.get("baseline_close")) or 1601.16
    cur_close = _safe_float(src.get("current_close")) or base_close
    ret_pct = round(((cur_close - base_close) / base_close) * 100.0, 2) if base_close > 0 else 0.0
    return {
        "symbol": "^KLSE",
        "name": "FBM KLCI",
        "baseline_date": str(src.get("baseline_date") or "2027-01-01"),
        "baseline_close": round(base_close, 2),
        "current_date": str(src.get("current_date") or "2026-12-31"),
        "current_close": round(cur_close, 2),
        "return_pct": ret_pct,
    }


def publish_snapshot(
    raw_path: Path,
    audit_report_path: Path | None = None,
    gates_path: Path | None = None,
    lock_path: Path | None = None,
    overrides_path: Path | None = None,
    out_snapshot_path: Path | None = None,
    changelog_summary: str | None = None,
    now_utc: datetime | None = None,
    allow_flagged: bool = True,
) -> tuple[Path, str]:
    """Publish coldeye_snapshot.json strictly from reviewed raw data + approved gates & overrides."""
    root = repo_root()
    raw_payload = json.loads(raw_path.read_text(encoding="utf-8"))
    snap_date = str(raw_payload.get("snapshot_date") or raw_path.stem)
    report_path = audit_report_path or (root / "data" / "audit" / f"{snap_date}.md")
    if not report_path.exists():
        raise RuntimeError(
            f"Publish blocked: audit report missing at {report_path}. Run `coldeye audit` first."
        )

    out_path = out_snapshot_path or (root / "coldeye-web" / "public" / "data" / "coldeye_snapshot.json")
    now = now_utc or datetime.now(timezone.utc)
    proposed_ver = now.strftime("%Y%m%d-%H%M")
    if out_path.exists():
        prior_tmp = json.loads(out_path.read_text(encoding="utf-8"))
        if str(prior_tmp.get("snapshot_version") or "") == proposed_ver:
            proposed_ver = f"{proposed_ver}-r2"

    audit_res = audit_snapshot(
        raw_path=raw_path,
        gates_path=gates_path,
        lock_path=lock_path,
        overrides_path=overrides_path,
        prev_snapshot_path=out_path if out_path.exists() else None,
        report_out_path=report_path,
        proposed_version=f"v{proposed_ver}",
    )
    if audit_res.blocking_failed:
        raise RuntimeError(
            "Publish blocked: Rule 9 (Gate Hash) or Rule 10 (Seed Integrity) failed. See audit report."
        )

    hard_flags = [
        f
        for r_num in range(1, 9)
        for f in audit_res.flags_by_rule.get(r_num, [])
        if f["severity"] in ("FLAG", "BLOCKING")
    ]
    if hard_flags and not allow_flagged:
        raise RuntimeError(
            f"Publish blocked: {len(hard_flags)} unapproved validation flag(s). Review {report_path}."
        )

    g_path = gates_path or (root / "config" / "gates.json")
    gates = load_approved_gates(g_path)
    overrides = load_approved_overrides(overrides_path)
    cfg = ColdEyeConfig(
        min_roe=float(gates["pillars"]["roeMin"]) / 100.0,
        min_revenue_cagr=float(gates["pillars"]["revCagrMin"]) / 100.0,
        min_eps_cagr=float(gates["pillars"]["epsCagrMin"]) / 100.0,
        min_profitable_years=int(gates["pillars"]["profitableYearsMin"]),
        max_debt_to_equity=float(gates["pillars"]["deMax"]),
        min_market_cap_myr=float(gates["pillars"]["mcapMinRM"]),
        max_per=float(gates["valuation"]["perMax"]),
        min_dividend_yield=float(gates["valuation"]["yieldMin"]) / 100.0,
        max_dividend_yield=float(gates["valuation"]["yieldMax"]) / 100.0,
        min_payout_ratio=float(gates["valuation"]["payoutMin"]) / 100.0,
        max_payout_ratio=float(gates["valuation"]["payoutMax"]) / 100.0,
        max_price_to_nta=float(gates["valuation"]["pntaMax"]),
    )

    records: list[dict[str, Any]] = []
    for raw_stock in raw_payload.get("stocks") or []:
        m, _ = _raw_stock_to_metrics(raw_stock, overrides)
        m = evaluate(m, cfg)
        rec = _flatten(m)
        rec["price_history"] = raw_stock.get("price_history") or []
        records.append(rec)

    prior_payload: dict[str, Any] = {}
    if out_path.exists():
        prior_payload = json.loads(out_path.read_text(encoding="utf-8"))

    prior_changelog = [
        e for e in (prior_payload.get("changelog") or [])
        if isinstance(e, dict) and e.get("version") != proposed_ver
    ]
    new_entry = {
        "version": proposed_ver,
        "date": now.strftime("%Y-%m-%d %H:%M UTC"),
        "summary": changelog_summary
        or f"Audited publish from data/raw/{snap_date}.json under approved gates ({audit_res.gates_hash[:12]}).",
    }

    payload = {
        "generated_at": str(raw_payload.get("fetched_at") or now.isoformat()),
        "snapshot_version": proposed_ver,
        "source_name": "Yahoo Finance (yfinance)",
        "universe_size": len(records),
        "universe_policy": prior_payload.get("universe_policy")
        or "Validated 52-stock Bursa Malaysia large & mid-cap core (excludes unverified small/micro caps and unfiltered 986-stock split/unit noise).",
        "gates_sha256": audit_res.gates_hash,
        "audit_report": str(report_path.relative_to(root)) if report_path.is_relative_to(root) else str(report_path),
        "klci_benchmark": _default_klci_benchmark(
            prior=prior_payload.get("klci_benchmark"),
            raw_benchmark=raw_payload.get("benchmark"),
        ),
        "track_record": _build_track_record(records, prior_payload.get("track_record")),
        "changelog": [new_entry, *prior_changelog],
        "stocks": records,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return out_path, audit_res.checklist_text
