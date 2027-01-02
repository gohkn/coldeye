"""
Stock News Consolidator for Cold Eye Screener & Portfolio.

Fetches real news headlines for Bursa Malaysia holdings, planned buys, and
watchlist stocks from free public sources:
  1. Yahoo Finance (`yf.Ticker(ticker).news`)
  2. Google News RSS (`news.google.com/rss/search`, Malaysia edition `en-MY`)

Also attaches deterministic official lookup URLs (Bursa Malaysia announcements,
Yahoo Finance quote news, KLSE Screener) and deduplicates/sorts newest-first.
"""

from __future__ import annotations

import hashlib
import logging
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import yfinance as yf

from coldeye.config import DEFAULT_TICKERS, repo_root

log = logging.getLogger(__name__)

# Known common names / search aliases for planned buys, watch-only tickers, and KLSE core
KNOWN_STOCK_NAMES: dict[str, str] = {
    "1295.KL": "Public Bank Berhad",
    "1066.KL": "RHB Bank Berhad",
    "1155.KL": "Malayan Banking Berhad",
    "1023.KL": "CIMB Group Holdings Berhad",
    "5819.KL": "Hong Leong Bank Berhad",
    "1015.KL": "AMMB Holdings Berhad",
    "2488.KL": "Alliance Bank Malaysia Berhad",
    "1082.KL": "Hong Leong Financial Group Berhad",
    "4197.KL": "Sime Darby Berhad",
    "5106.KL": "Axis Real Estate Investment Trust",
    "6432.KL": "Apollo Food Holdings Berhad",
    "1961.KL": "IOI Corporation Berhad",
    "0107.KL": "Eduspec Holdings Berhad",
}

DEFAULT_WATCH_ONLY_TICKERS: list[str] = ["6432.KL", "1961.KL", "0107.KL"]

_SPAM_TITLE_PATTERNS = (
    "stock price, news, quote",
    "stock price & latest news",
    "share price today",
    "quote bursa malaysia",
)

_SEARCH_ALIASES: dict[str, str] = {
    "1155.KL": "Maybank",
    "1015.KL": "AmBank AMMB",
    "5106.KL": "Axis REIT",
    "5180.KL": "CapitaLand Malaysia Trust",
    "5212.KL": "Pavilion REIT",
    "5176.KL": "Sunway REIT",
    "5235SS.KL": "KLCC Property",
    "5296.KL": "MR DIY",
    "6947.KL": "CelcomDigi",
    "4863.KL": "Telekom Malaysia",
    "5031.KL": "TIME dotCom",
    "6033.KL": "PETRONAS Gas",
    "5285.KL": "SD Guthrie",
    "4707.KL": "Nestle Malaysia",
    "3689.KL": "Fraser & Neave F&N",
    "8869.KL": "Press Metal",
    "5225.KL": "IHH Healthcare",
    "5878.KL": "KPJ Healthcare",
}


def normalize_ticker(raw: str) -> str:
    clean = raw.strip().upper()
    return clean if clean.endswith(".KL") else f"{clean}.KL"


def stock_code(ticker: str) -> str:
    return normalize_ticker(ticker).replace(".KL", "")


def official_links_for_ticker(ticker: str) -> dict[str, str]:
    norm = normalize_ticker(ticker)
    code = stock_code(norm)
    return {
        "bursa": f"https://www.bursamalaysia.com/market_information/announcements/company_announcement?company={urllib.parse.quote(code)}",
        "yahoo": f"https://finance.yahoo.com/quote/{urllib.parse.quote(norm)}/news/",
        "klse_screener": f"https://www.klsescreener.com/v2/stocks/view/{urllib.parse.quote(code)}",
    }


def _clean_search_name(ticker: str, stock_name: str | None) -> str:
    norm = normalize_ticker(ticker)
    if norm in _SEARCH_ALIASES:
        return _SEARCH_ALIASES[norm]
    base = (stock_name or KNOWN_STOCK_NAMES.get(norm) or stock_code(norm)).strip()
    cleaned = re.sub(
        r"\b(Berhad|Bhd\.?|Holdings|Group|\(M\)|Malaysia|Real Estate Investment Trust)\b",
        "",
        base,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" ,.-")
    return cleaned or stock_code(norm)


def _norm_title_key(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()[:96]


def _make_item_id(ticker: str, url: str, title: str) -> str:
    digest = hashlib.sha1(f"{ticker}|{url}|{title}".encode()).hexdigest()[:12]
    return f"{stock_code(ticker).lower()}-{digest}"


def _parse_iso_dt(raw: Any) -> str:
    if isinstance(raw, (int, float)) and raw > 0:
        return datetime.fromtimestamp(float(raw), tz=timezone.utc).isoformat()
    if isinstance(raw, str):
        text = raw.strip()
        if not text:
            return ""
        try:
            iso_candidate = text.replace("Z", "+00:00")
            dt = datetime.fromisoformat(iso_candidate)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc).isoformat()
        except ValueError:
            pass
        try:
            dt = parsedate_to_datetime(text)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc).isoformat()
        except Exception:
            pass
    return ""


def _parse_yfinance_news(ticker: str, stock_name: str, limit: int = 8) -> list[dict[str, Any]]:
    norm = normalize_ticker(ticker)
    code = stock_code(norm)
    out: list[dict[str, Any]] = []
    try:
        raw_items = yf.Ticker(norm).news or []
    except Exception as exc:
        log.debug("yfinance.news failed for %s: %s", norm, exc)
        return []

    for entry in raw_items[: limit * 2]:
        if not isinstance(entry, dict):
            continue
        content = entry.get("content") if isinstance(entry.get("content"), dict) else entry
        title = str(content.get("title") or "").strip()
        if not title:
            continue
        canon = content.get("canonicalUrl")
        click = content.get("clickThroughUrl")
        url = (
            (canon.get("url") if isinstance(canon, dict) else None)
            or (click.get("url") if isinstance(click, dict) else None)
            or content.get("link")
            or official_links_for_ticker(norm)["yahoo"]
        )
        provider = content.get("provider")
        publisher = (
            (provider.get("displayName") if isinstance(provider, dict) else None)
            or content.get("publisher")
            or "Yahoo Finance"
        )
        published_at = _parse_iso_dt(
            content.get("pubDate")
            or content.get("displayTime")
            or content.get("providerPublishTime")
        )
        summary = str(content.get("summary") or content.get("description") or "").strip()
        if len(summary) > 280:
            summary = summary[:277].rstrip() + "..."
        out.append(
            {
                "id": _make_item_id(norm, str(url), title),
                "ticker": norm,
                "code": code,
                "stock_name": stock_name,
                "title": title,
                "summary": summary,
                "url": str(url),
                "publisher": str(publisher),
                "published_at": published_at,
                "source_type": "yfinance",
            }
        )
        if len(out) >= limit:
            break
    return out


def _parse_google_news_rss(
    ticker: str,
    stock_name: str,
    limit: int = 8,
    window: str = "60d",
    timeout_sec: float = 8.0,
) -> list[dict[str, Any]]:
    norm = normalize_ticker(ticker)
    code = stock_code(norm)
    query_name = _clean_search_name(norm, stock_name)
    # Require the stock short-name plus Malaysia/Bursa context and recency window
    query = f'"{query_name}" (Bursa OR Malaysia OR dividend OR earnings OR shares) when:{window}'
    rss_url = (
        "https://news.google.com/rss/search?"
        + urllib.parse.urlencode(
            {"q": query, "hl": "en-MY", "gl": "MY", "ceid": "MY:en"}
        )
    )
    req = urllib.request.Request(
        rss_url,
        headers={"User-Agent": "ColdEyeScreener/1.0 (+https://github.com/gohkn/coldeye)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            xml_bytes = resp.read()
        root = ET.fromstring(xml_bytes)
    except Exception as exc:
        log.debug("Google News RSS failed for %s (%s): %s", norm, query_name, exc)
        return []

    tokens = [tok for tok in re.split(r"[\s/&.-]+", query_name.lower()) if len(tok) >= 3]
    out: list[dict[str, Any]] = []
    for item in root.findall("./channel/item"):
        raw_title = (item.findtext("title") or "").strip()
        if not raw_title:
            continue
        src_el = item.find("source")
        publisher = (src_el.text or "").strip() if src_el is not None and src_el.text else "Google News"
        title = raw_title
        if publisher and title.endswith(f" - {publisher}"):
            title = title[: -len(f" - {publisher}")].strip()
        elif " - " in title and not src_el:
            parts = title.rsplit(" - ", 1)
            if len(parts[1]) <= 40:
                title, publisher = parts[0].strip(), parts[1].strip()

        low_title = title.lower()
        if any(pat in low_title for pat in _SPAM_TITLE_PATTERNS):
            continue
        if tokens and not (any(tok in low_title for tok in tokens) or code.lower() in low_title):
            continue

        link = (item.findtext("link") or "").strip()
        if not link:
            continue
        published_at = _parse_iso_dt(item.findtext("pubDate") or "")
        out.append(
            {
                "id": _make_item_id(norm, link, title),
                "ticker": norm,
                "code": code,
                "stock_name": stock_name,
                "title": title,
                "summary": "",
                "url": link,
                "publisher": publisher,
                "published_at": published_at,
                "source_type": "google_news_rss",
            }
        )
        if len(out) >= limit:
            break
    return out


def fetch_stock_news(
    ticker: str,
    stock_name: str | None = None,
    limit: int = 8,
    include_rss: bool = True,
) -> dict[str, Any]:
    """Fetch and deduplicate real news for one Bursa Malaysia stock."""
    norm = normalize_ticker(ticker)
    resolved_name = (stock_name or KNOWN_STOCK_NAMES.get(norm) or norm).strip()

    yf_items = _parse_yfinance_news(norm, resolved_name, limit=limit)
    rss_items = _parse_google_news_rss(norm, resolved_name, limit=limit) if include_rss else []

    merged: list[dict[str, Any]] = []
    seen_titles: set[str] = set()
    seen_urls: set[str] = set()
    for item in [*yf_items, *rss_items]:
        tkey = _norm_title_key(item["title"])
        ukey = item["url"].strip()
        if not tkey or tkey in seen_titles or (ukey and ukey in seen_urls):
            continue
        seen_titles.add(tkey)
        if ukey:
            seen_urls.add(ukey)
        merged.append(item)

    merged.sort(key=lambda x: x.get("published_at") or "", reverse=True)
    return {
        "ticker": norm,
        "code": stock_code(norm),
        "name": resolved_name,
        "links": official_links_for_ticker(norm),
        "items": merged[:limit],
    }


def load_snapshot_stock_names(snapshot_path: Path | None = None) -> dict[str, str]:
    """Read ticker -> company name mappings from the latest snapshot when available."""
    names = dict(KNOWN_STOCK_NAMES)
    path = snapshot_path or (repo_root() / "coldeye-web" / "public" / "data" / "coldeye_snapshot.json")
    if path.exists():
        try:
            import json

            data = json.loads(path.read_text(encoding="utf-8"))
            for row in data.get("stocks") or []:
                t = str(row.get("ticker") or "").strip().upper()
                n = str(row.get("name") or "").strip()
                if t and n:
                    names[t] = n
        except Exception as exc:
            log.debug("Could not read stock names from %s: %s", path, exc)
    return names


def fetch_consolidated_news(
    tickers: list[str] | None = None,
    names_map: dict[str, str] | None = None,
    limit_per_ticker: int = 6,
    max_workers: int = 6,
    include_rss: bool = True,
) -> dict[str, Any]:
    """Fetch consolidated news across tracked Bursa tickers concurrently."""
    stock_names = load_snapshot_stock_names()
    if names_map:
        stock_names.update({normalize_ticker(k): v for k, v in names_map.items()})

    target_list = tickers or sorted({*DEFAULT_TICKERS, *DEFAULT_WATCH_ONLY_TICKERS})
    normalized_targets: list[str] = []
    seen: set[str] = set()
    for raw in target_list:
        norm = normalize_ticker(raw)
        if norm and norm not in seen:
            seen.add(norm)
            normalized_targets.append(norm)

    results_by_ticker: dict[str, dict[str, Any]] = {}
    workers = max(1, min(max_workers, len(normalized_targets) or 1))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {
            pool.submit(
                fetch_stock_news,
                t,
                stock_names.get(t, t),
                limit_per_ticker,
                include_rss,
            ): t
            for t in normalized_targets
        }
        for fut in as_completed(futures):
            t = futures[fut]
            try:
                results_by_ticker[t] = fut.result()
            except Exception as exc:
                log.warning("News consolidation failed for %s: %s", t, exc)
                results_by_ticker[t] = {
                    "ticker": t,
                    "code": stock_code(t),
                    "name": stock_names.get(t, t),
                    "links": official_links_for_ticker(t),
                    "items": [],
                }

    ordered_tickers = {t: results_by_ticker[t] for t in normalized_targets if t in results_by_ticker}
    total_articles = sum(len(v["items"]) for v in ordered_tickers.values())
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source": "Yahoo Finance (yfinance) + Google News MY RSS" if include_rss else "Yahoo Finance (yfinance)",
        "sources_checked": ["yfinance", "google_news_rss"] if include_rss else ["yfinance"],
        "ticker_count": len(ordered_tickers),
        "article_count": total_articles,
        "tickers": ordered_tickers,
    }


def export_news_snapshot(
    out_path: Path | None = None,
    tickers: list[str] | None = None,
    limit_per_ticker: int = 6,
    include_rss: bool = True,
) -> Path:
    """Export consolidated news JSON for static hosting on GitHub Pages."""
    import json

    target = out_path or (repo_root() / "coldeye-web" / "public" / "data" / "coldeye_news.json")
    target.parent.mkdir(parents=True, exist_ok=True)
    payload = fetch_consolidated_news(
        tickers=tickers,
        limit_per_ticker=limit_per_ticker,
        include_rss=include_rss,
    )
    target.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return target
