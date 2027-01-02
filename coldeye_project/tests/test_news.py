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
    assert news_mod._clean_search_name("1961.KL", "IOI Corporation Berhad") == "IOI Corp"
    assert news_mod.upgrade_https_url("http://www.theedgemalaysia.com/news") == "https://www.theedgemalaysia.com/news"
    links = news_mod.official_links_for_ticker("1295")
    assert "company=1295" in links["bursa"]
    assert "/quote/1295.KL/news/" in links["yahoo"]
    assert "/view/1295" in links["klse_screener"]


def test_entity_disambiguation_and_roundup_classification():
    # Reject sister company IOI Properties under IOI Corp (1961.KL)
    assert not news_mod.matches_stock_disambiguation(
        "1961.KL",
        "IOI Corporation Berhad",
        "Singapore: IOI Properties Group tightens grip on Singapore CBD",
    )
    assert news_mod.matches_stock_disambiguation(
        "1961.KL",
        "IOI Corporation Berhad",
        "IOI Corp 1Q net profit rises 3% on plantation earnings",
    )

    # Reject Public Financial Holdings / third-party RHB Research notes
    assert not news_mod.matches_stock_disambiguation(
        "1295.KL",
        "Public Bank Berhad",
        "Public Financial Holdings Shareholders Approve Privatisation Scheme",
    )
    assert not news_mod.matches_stock_disambiguation(
        "1066.KL",
        "RHB Bank Berhad",
        "Gamuda maintains BUY call - RHB Research",
    )
    assert news_mod.matches_stock_disambiguation(
        "1066.KL",
        "RHB Bank Berhad",
        "RHB Bank logs lower 3Q profit as bond yields weigh",
    )

    # Roundup classification
    assert news_mod.classify_tag_type("Genting, CB Industrial, Gamuda, Scientex, Apollo Food, HCK") == "roundup"
    assert news_mod.classify_tag_type("Public Bank declares 10.5 sen interim dividend") == "single_stock"


def test_event_clustering_merges_same_event_across_publishers(monkeypatch):
    monkeypatch.setattr(
        news_mod,
        "_parse_yfinance_news",
        lambda ticker, stock_name, limit=8: [
            {
                "id": "yf-mb-1",
                "ticker": ticker,
                "code": "1155",
                "stock_name": stock_name,
                "title": "Malaysia's Maybank restricts web banking in Singapore after cyberattack",
                "summary": "Web banking restricted briefly after cyberattack.",
                "url": "https://example.com/mb-yf",
                "publisher": "Yahoo Finance",
                "published_at": "2026-12-28T06:00:00+00:00",
                "source_type": "yfinance",
                "tag_type": "single_stock",
            }
        ],
    )
    monkeypatch.setattr(
        news_mod,
        "_parse_google_news_rss",
        lambda ticker, stock_name, limit=8, window="90d", timeout_sec=8.0, announcements_only=False: []
        if announcements_only
        else [
            {
                "id": "rss-mb-2",
                "ticker": ticker,
                "code": "1155",
                "stock_name": stock_name,
                "title": "Singapore cyber breach led to unauthorised transfers, says Maybank",
                "summary": "",
                "url": "https://news.google.com/mb2",
                "publisher": "The Star",
                "published_at": "2026-12-28T08:00:00+00:00",
                "source_type": "google_news_rss",
                "tag_type": "single_stock",
            },
            {
                "id": "rss-mb-3",
                "ticker": ticker,
                "code": "1155",
                "stock_name": stock_name,
                "title": "Malaysia's Maybank says cybersecurity breach in Singapore 'localised'",
                "summary": "",
                "url": "https://news.google.com/mb3",
                "publisher": "Malaysiakini",
                "published_at": "2026-12-28T09:00:00+00:00",
                "source_type": "google_news_rss",
                "tag_type": "single_stock",
            },
            {
                "id": "rss-mb-earnings",
                "ticker": ticker,
                "code": "1155",
                "stock_name": stock_name,
                "title": "Maybank 3Q earnings rise 4.7% on stronger net interest income",
                "summary": "",
                "url": "https://news.google.com/mb-q3",
                "publisher": "The Edge Malaysia",
                "published_at": "2026-11-23T08:00:00+00:00",
                "source_type": "google_news_rss",
                "tag_type": "single_stock",
            },
        ],
    )
    monkeypatch.setattr(news_mod, "_extract_recent_ex_dividend_filings", lambda *args, **kwargs: [])

    res = news_mod.fetch_stock_news("1155.KL", "Malayan Banking Berhad", limit=8)
    assert res["raw_article_count"] == 4
    # Three 28 Dec cyber breach reports collapse into 1 lead + 2 related; 23 Nov earnings stays separate
    assert len(res["items"]) == 2
    breach_cluster = res["items"][0]
    assert breach_cluster["cluster_count"] == 3
    assert len(breach_cluster["related_articles"]) == 2


def test_parse_google_news_rss_filters_quote_spam_and_upgrades_https(monkeypatch):
    rss_xml = b"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item>
    <title>Public Bank Berhad (1295.KL) stock price, news, quote - Yahoo Finance</title>
    <link>http://news.google.com/spam</link>
    <pubDate>Mon, 12 Jun 2017 08:49:42 GMT</pubDate>
    <source url="https://sg.finance.yahoo.com">Yahoo Finance</source>
  </item>
  <item>
    <title>Public Bank quarterly net profit rises 4.2% - The Edge Malaysia</title>
    <link>http://theedgemalaysia.com/real</link>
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
    assert items[0]["url"] == "https://theedgemalaysia.com/real"


def test_api_news_endpoint_caches_and_slices_limit(tmp_path, monkeypatch):
    calls: list[list[str]] = []

    def _fake_consolidated(tickers=None, limit_per_ticker=8, **kwargs):
        calls.append(list(tickers or []))
        return {
            "generated_at": "2027-01-02T09:50:00+00:00",
            "source": "test",
            "sources_checked": ["yfinance", "google_news_rss", "bursa_announcement"],
            "ticker_count": len(tickers or []),
            "article_count": 2 * len(tickers or []),
            "tickers": {
                t: {
                    "ticker": t,
                    "code": t.replace(".KL", ""),
                    "name": f"Test {t}",
                    "links": news_mod.official_links_for_ticker(t),
                    "newest_published_at": "2027-01-02T08:00:00+00:00",
                    "raw_article_count": 2,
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
                            "tag_type": "single_stock",
                            "event_cluster_id": f"{t}-1",
                            "cluster_count": 1,
                            "related_articles": [],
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
                            "tag_type": "single_stock",
                            "event_cluster_id": f"{t}-2",
                            "cluster_count": 1,
                            "related_articles": [],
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

    res2 = endpoints["/api/news"](tickers="1295.KL,1066.KL", limit=1, refresh=False)
    assert len(calls) == 1
    assert len(res2["tickers"]["1295.KL"]["items"]) == 1
