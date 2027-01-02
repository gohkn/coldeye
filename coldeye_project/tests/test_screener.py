"""
Unit tests for the Cold Eye screener.

These tests cover the pure-Python logic only (helpers + evaluate) so they
run offline without yfinance hits.
"""

from __future__ import annotations

import pytest

from coldeye.config import ColdEyeConfig
from coldeye.screener import (
    ColdEyeMetrics,
    _cagr,
    _normalize_de,
    _normalize_yield,
    _safe_float,
    evaluate,
)

# ─── helpers ────────────────────────────────────────────────────────────────


class TestSafeFloat:
    def test_valid_number(self):
        assert _safe_float(3.14) == 3.14
        assert _safe_float("2.5") == 2.5

    def test_none(self):
        assert _safe_float(None) is None

    def test_nan(self):
        assert _safe_float(float("nan")) is None

    def test_inf(self):
        assert _safe_float(float("inf")) is None

    def test_invalid_string(self):
        assert _safe_float("abc") is None


class TestNormalizeYield:
    def test_decimal_form(self):
        # 4.5% already as decimal
        assert _normalize_yield(0.045) == 0.045

    def test_percent_form(self):
        # 4.5% as percent
        assert _normalize_yield(4.5) == 0.045

    def test_none(self):
        assert _normalize_yield(None) is None

    def test_boundary(self):
        # Yields above 1.0 (100%) treated as percent form
        assert _normalize_yield(1.5) == 0.015


class TestNormalizeDE:
    def test_percent_form(self):
        # yfinance reports 75.3 meaning 0.753
        assert _normalize_de(75.3) == pytest.approx(0.753)

    def test_decimal_form(self):
        # Already a decimal
        assert _normalize_de(0.5) == 0.5

    def test_none(self):
        assert _normalize_de(None) is None


class TestCAGR:
    def test_basic_growth(self):
        # 100 → 121 over 2 years = 10% CAGR
        assert _cagr(100, 121, 2) == pytest.approx(0.1, rel=1e-3)

    def test_no_growth(self):
        assert _cagr(100, 100, 5) == 0.0

    def test_negative_start(self):
        # Can't compute CAGR with sign change
        assert _cagr(-10, 100, 3) is None

    def test_none_inputs(self):
        assert _cagr(None, 100, 3) is None
        assert _cagr(100, None, 3) is None

    def test_zero_years(self):
        assert _cagr(100, 200, 0) is None


# ─── evaluate() — the core scoring logic ────────────────────────────────────


@pytest.fixture
def default_config() -> ColdEyeConfig:
    return ColdEyeConfig()


@pytest.fixture
def perfect_stock() -> ColdEyeMetrics:
    """A hypothetical stock that should earn all 5 stars + pass valuation."""
    return ColdEyeMetrics(
        ticker="TEST.KL",
        name="Perfect Test Co",
        price=10.0,
        market_cap=5_000_000_000,
        roe=0.15,
        revenue_cagr=0.08,
        eps_cagr=0.10,
        profitable_years=10,
        debt_to_equity=0.5,
        free_cash_flow=500_000_000,
        per=12.0,
        dividend_yield=0.05,
        payout_ratio=0.60,
    )


class TestEvaluate:
    def test_perfect_stock_gets_5_stars(self, perfect_stock, default_config):
        m = evaluate(perfect_stock, default_config)
        assert m.stars == 5
        assert m.valuation_pass is True
        assert all(m.star_breakdown.values())

    def test_low_roe_loses_star_1(self, perfect_stock, default_config):
        perfect_stock.roe = 0.05  # below 10% threshold
        m = evaluate(perfect_stock, default_config)
        assert m.stars == 4
        assert m.star_breakdown["star1_management"] is False

    def test_no_growth_loses_star_2(self, perfect_stock, default_config):
        perfect_stock.eps_cagr = 0.01  # below 5%
        m = evaluate(perfect_stock, default_config)
        assert m.star_breakdown["star2_growth"] is False

    def test_unstable_earnings_loses_star_3(self, perfect_stock, default_config):
        perfect_stock.profitable_years = 2
        m = evaluate(perfect_stock, default_config)
        assert m.star_breakdown["star3_stability"] is False

    def test_high_debt_loses_star_4(self, perfect_stock, default_config):
        perfect_stock.debt_to_equity = 1.5
        m = evaluate(perfect_stock, default_config)
        assert m.star_breakdown["star4_financial_strength"] is False

    def test_negative_fcf_loses_star_4(self, perfect_stock, default_config):
        perfect_stock.free_cash_flow = -1_000_000
        m = evaluate(perfect_stock, default_config)
        assert m.star_breakdown["star4_financial_strength"] is False

    def test_small_cap_loses_star_5(self, perfect_stock, default_config):
        perfect_stock.market_cap = 500_000_000  # under RM 1B
        m = evaluate(perfect_stock, default_config)
        assert m.star_breakdown["star5_scale"] is False

    def test_high_per_fails_valuation(self, perfect_stock, default_config):
        perfect_stock.per = 25.0  # above 15
        m = evaluate(perfect_stock, default_config)
        assert m.valuation_pass is False

    def test_low_yield_fails_valuation(self, perfect_stock, default_config):
        perfect_stock.dividend_yield = 0.02  # below 4%
        m = evaluate(perfect_stock, default_config)
        assert m.valuation_pass is False

    def test_excessive_yield_flagged_as_trap(self, perfect_stock, default_config):
        # 20% yield → likely yield-trap, should fail
        perfect_stock.dividend_yield = 0.20
        m = evaluate(perfect_stock, default_config)
        assert m.valuation_pass is False

    def test_payout_ratio_too_high_fails(self, perfect_stock, default_config):
        # 95% payout means little buffer for downturns
        perfect_stock.payout_ratio = 0.95
        m = evaluate(perfect_stock, default_config)
        assert m.valuation_pass is False

    def test_missing_data_loses_stars(self, default_config):
        empty = ColdEyeMetrics(ticker="EMPTY.KL")
        m = evaluate(empty, default_config)
        assert m.stars == 0
        assert m.valuation_pass is False


# ─── config ──────────────────────────────────────────────────────────────────


class TestConfig:
    def test_default_values(self):
        cfg = ColdEyeConfig()
        assert cfg.min_roe == 0.10
        assert cfg.max_per == 15.0
        assert cfg.max_debt_to_equity == 1.0

    def test_env_override(self, monkeypatch):
        monkeypatch.setenv("COLDEYE_MIN_ROE", "0.15")
        monkeypatch.setenv("COLDEYE_MAX_PER", "20.0")
        cfg = ColdEyeConfig.from_env()
        assert cfg.min_roe == 0.15
        assert cfg.max_per == 20.0

    def test_env_tickers_override(self, monkeypatch):
        monkeypatch.setenv("COLDEYE_TICKERS", "1295.KL,1155.KL,1023.KL")
        cfg = ColdEyeConfig.from_env()
        assert cfg.tickers == ["1295.KL", "1155.KL", "1023.KL"]


class TestSourceEnhancements:
    def test_bank_star4_adjustment(self):
        cfg = ColdEyeConfig()
        maybank = ColdEyeMetrics(
            ticker="1155.KL",
            sector="Financial Services",
            roe=0.1178,
            revenue_cagr=0.1033,
            eps_cagr=0.0972,
            profitable_years=4,
            debt_to_equity=0.56,
            free_cash_flow=-16_020_000_000,
            market_cap=126_520_000_000,
        )
        res = evaluate(maybank, cfg)
        assert res.stars == 5
        assert res.star_breakdown["star4_financial_strength"] is True
        assert "FCF N/A (exempt)" in res.notes

    def test_balance_sheet_and_cashflow_extractors(self):
        import pandas as pd

        from coldeye.screener import _extract_balance_sheet_metrics, _extract_cashflow_fcf

        bs = pd.DataFrame(
            {"2025": [1000.0, 250.0, 100.0, 50.0]},
            index=["Stockholders Equity", "Total Debt", "Goodwill", "Intangible Assets"],
        )
        de, nta_ps, p_nta = _extract_balance_sheet_metrics(bs, shares=100.0, price=17.0)
        assert de == pytest.approx(0.25)
        assert nta_ps == pytest.approx(8.5)
        assert p_nta == pytest.approx(2.0)

        cf = pd.DataFrame(
            {"2025": [500.0, -120.0]},
            index=["Operating Cash Flow", "Capital Expenditure"],
        )
        assert _extract_cashflow_fcf(cf) == pytest.approx(380.0)

    def test_overrides_yaml_application(self, tmp_path):
        from coldeye.screener import apply_overrides, load_overrides

        ov_file = tmp_path / "overrides.yaml"
        ov_file.write_text("1295.KL:\n  profitable_years: 5\n  notes: verified\n", encoding="utf-8")
        overrides = load_overrides(ov_file)

        m = ColdEyeMetrics(ticker="1295.KL", profitable_years=4)
        apply_overrides(m, overrides)
        assert m.profitable_years == 5
        assert m.notes == "verified"

    def test_insufficient_data_status(self):
        cfg = ColdEyeConfig()
        incomplete = ColdEyeMetrics(
            ticker="9999.KL",
            roe=0.14,
            per=None,
            dividend_yield=0.05,
            payout_ratio=None,
        )
        res = evaluate(incomplete, cfg)
        assert res.valuation_pass is False
        assert res.valuation_status == "insufficient"
        assert res.data_sufficient is False

    def test_default_tickers_valid_and_unique(self):
        from coldeye.config import DEFAULT_TICKERS

        assert len(DEFAULT_TICKERS) == 52
        assert len(set(DEFAULT_TICKERS)) == len(DEFAULT_TICKERS)
        assert all(t.endswith(".KL") for t in DEFAULT_TICKERS)
        assert "1818.KL" in DEFAULT_TICKERS  # Bursa Malaysia
        assert "5258.KL" in DEFAULT_TICKERS  # Bank Islam Malaysia

    def test_data_warnings_flags_payout_vs_yield_per_gap(self):
        cfg = ColdEyeConfig()
        # 12pp gap should trigger tightened >10pp warning
        m = ColdEyeMetrics(
            ticker="3026.KL",
            sector="Consumer Defensive",
            dividend_yield=0.0268,
            per=14.63,  # implied = 39.21%
            payout_ratio=0.268,  # gap = 12.4pp > 10pp
        )
        res = evaluate(m, cfg)
        assert res.data_warnings
        assert any("Payout" in w and "10pp" in w for w in res.data_warnings)

        # 8pp gap (5-10pp) triggers soft basis_notes without hard ⚠ warning
        m_soft = ColdEyeMetrics(
            ticker="1015.KL",
            sector="Financial Services",
            dividend_yield=0.0455,
            per=10.3125,  # implied = 46.92%
            payout_ratio=0.5488,  # gap = 7.96pp
        )
        res_soft = evaluate(m_soft, cfg)
        assert not res_soft.data_warnings
        assert any("Basis differs" in n for n in res_soft.basis_notes)

    def test_extract_dividend_quality_helper(self):
        import pandas as pd

        from coldeye.screener import _extract_dividend_quality

        idx = pd.to_datetime(
            ["2021-06-01", "2022-06-01", "2023-06-01", "2024-06-01", "2025-06-01", "2026-06-01"]
        )
        divs = pd.Series([0.20, 0.20, 0.21, 0.22, 0.24, 0.25], index=idx)
        streak, cagr5 = _extract_dividend_quality(divs, current_year=2027)
        assert streak == 6
        assert cagr5 == pytest.approx((0.25 / 0.20) ** (1 / 5) - 1, abs=1e-4)

    def test_roe_display_precision_passes_at_boundary(self):
        cfg = ColdEyeConfig()
        # 0.099989995 displays as 10.00% and must pass >= 10.00%
        m = ColdEyeMetrics(
            ticker="2488.KL",
            sector="Financial Services",
            roe=0.099989995,
            revenue_cagr=0.05,
            eps_cagr=0.05,
            profitable_years=4,
            debt_to_equity=0.30,
            market_cap=7_000_000_000,
        )
        res = evaluate(m, cfg)
        assert res.star_breakdown["star1_management"] is True
        assert res.stars == 5

    def test_extreme_per_warning_and_p_nta_gate(self):
        cfg = ColdEyeConfig()
        m = ColdEyeMetrics(
            ticker="TEST.KL",
            per=1.2,
            dividend_yield=0.05,
            payout_ratio=0.60,
            price_to_nta=3.1,
        )
        res = evaluate(m, cfg)
        assert res.valuation_pass is False
        assert any("Extreme PER" in w for w in res.data_warnings)

    def test_extract_cash_dividend_payout_helper(self):
        import pandas as pd

        from coldeye.screener import _extract_cash_dividend_payout

        inc = pd.DataFrame({"2026": [4_500_000.0]}, index=["Net Income"])
        cf = pd.DataFrame({"2026": [-2_000_000.0]}, index=["Cash Dividends Paid"])
        assert _extract_cash_dividend_payout(inc, cf) == pytest.approx(2_000_000.0 / 4_500_000.0)
