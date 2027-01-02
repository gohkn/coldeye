"""
Configuration for the Cold Eye Screener.

All thresholds, ticker universe, and runtime knobs live here so users can
tune the screener without touching core logic. Values default to those
derived from Cold Eye's《三十年股票投资心得》 framework.
"""

from __future__ import annotations

import hashlib
import json
import os
from dataclasses import dataclass, field
from pathlib import Path

_FALLBACK_GATES: dict[str, dict[str, float | int]] = {
    "pillars": {
        "roeMin": 10,
        "revCagrMin": 3,
        "epsCagrMin": 5,
        "profitableYearsMin": 4,
        "deMax": 1.0,
        "mcapMinRM": 1_000_000_000,
    },
    "valuation": {
        "perMax": 15.0,
        "yieldMin": 4,
        "yieldMax": 15,
        "payoutMin": 40,
        "payoutMax": 80,
        "pntaMax": 2.5,
    },
}


def repo_root(start: Path | None = None) -> Path:
    """Locate the Cold Eye repository root containing config/gates.json."""
    cur = (start or Path(__file__)).resolve()
    for parent in (cur, *cur.parents):
        if (parent / "config" / "gates.json").exists():
            return parent
    return Path(__file__).resolve().parents[2]


def load_approved_gates(gates_path: Path | None = None) -> dict[str, dict[str, float | int]]:
    """Load threshold gates from canonical config/gates.json."""
    path = gates_path or (repo_root() / "config" / "gates.json")
    if path.exists():
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and "pillars" in data and "valuation" in data:
            return data
    return _FALLBACK_GATES


def compute_gates_sha256(gates_path: Path | None = None) -> str:
    """Return lowercase SHA-256 hex digest of config/gates.json."""
    path = gates_path or (repo_root() / "config" / "gates.json")
    return hashlib.sha256(path.read_bytes()).hexdigest()


_GATES = load_approved_gates()
_PILLARS = _GATES["pillars"]
_VALUATION = _GATES["valuation"]

# ─────────────────────────────────────────────────────────────────────────────
# Default ticker universe — Bursa Malaysia large/mid caps
# All KLSE tickers require the `.KL` suffix on Yahoo Finance
# ─────────────────────────────────────────────────────────────────────────────

DEFAULT_TICKERS: list[str] = [
    # Banking & Finance — Cold Eye's favorite sector
    "1155.KL",  # Maybank          (冷眼极品股之一)
    "1295.KL",  # Public Bank      (冷眼极品股之一)
    "1023.KL",  # CIMB Group
    "1066.KL",  # RHB Bank
    "5819.KL",  # Hong Leong Bank
    "1082.KL",  # Hong Leong Financial Group
    "5185.KL",  # Affin Bank
    "2488.KL",  # Alliance Bank
    "5258.KL",  # Bank Islam Malaysia
    "1015.KL",  # AMMB Holdings (AmBank)
    "1818.KL",  # Bursa Malaysia
    "1171.KL",  # MBSB
    # Utilities & Telco
    "5347.KL",  # Tenaga Nasional
    "5209.KL",  # Gas Malaysia
    "6033.KL",  # Petronas Gas
    "4677.KL",  # YTL Corp
    "6742.KL",  # YTL Power
    "5031.KL",  # Time dotCom
    "6012.KL",  # Maxis
    "4863.KL",  # Telekom Malaysia
    "6947.KL",  # CelcomDigi
    # Consumer & Healthcare
    "4197.KL",  # Sime Darby
    "4065.KL",  # PPB Group
    "4707.KL",  # Nestle Malaysia
    "3026.KL",  # Dutch Lady
    "3689.KL",  # Fraser & Neave (F&N)
    "3719.KL",  # Carlsberg
    "3255.KL",  # Heineken
    "7084.KL",  # QL Resources
    "5296.KL",  # Mr D.I.Y. Group
    "5168.KL",  # Hartalega
    "5878.KL",  # KPJ Healthcare
    "5225.KL",  # IHH Healthcare
    # Plantations
    "2089.KL",  # United Plantations
    "5285.KL",  # SD Guthrie
    "1961.KL",  # IOI Corp
    "2445.KL",  # Kuala Lumpur Kepong
    # Oil & Gas, Technology & Industrials
    "5681.KL",  # Petronas Dagangan
    "5183.KL",  # Petronas Chemicals
    "7277.KL",  # Dialog Group
    "3816.KL",  # MISC Berhad
    "5246.KL",  # Westports
    "8869.KL",  # Press Metal Aluminium
    "3034.KL",  # Hap Seng Consolidated
    "5398.KL",  # Gamuda
    "6888.KL",  # Axiata
    "0166.KL",  # Inari Amertron
    # REITs & Property
    "5235SS.KL",  # KLCC Property Holdings
    "5106.KL",  # IGB REIT
    "5212.KL",  # Pavilion REIT
    "5176.KL",  # Sunway REIT
    "5180.KL",  # CapitaLand Malaysia Trust
]


@dataclass(frozen=True)
class ColdEyeConfig:
    """
    Screening thresholds — loaded from canonical config/gates.json.

    Tweak via constructor, environment variables, or an approved YAML file.
    """

    # ⭐ 1 — Management (proxy via profitability)
    min_roe: float = float(_PILLARS["roeMin"]) / 100.0  # ≥ 10%

    # ⭐ 2 — Growth
    min_revenue_cagr: float = float(_PILLARS["revCagrMin"]) / 100.0  # ≥ 3% revenue CAGR
    min_eps_cagr: float = float(_PILLARS["epsCagrMin"]) / 100.0  # ≥ 5% EPS CAGR

    # ⭐ 3 — Earnings stability
    min_profitable_years: int = int(_PILLARS["profitableYearsMin"])

    # ⭐ 4 — Financial strength
    max_debt_to_equity: float = float(_PILLARS["deMax"])
    min_free_cash_flow: float = 0.0

    # ⭐ 5 — Scale / enduring demand
    min_market_cap_myr: float = float(_PILLARS["mcapMinRM"])  # RM 1 billion

    # Cold Eye valuation rules
    max_per: float = float(_VALUATION["perMax"])
    min_dividend_yield: float = float(_VALUATION["yieldMin"]) / 100.0
    max_dividend_yield: float = float(_VALUATION["yieldMax"]) / 100.0
    min_payout_ratio: float = float(_VALUATION["payoutMin"]) / 100.0
    max_payout_ratio: float = float(_VALUATION["payoutMax"]) / 100.0
    max_price_to_nta: float = float(_VALUATION["pntaMax"])

    # Runtime
    api_sleep_sec: float = 0.5  # politeness delay
    history_lookback_years: int = 5
    output_dir: Path = field(default_factory=lambda: Path("./data"))
    tickers: list[str] = field(default_factory=lambda: list(DEFAULT_TICKERS))

    # Output & overrides
    winners_csv: str = "coldeye_winners.csv"
    full_csv: str = "coldeye_full.csv"
    overrides_file: Path | None = None

    @classmethod
    def from_env(cls) -> ColdEyeConfig:
        """Load with environment variable overrides (COLDEYE_MIN_ROE, etc.)."""
        kwargs: dict = {}
        for fld in cls.__dataclass_fields__.values():
            env_key = f"COLDEYE_{fld.name.upper()}"
            if env_key in os.environ:
                raw = os.environ[env_key]
                if fld.type in (float, "float"):
                    kwargs[fld.name] = float(raw)
                elif fld.type in (int, "int"):
                    kwargs[fld.name] = int(raw)
                elif fld.type in (Path, "Path", "Path | None"):
                    kwargs[fld.name] = Path(raw) if raw else None
                elif fld.name == "tickers":
                    kwargs[fld.name] = [t.strip() for t in raw.split(",") if t.strip()]
                else:
                    kwargs[fld.name] = raw
        return cls(**kwargs)

    @classmethod
    def from_yaml(cls, path: Path | str) -> ColdEyeConfig:
        """Load from a YAML config file."""
        import yaml

        with open(path, encoding="utf-8") as f:
            data = yaml.safe_load(f) or {}

        if "output_dir" in data:
            data["output_dir"] = Path(data["output_dir"])
        if "overrides_file" in data and data["overrides_file"]:
            data["overrides_file"] = Path(data["overrides_file"])
        return cls(**data)
