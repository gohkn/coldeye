"""Unit tests for the stock news consolidator (`coldeye.news`) and `/api/news`."""

from __future__ import annotations

import coldeye.news as news_mod
from coldeye.api import create_app
from coldeye.config import ColdEyeConfig


def _route_endpoints(app):
    return {route.path: route.endpoint for route in app.routes if hasattr(route, "endpoint")}


def test_clean_search_name_and_official_links():
    assert news_mod._clean_search_name("1295.KL", "Public Bank Berhad") == "Public Bank"
    assert news_mod._clean_search_name("1155.KL", "Malayan Banking Berhad") == "Maybank"
    links = news_mod.official_links_for_ticker("1295")
    assert "company=1295" in links["bursa"]
    assert "/quote/1295.KL/news/" in links["yahoo"]
    assert "/view/1295" in links["klse_screener"]


def test_fetch_stock_news_deduplicates_and_sorts_newest_first(monkeypatch):
    monkeypatch.setattr(
        news_mod,
        "_parse_yfinance_news",
        lambda ticker, stock_name, limit=8: [
            {
                "id": "yf-1",
                "ticker": ticker,
                "code": "1295",
                "stock_name": stock_name,
                "title": "Public Bank announces interim dividend for FY2026",
                "summary": "Interim payout declared.",
                "url": "https://example.com/pbb-dividend",
                "publisher": "The Star",
                "published_at": "2027-01-01T08:00:00+00:00",
                "source_type": "yfinance",
            }
        ],
    )
    monkeypatch.setattr(
        news_mod,
        "_parse_google_news_rss",
        lambda ticker, stock_name, limit=8, window="60d", timeout_sec=8.0: [
            {
                "id": "rss-dup",
                "ticker": ticker,
                "code": "1295",
                "stock_name": stock_name,
                "title": "Public Bank announces interim dividend for FY2026",
                "summary": "",
                "url": "https://news.google.com/dup",
                "publisher": "The Star",
                "published_at": "2027-01-01T08:00:00+00:00",
                "source_type": "google_news_rss",
            },
            {
                "id": "rss-2",
                "ticker": ticker,
                "code": "1295",
                "stock_name": stock_name,
                "title": "Public Bank targets steady loan growth in 2027",
                "summary": "",
                "url": "https://news.google.com/loan-growth",
                "publisher": "The Edge Malaysia",
                "published_at": "2027-01-02T01:00:00+00:00",
                "source_type": "google_news_rss",
            },
        ],
    )

    res = news_mod.fetch_stock_news("1295.KL", "Public Bank Berhad", limit=6)
    assert res["code"] == "1295"
    assert len(res["items"]) == 2
    assert res["items"][0]["id"] == "rss-2"  # newer timestamp sorted first
    assert res["items"][1]["id"] == "yf-1"


def test_parse_google_news_rss_filters_quote_spam(monkeypatch):
    rss_xml = b"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item>
    <title>Public Bank Berhad (1295.KL) stock price, news, quote - Yahoo Finance</title>
    <link>https://news.google.com/spam</link>
    <pubDate>Mon, 12 Jun 2017 08:49:42 GMT</pubDate>
    <source url="https://sg.finance.yahoo.com">Yahoo Finance</source>
  </item>
  <item>
    <title>Public Bank quarterly net profit rises 4.2% - The Edge Malaysia</title>
    <link>https://news.google.com/real</link>
    <pubDate>Thu, 01 Jan 2027 10:00:00 GMT</pubDate>
    <source url="https://theedgemalaysia.com">The Edge Malaysia</source>
  </item>
</channel></rss>"""

    class _FakeResp:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return rss_xml

    monkeypatch.setattr(news_mod.urllib.request, "urlopen", lambda req, timeout=8.0: _FakeResp())
    items = news_mod._parse_google_news_rss("1295.KL", "Public Bank Berhad", limit=5)
    assert len(items) == 1
    assert items[0]["title"] == "Public Bank quarterly net profit rises 4.2%"
    assert items[0]["publisher"] == "The Edge Malaysia"
    assert items[0]["published_at"].startswith("2027-01-01T10:00:00")


def test_api_news_endpoint_caches_and_slices_limit(tmp_path, monkeypatch):
    calls: list[list[str]] = []

    def _fake_consolidated(tickers=None, limit_per_ticker=6, **kwargs):
        calls.append(list(tickers or []))
        return {
            "generated_at": "2027-01-02T09:50:00+00:00",
            "source": "test",
            "sources_checked": ["yfinance", "google_news_rss"],
            "ticker_count": len(tickers or []),
            "article_count": 2 * len(tickers or []),
            "tickers": {
                t: {
                    "ticker": t,
                    "code": t.replace(".KL", ""),
                    "name": f"Test {t}",
                    "links": news_mod.official_links_for_ticker(t),
                    "items": [
                        {
                            "id": f"{t}-1",
                            "ticker": t,
                            "code": t.replace(".KL", ""),
                            "stock_name": f"Test {t}",
                            "title": f"{t} headline 1",
                            "summary": "",
                            "url": f"https://example.com/{t}/1",
                            "publisher": "The Edge",
                            "published_at": "2027-01-02T08:00:00+00:00",
                            "source_type": "google_news_rss",
                        },
                        {
                            "id": f"{t}-2",
                            "ticker": t,
                            "code": t.replace(".KL", ""),
                            "stock_name": f"Test {t}",
                            "title": f"{t} headline 2",
                            "summary": "",
                            "url": f"https://example.com/{t}/2",
                            "publisher": "The Star",
                            "published_at": "2027-01-01T08:00:00+00:00",
                            "source_type": "yfinance",
                        },
                    ],
                }
                for t in (tickers or [])
            },
        }

    monkeypatch.setattr("coldeye.api.fetch_consolidated_news", _fake_consolidated)
    cfg = ColdEyeConfig(output_dir=tmp_path)
    endpoints = _route_endpoints(create_app(cfg))

    res1 = endpoints["/api/news"](tickers="1295,1066.KL", limit=5, refresh=False)
    assert res1["ticker_count"] == 2
    assert list(res1["tickers"].keys()) == ["1295.KL", "1066.KL"]
    assert len(calls) == 1

    # Smaller limit hits warm cache without re-fetching
    res2 = endpoints["/api/news"](tickers="1295.KL,1066.KL", limit=1, refresh=False)
    assert len(calls) == 1
    assert len(res2["tickers"]["1295.KL"]["items"]) == 1
