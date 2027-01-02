import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from export_snapshot import _build_track_record, build_snapshot_payload  # noqa: E402


def test_export_snapshot_preserves_baselines_and_changelog_history():
    prior_payload = {
        "universe_policy": "Custom validated 52-stock core policy.",
        "track_record": [
            {
                "ticker": "1295.KL",
                "name": "Public Bank Berhad",
                "stars": 5,
                "baseline_date": "2027-01-01",
                "baseline_price": 4.67,
                "current_price": 4.67,
                "dividend_yield": 0.045,
                "per": 12.6,
            }
        ],
        "changelog": [
            {
                "version": "20270102-0820",
                "date": "2027-01-02 08:20 UTC",
                "summary": "Prior historical entry.",
            }
        ],
    }
    records = [
        {
            "ticker": "1295.KL",
            "name": "Public Bank Berhad",
            "stars": 5,
            "valuation_pass": True,
            "price": 5.05,
            "dividend_yield": 0.042,
            "per": 13.4,
        },
        {
            "ticker": "1023.KL",
            "name": "CIMB Group Holdings Berhad",
            "stars": 5,
            "valuation_pass": True,
            "price": 8.00,
            "dividend_yield": 0.050,
            "per": 11.2,
        },
    ]

    track = _build_track_record(records, prior_payload["track_record"])
    assert len(track) == 2
    assert track[0]["ticker"] == "1295.KL"
    assert track[0]["baseline_date"] == "2027-01-01"
    assert track[0]["baseline_price"] == 4.67
    assert track[0]["current_price"] == 5.05

    now = datetime(2027, 1, 9, 1, 0, tzinfo=timezone.utc)
    payload = build_snapshot_payload(records, prior_payload=prior_payload, now_utc=now)
    assert payload["snapshot_version"] == "20270109-0100"
    assert payload["universe_policy"] == "Custom validated 52-stock core policy."
    assert len(payload["changelog"]) == 2
    assert payload["changelog"][0]["version"] == "20270109-0100"
    assert payload["changelog"][1]["version"] == "20270102-0820"
