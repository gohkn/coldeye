"""Tests for the Cold Eye three-stage Data Review Process (Fetch -> Audit -> Publish)."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from coldeye.audit import (
    _prov,
    audit_snapshot,
    publish_snapshot,
    verify_gate_integrity,
    verify_seed_integrity,
)
from coldeye.config import compute_gates_sha256, repo_root


def _write_gates_pair(tmp_path: Path, overrides: dict | None = None) -> tuple[Path, Path]:
    base = json.loads((repo_root() / "config" / "gates.json").read_text(encoding="utf-8"))
    if overrides:
        for section, vals in overrides.items():
            base[section].update(vals)
    gates_path = tmp_path / "gates.json"
    gates_path.write_text(json.dumps(base, indent=2) + "\n", encoding="utf-8")
    lock_path = tmp_path / "gates.lock.json"
    sha = hashlib.sha256(gates_path.read_bytes()).hexdigest()
    lock_path.write_text(
        json.dumps(
            {
                "sha256": sha,
                "approvedBy": "KN",
                "approvedDate": "2027-01-02",
                "changelogRef": "v-test",
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    return gates_path, lock_path


def _clean_stock(ticker: str = "1295.KL", **field_overrides) -> dict:
    ts = "2027-01-02T08:20:00+00:00"
    price = 4.67
    fields = {
        "price": _prov(price, "currentPrice", "LATEST", "yfinance", ts),
        "sharesOutstanding": _prov(19_410_000_000, "sharesOutstanding", "LATEST", "yfinance", ts),
        "marketCap": _prov(price * 19_410_000_000, "marketCap", "LATEST", "yfinance", ts),
        "per": _prov(12.29, "trailingPE", "TTM", "yfinance", ts),
        "fyBasicEps": _prov(0.38, "Basic EPS", "FY2025", "yfinance", ts),
        "dividend_yield": _prov(0.0455, "dividendYield", "TTM", "yfinance", ts),
        "dps_ttm": _prov(price * 0.0455, "trailingAnnualDividendRate", "TTM", "yfinance", ts),
        "payout_ratio": _prov(0.58, "payoutRatio", "TTM", "yfinance", ts),
        "roe": _prov(0.1189, "returnOnEquity", "TTM", "yfinance", ts),
        "debt_to_equity": _prov(0.23, "debtToEquity", "MRQ", "yfinance", ts),
        "free_cash_flow": _prov(3_270_000_000, "freeCashflow", "TTM", "yfinance", ts),
        "price_to_nta": _prov(1.59, "priceToNta", "LATEST", "yfinance", ts),
        "revenue_cagr": _prov(0.11, "revenueCagr", "4Y", "yfinance", ts),
        "eps_cagr": _prov(0.06, "epsCagr", "4Y", "yfinance", ts),
        "profitable_years": _prov(4, "profitableYears", "4Y", "yfinance", ts),
        "fiftyTwoWeekLow": _prov(4.20, "fiftyTwoWeekLow", "52W", "yfinance", ts),
        "fiftyTwoWeekHigh": _prov(5.15, "fiftyTwoWeekHigh", "52W", "yfinance", ts),
    }
    for k, v in field_overrides.items():
        fields[k] = _prov(v, k, "TTM", "yfinance", ts)
    return {
        "ticker": ticker,
        "name": "Public Bank Berhad",
        "sector": "Financial Services",
        "data_period": "FY 2025 · MRQ 2026-Q3",
        "dividend_streak_years": 10,
        "dps_cagr_5y": 0.05,
        "fields": fields,
        "price_history": [{"date": "2027-01-02", "close": price}],
    }


def _write_raw(tmp_path: Path, stocks: list[dict], name: str = "2027-01-02.json") -> Path:
    raw_path = tmp_path / name
    raw_path.write_text(
        json.dumps(
            {
                "snapshot_date": "2027-01-02",
                "fetched_at": "2027-01-02T08:20:00+00:00",
                "source": "yfinance",
                "universe_size": len(stocks),
                "stocks": stocks,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    return raw_path


def test_repo_gate_hash_and_zero_seed_pass():
    gate_ok, gate_issues = verify_gate_integrity()
    assert gate_ok, f"Unexpected gate issues: {gate_issues}"
    seed_ok, seed_issues = verify_seed_integrity()
    assert seed_ok, f"Unexpected seed issues: {seed_issues}"
    assert len(compute_gates_sha256()) == 64


def test_rule9_blocks_unapproved_gate_change_and_publish(tmp_path):
    gates_path, lock_path = _write_gates_pair(tmp_path)
    # Tamper gates.json without updating lockfile
    tampered = json.loads(gates_path.read_text(encoding="utf-8"))
    tampered["valuation"]["perMax"] = 20
    gates_path.write_text(json.dumps(tampered, indent=2), encoding="utf-8")

    ok, issues = verify_gate_integrity(gates_path=gates_path, lock_path=lock_path)
    assert not ok
    assert any("SHA-256 mismatch" in msg for msg in issues)

    raw_path = _write_raw(tmp_path, [_clean_stock()])
    overrides_path = tmp_path / "overrides.json"
    overrides_path.write_text("[]", encoding="utf-8")

    res = audit_snapshot(
        raw_path=raw_path,
        gates_path=gates_path,
        lock_path=lock_path,
        overrides_path=overrides_path,
        report_out_path=tmp_path / "audit.md",
    )
    assert res.blocking_failed
    assert not res.gate_ok
    assert any(res.flags_by_rule[9])

    with pytest.raises(RuntimeError, match="Publish blocked"):
        publish_snapshot(
            raw_path=raw_path,
            audit_report_path=tmp_path / "audit.md",
            gates_path=gates_path,
            lock_path=lock_path,
            overrides_path=overrides_path,
            out_snapshot_path=tmp_path / "out.json",
        )


def test_rule10_detects_invented_seed_capital(tmp_path):
    fake_portfolio = tmp_path / "portfolio.service.ts"
    fake_portfolio.write_text(
        """
export function defaultInitialState(): PortfolioState {
  return {
    transactions: [],
    dividends: [],
    latestPrices: {},
    targets: [],
    settings: {
      accountType: 'cash',
      capital: 4000,
      cashBalance: 1271,
    },
  };
}
""",
        encoding="utf-8",
    )
    ok, issues = verify_seed_integrity(portfolio_service_ts=fake_portfolio)
    assert not ok
    assert any("capital: null" in i for i in issues)
    assert any("4000" in i for i in issues)


def test_rules_1_to_8_overrides_and_second_source_spot_check(tmp_path):
    gates_path, lock_path = _write_gates_pair(tmp_path)
    overrides_path = tmp_path / "overrides.json"
    overrides_path.write_text(
        json.dumps(
            [
                {
                    "code": "2488",
                    "field": "per",
                    "rawValue": 0.36,
                    "overrideValue": 9.3103,
                    "reason": "Yahoo trailingPE wrong; price / FY Basic EPS",
                    "approvedBy": "KN",
                    "date": "2027-01-01",
                }
            ]
        ),
        encoding="utf-8",
    )

    # Stock 1: 1295 clean except slight mcap drift -> Rule 2 FLAG, missing pnta -> Rule 7 FLAG, payout>100 -> Rule 6
    s1 = _clean_stock(
        "1295.KL",
        sharesOutstanding=25_000_000_000,  # >2% drift vs marketCap -> Rule 2 FLAG
        payout_ratio=1.15,  # >100% without note & >10pp vs yield*per -> Rule 1 + Rule 6
        price_to_nta=None,  # Rule 7 FLAG for 5★ stock
        roe=0.10,  # exact gate boundary -> Rule 5 NOTE (since UI ~ exists)
        fiftyTwoWeekHigh=4.40,  # Price RM4.67 above 52W high -> Rule 6 FLAG
    )
    # Stock 2: 2488 tests Rule 3 approved override
    s2 = _clean_stock(
        "2488.KL",
        per=0.36,
        fyBasicEps=0.45,  # 4.67/0.45=10.38 vs 9.31 (10.3% < 15% diff -> passes Rule 3 EPS check)
    )
    raw_path = _write_raw(tmp_path, [s1, s2])

    # Previous snapshot with same price but payout=0.50 -> Rule 8 catches >1% shift at flat price!
    prev_snap = tmp_path / "prev.json"
    prev_snap.write_text(
        json.dumps(
            {
                "snapshot_version": "20270101-0000",
                "stocks": [
                    {
                        "ticker": "1295.KL",
                        "price": 4.67,
                        "payout_ratio": 0.50,
                        "stars": 5,
                        "valuation_pass": True,
                    }
                ],
            }
        ),
        encoding="utf-8",
    )

    # Second-source file: 1295 pending template (null values), 2488 mismatched price
    sec_src = tmp_path / "second_source.json"
    sec_src.write_text(
        json.dumps(
            {
                "stocks": {
                    "1295.KL": {"price": None, "eps": None, "dps": None, "notes": "Pending manual check"},
                    "2488.KL": {"price": 5.10, "eps": 0.50, "dps": 0.21, "source": "Bursa Q3"},
                }
            }
        ),
        encoding="utf-8",
    )

    res = audit_snapshot(
        raw_path=raw_path,
        gates_path=gates_path,
        lock_path=lock_path,
        overrides_path=overrides_path,
        prev_snapshot_path=prev_snap,
        second_source_path=sec_src,
        report_out_path=tmp_path / "audit.md",
    )
    assert not res.blocking_failed
    assert res.flags_by_rule[1]  # Payout reconciliation
    assert res.flags_by_rule[2]  # Market cap drift
    assert any(f["severity"] == "OVERRIDDEN (KN)" for f in res.flags_by_rule[3])
    assert any(f["severity"] == "NOTE" for f in res.flags_by_rule[5])
    assert res.flags_by_rule[6]  # Payout > 100%
    assert res.flags_by_rule[7]  # Missing p/nta on 5★
    assert res.flags_by_rule[8]  # Snapshot diff without price movement

    ss_by_ticker = {r["ticker"]: r for r in res.second_source_rows}
    assert ss_by_ticker["1295.KL"]["status"] == "PENDING"
    assert ss_by_ticker["2488.KL"]["status"] == "FLAG"

    out_snap, checklist = publish_snapshot(
        raw_path=raw_path,
        audit_report_path=tmp_path / "audit.md",
        gates_path=gates_path,
        lock_path=lock_path,
        overrides_path=overrides_path,
        out_snapshot_path=tmp_path / "coldeye_snapshot.json",
        now_utc=datetime(2027, 1, 2, 10, 0, tzinfo=timezone.utc),
    )
    assert out_snap.exists()
    assert "Version: v20270102-1000" in checklist
    payload = json.loads(out_snap.read_text(encoding="utf-8"))
    assert len(payload["stocks"]) == 2
    assert payload["klci_benchmark"]["symbol"] == "^KLSE"
    assert payload["klci_benchmark"]["current_close"] > 0
    by_t = {s["ticker"]: s for s in payload["stocks"]}
    assert by_t["2488.KL"]["per"] == pytest.approx(9.3103)
    assert "approved override" in by_t["2488.KL"]["per_source"]
    assert any("KN" in note for note in by_t["2488.KL"]["raw_audit_notes"])
