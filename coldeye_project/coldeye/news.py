"""
Stock News & Bursa Filing Consolidator for Cold Eye Screener & Portfolio.

Fetches real news headlines and corporate dividend/results announcements for
Bursa Malaysia holdings, planned buys, and watchlist stocks from free sources:
  1. Yahoo Finance (`yf.Ticker(ticker).news` + `yf.Ticker(ticker).dividends`)
  2. Google News RSS (`news.google.com/rss/search`, Malaysia edition `en-MY`)

Applies strict per-company disambiguation & exclusion rules (e.g. IOI Corp ≠
IOI Properties, Public Bank ≠ Public Financial Holdings, broker research calls
on third-party stocks excluded), classifies multi-company roundups, clusters
same-event coverage from multiple publishers under a single lead story, and
normalizes URLs to HTTPS.
"""

from __future__ import annotations

import hashlib
import logging
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import yfinance as yf

from coldeye.config import DEFAULT_TICKERS, repo_root

log = logging.getLogger(__name__)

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
    "'s comment on ",
)

_SEARCH_ALIASES: dict[str, str] = {
    "1155.KL": "Maybank",
    "1015.KL": "AmBank AMMB",
    "1961.KL": "IOI Corp",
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

# Disambiguation rules: required tokens vs false-positive sister entities & broker research
_DISAMBIGUATION_RULES: dict[str, dict[str, Any]] = {
    "1961.KL": {
        "require_any": ("ioi corp", "ioi corporation", "1961", "ioi"),
        "exclude_phrases": ("ioi properties", "ioipg", "ioi resort", "ioi city", "ioi mall"),
    },
    "1295.KL": {
        "require_any": ("public bank", "pbbank", "1295"),
        "exclude_phrases": ("public financial holdings", "public mutual", "public gold", "publicinvest research"),
    },
    "1066.KL": {
        "require_any": ("rhb bank", "rhb group", "1066", "rhb"),
        "exclude_phrases": ("rhb research", "rhb ib", "rhb investment bank", "rhb securities"),
    },
    "1155.KL": {
        "require_any": ("maybank", "malayan banking", "1155"),
        "exclude_phrases": ("maybank ib", "maybank investment", "maybank securities", "maybank research"),
    },
    "6432.KL": {
        "require_any": ("apollo food", "6432", "apollo"),
        "exclude_phrases": ("apollo global", "apollo hospitals", "nasa apollo", "apollo tyres", "apollo 11"),
    },
    "0107.KL": {
        "require_any": ("eduspec", "0107"),
        "exclude_phrases": (),
    },
    "5285.KL": {
        "require_any": ("sd guthrie", "sime darby plantation", "5285"),
        "exclude_phrases": (),
    },
    "4197.KL": {
        "require_any": ("sime darby", "4197"),
        "exclude_phrases": ("sime darby property", "sime darby plantation", "sd guthrie"),
    },
}

_ROUNDUP_PHRASES = (
    "stocks to watch",
    "market wrap",
    "bursa closes",
    "bursa opens",
    "trading ideas",
    "malaysian shares",
    "fbm klci",
    "dividend gems",
    "morning note",
)

_ANNOUNCEMENT_KEYWORDS = (
    "dividend",
    "entitlement",
    "ex-date",
    "ex-dividend",
    "agm",
    "egm",
    "annual report",
    "quarterly report",
    "quarterly results",
    "1q ",
    "2q ",
    "3q ",
    "4q ",
    "9m ",
    "fy20",
    "fy2",
    "net profit",
    "bursa malaysia",
)

_EVENT_STEM_MAP = {
    "cybersecurity": "cyber",
    "cyberattack": "cyber",
    "cyber": "cyber",
    "unauthorised": "breach",
    "unauthorized": "breach",
    "breach": "breach",
    "attack": "cyber",
    "restricts": "restrict",
    "disruptions": "outage",
    "disruption": "outage",
    "outages": "outage",
    "switch": "outage",
    "1q": "quarterly",
    "2q": "quarterly",
    "3q": "quarterly",
    "4q": "quarterly",
    "9m": "quarterly",
    "quarterly": "quarterly",
    "earnings": "profit",
    "profit": "profit",
    "income": "profit",
    "falls": "down",
    "fell": "down",
    "lower": "down",
    "drops": "down",
    "slides": "down",
    "decline": "down",
    "weaker": "down",
    "rises": "up",
    "rose": "up",
    "higher": "up",
    "gains": "up",
    "dividend": "dividend",
    "dividends": "dividend",
    "payout": "dividend",
    "interim": "dividend",
    "costs": "cost",
    "cost": "cost",
    "sales": "sales",
    "revenue": "sales",
}

_STOP_WORDS = {
    "the", "and", "for", "with", "from", "into", "after", "over", "says", "said",
    "malaysia", "malaysian", "bursa", "klse", "berhad", "bhd", "holdings", "group",
    "corp", "corporation", "bank", "food", "shares", "stock", "stocks", "share",
    "quarter", "year", "fiscal", "sen", "pct", "million", "billion", "net",
    "records", "logs", "reports", "declares", "announces", "on", "of", "in", "to",
    "at", "as", "by", "is", "are", "its", "more", "than", "new", "weigh",
}


def normalize_ticker(raw: str) -> str:
    clean = raw.strip().upper()
    return clean if clean.endswith(".KL") else f"{clean}.KL"


def stock_code(ticker: str) -> str:
    return normalize_ticker(ticker).replace(".KL", "")


def upgrade_https_url(url: str) -> str:
    clean = str(url or "").strip()
    if clean.lower().startswith("http://"):
        return "https://" + clean[7:]
    return clean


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


def _parse_dt_obj(iso_str: str) -> datetime | None:
    if not iso_str:
        return None
    try:
        return datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
    except ValueError:
        return None


def matches_stock_disambiguation(
    ticker: str,
    stock_name: str,
    title: str,
    summary: str = "",
) -> bool:
    """Reject wrong-entity sister companies and third-party broker research notes."""
    norm = normalize_ticker(ticker)
    code = stock_code(norm).lower()
    low_title = title.lower()
    combined = f"{title} {summary}".lower()

    if any(pat in low_title for pat in _SPAM_TITLE_PATTERNS):
        return False

    rules = _DISAMBIGUATION_RULES.get(norm)
    if rules:
        require_any: tuple[str, ...] = rules.get("require_any", ())
        exclude_phrases: tuple[str, ...] = rules.get("exclude_phrases", ())

        # Primary entity must match in title (or summary when Yahoo ticker feed already scoped)
        has_primary = any(req in combined for req in require_any)
        if not has_primary:
            return False

        # Reject if an excluded sister entity or research arm appears in title WITHOUT the exact primary company name
        short_clean = _clean_search_name(norm, stock_name).lower()
        exact_primary_in_title = (
            stock_name.lower() in low_title
            or short_clean in low_title
            or code in low_title
            or f"{short_clean.split()[0]} bank" in low_title
        )
        for ex in exclude_phrases:
            if ex in low_title:
                # For example: "IOI Properties" under 1961.KL -> always reject unless explicit "ioi corp"
                if ex.startswith("ioi ") or ex.startswith("public ") or ex.startswith("sime ") or ex.startswith("apollo "):
                    primary_specific = require_any[0]
                    if primary_specific not in low_title and f"{primary_specific}oration" not in low_title:
                        return False
                elif (not exact_primary_in_title or re.search(rf"\b{re.escape(ex)}\b", low_title)) and not re.search(
                    rf"^{re.escape(short_clean.split()[0])}\b|\b{re.escape(short_clean.split()[0])}('s)?\s+(earnings|profit|dividend|logs|records|says|shares|ram|epf|q[1-4]|9m)",
                    low_title,
                ):
                    # Reject broker call attribution on another stock (e.g. "- RHB Research", "Maybank IB:")
                    return False
        return True

    # Generic fallback matching on cleaned company tokens or code
    query_name = _clean_search_name(norm, stock_name)
    tokens = [tok for tok in re.split(r"[\s/&.-]+", query_name.lower()) if len(tok) >= 3]
    return bool(not tokens or any(tok in combined for tok in tokens) or code in combined)


def classify_tag_type(title: str) -> str:
    """Classify headline as single_stock vs multi-company market roundup."""
    low = title.lower()
    if any(p in low for p in _ROUNDUP_PHRASES):
        return "roundup"
    # Headlines listing 3+ comma-separated corporate entities (e.g. "Genting, CB Industrial, ..., Apollo Food")
    comma_parts = [p.strip() for p in title.split(",") if p.strip()]
    if len(comma_parts) >= 3 and sum(1 for p in comma_parts if len(p.split()) <= 4) >= 3:
        return "roundup"
    return "single_stock"


def _event_stems(title: str, company_words: set[str]) -> set[str]:
    words = re.findall(r"[a-z0-9]+", title.lower())
    stems: set[str] = set()
    for w in words:
        if w in company_words or w in _STOP_WORDS or len(w) <= 1:
            continue
        mapped = _EVENT_STEM_MAP.get(w, w)
        if mapped not in company_words and mapped not in _STOP_WORDS:
            stems.add(mapped)
    return stems


def cluster_stock_events(
    items: list[dict[str, Any]],
    stock_name: str,
    window_days: int = 4,
) -> list[dict[str, Any]]:
    """Cluster same-event multi-publisher articles via Union-Find into lead item + related sources."""
    if not items:
        return []

    comp_words = set(re.findall(r"[a-z0-9]+", stock_name.lower())) | {"maybank", "public", "rhb", "apollo", "ioi", "eduspec"}
    feats: list[tuple[dict[str, Any], set[str], datetime | None]] = [
        (
            art,
            _event_stems(art.get("title") or "", comp_words),
            _parse_dt_obj(art.get("published_at") or ""),
        )
        for art in items
    ]
    n = len(feats)
    parent = list(range(n))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for i in range(n):
        art_i, stems_i, dt_i = feats[i]
        for j in range(i + 1, n):
            art_j, stems_j, dt_j = feats[j]
            if (art_i.get("tag_type") == "roundup") != (art_j.get("tag_type") == "roundup"):
                continue
            if dt_i and dt_j and abs((dt_i - dt_j) / timedelta(days=1)) > window_days:
                continue
            overlap = stems_i & stems_j
            union_set = stems_i | stems_j
            jaccard = (len(overlap) / len(union_set)) if union_set else 0.0
            if len(overlap) >= 2 or (jaccard >= 0.34 and len(overlap) >= 1):
                union(i, j)

    groups: dict[int, list[dict[str, Any]]] = {}
    for idx, (art, _, _) in enumerate(feats):
        groups.setdefault(find(idx), []).append(art)

    clustered_leads: list[dict[str, Any]] = []
    for members in groups.values():
        members.sort(
            key=lambda m: (
                0 if m.get("source_type") == "bursa_announcement" else 1,
                -(_parse_dt_obj(m.get("published_at") or "").timestamp() if _parse_dt_obj(m.get("published_at") or "") else 0.0),
                -(1 if m.get("summary") else 0),
                -len(m.get("title") or ""),
            )
        )
        lead = dict(members[0])
        related = [
            {
                "id": m["id"],
                "title": m["title"],
                "url": m["url"],
                "publisher": m["publisher"],
                "published_at": m["published_at"],
                "source_type": m["source_type"],
            }
            for m in members[1:]
        ]
        lead["event_cluster_id"] = lead["id"]
        lead["cluster_count"] = len(members)
        lead["related_articles"] = related
        clustered_leads.append(lead)

    clustered_leads.sort(key=lambda x: x.get("published_at") or "", reverse=True)
    return clustered_leads


def _parse_yfinance_news(ticker: str, stock_name: str, limit: int = 8) -> list[dict[str, Any]]:
    norm = normalize_ticker(ticker)
    code = stock_code(norm)
    out: list[dict[str, Any]] = []
    try:
        raw_items = yf.Ticker(norm).news or []
    except Exception as exc:
        log.debug("yfinance.news failed for %s: %s", norm, exc)
        return []

    for entry in raw_items[: limit * 3]:
        if not isinstance(entry, dict):
            continue
        content = entry.get("content") if isinstance(entry.get("content"), dict) else entry
        title = str(content.get("title") or "").strip()
        if not title:
            continue
        summary = str(content.get("summary") or content.get("description") or "").strip()
        if not matches_stock_disambiguation(norm, stock_name, title, summary):
            continue
        canon = content.get("canonicalUrl")
        click = content.get("clickThroughUrl")
        url = upgrade_https_url(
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
                "tag_type": classify_tag_type(title),
            }
        )
        if len(out) >= limit:
            break
    return out


def _parse_google_news_rss(
    ticker: str,
    stock_name: str,
    limit: int = 8,
    window: str = "90d",
    timeout_sec: float = 8.0,
    announcements_only: bool = False,
) -> list[dict[str, Any]]:
    norm = normalize_ticker(ticker)
    code = stock_code(norm)
    query_name = _clean_search_name(norm, stock_name)
    if announcements_only:
        query = (
            f'"{query_name}" (dividend OR "quarterly report" OR "quarterly results" '
            f'OR AGM OR "annual report" OR site:bursamalaysia.com) when:180d'
        )
    else:
        query = f'"{query_name}" (Bursa OR Malaysia OR dividend OR earnings OR shares) when:{window}'

    rss_url = (
        "https://news.google.com/rss/search?"
        + urllib.parse.urlencode({"q": query, "hl": "en-MY", "gl": "MY", "ceid": "MY:en"})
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
        elif " - " in title and src_el is None:
            parts = title.rsplit(" - ", 1)
            if len(parts[1]) <= 40:
                title, publisher = parts[0].strip(), parts[1].strip()

        if not matches_stock_disambiguation(norm, stock_name, title):
            continue

        link = upgrade_https_url((item.findtext("link") or "").strip())
        if not link:
            continue
        published_at = _parse_iso_dt(item.findtext("pubDate") or "")
        low_t = title.lower()
        is_statutory_filing = any(
            sig in low_t
            for sig in (
                "section 138",
                "section 219",
                "changes in sub. s-hldr",
                "notice of person ceasing",
                "dealings in listed securities",
                "annual report & cg report",
                "first interim dividend",
                "second interim dividend",
                "final dividend",
                "entitlement date",
                "book closure",
            )
        )
        is_bursa = (
            "bursamalaysia.com" in publisher.lower()
            or "bursa malaysia" in publisher.lower()
            or is_statutory_filing
            or (announcements_only and any(kw in low_t for kw in _ANNOUNCEMENT_KEYWORDS))
        )
        src_type = "bursa_announcement" if is_bursa else "google_news_rss"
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
                "source_type": src_type,
                "tag_type": classify_tag_type(title),
            }
        )
        if len(out) >= limit:
            break
    return out


def _extract_recent_ex_dividend_filings(
    ticker: str,
    stock_name: str,
    days_back: int = 365,
) -> list[dict[str, Any]]:
    """Surface factual Bursa ex-dividend entitlement dates from yfinance dividends history."""
    norm = normalize_ticker(ticker)
    code = stock_code(norm)
    links = official_links_for_ticker(norm)
    out: list[dict[str, Any]] = []
    try:
        hist = yf.Ticker(norm).history(period="2y", actions=True)
        if hist is None or hist.empty or "Dividends" not in hist.columns:
            return []
        divs = hist["Dividends"][hist["Dividends"] > 0]
        if divs.empty:
            return []
        cutoff = datetime.now(timezone.utc) - timedelta(days=days_back)
        for idx, amount in divs.tail(6).items():
            dt = idx.to_pydatetime() if hasattr(idx, "to_pydatetime") else datetime.fromisoformat(str(idx))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            else:
                dt = dt.astimezone(timezone.utc)
            if dt < cutoff:
                continue
            val = float(amount)
            date_str = dt.strftime("%Y-%m-%d")
            title = f"{_clean_search_name(norm, stock_name)} Ex-Dividend Entitlement: RM {val:.4f}/share ({date_str})"
            out.append(
                {
                    "id": _make_item_id(norm, links["bursa"], f"{date_str}-{val:.4f}"),
                    "ticker": norm,
                    "code": code,
                    "stock_name": stock_name,
                    "title": title,
                    "summary": f"Historical Bursa ex-dividend entitlement on {date_str} (RM {val:.4f} per share).",
                    "url": links["bursa"],
                    "publisher": "Bursa Entitlement History",
                    "published_at": dt.isoformat(),
                    "source_type": "bursa_announcement",
                    "tag_type": "single_stock",
                }
            )
    except Exception as exc:
        log.debug("Ex-dividend extraction skipped for %s: %s", norm, exc)
    return out


def fetch_stock_news(
    ticker: str,
    stock_name: str | None = None,
    limit: int = 8,
    include_rss: bool = True,
    include_bursa: bool = True,
) -> dict[str, Any]:
    """Fetch, disambiguate, and event-cluster real news + Bursa filings for one stock."""
    norm = normalize_ticker(ticker)
    resolved_name = (stock_name or KNOWN_STOCK_NAMES.get(norm) or norm).strip()

    yf_items = _parse_yfinance_news(norm, resolved_name, limit=limit)
    rss_items = _parse_google_news_rss(norm, resolved_name, limit=limit) if include_rss else []
    bursa_rss: list[dict[str, Any]] = []
    bursa_divs: list[dict[str, Any]] = []
    if include_bursa:
        if include_rss:
            bursa_rss = _parse_google_news_rss(
                norm, resolved_name, limit=4, announcements_only=True
            )
        bursa_divs = _extract_recent_ex_dividend_filings(norm, resolved_name)

    merged: list[dict[str, Any]] = []
    seen_titles: set[str] = set()
    seen_urls: set[str] = set()
    for item in [*bursa_divs, *bursa_rss, *yf_items, *rss_items]:
        tkey = _norm_title_key(item["title"])
        ukey = item["url"].strip()
        if not tkey or tkey in seen_titles or (ukey and ukey in seen_urls and item["source_type"] != "bursa_announcement"):
            continue
        seen_titles.add(tkey)
        if ukey:
            seen_urls.add(ukey)
        merged.append(item)

    clustered = cluster_stock_events(merged, resolved_name)
    newest_dt = next((x["published_at"] for x in clustered if x.get("published_at")), None)
    return {
        "ticker": norm,
        "code": stock_code(norm),
        "name": resolved_name,
        "links": official_links_for_ticker(norm),
        "newest_published_at": newest_dt,
        "raw_article_count": len(merged),
        "items": clustered[:limit],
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
    limit_per_ticker: int = 8,
    max_workers: int = 6,
    include_rss: bool = True,
) -> dict[str, Any]:
    """Fetch consolidated, disambiguated, event-clustered news across tracked Bursa tickers."""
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

    # Fetch full Bursa entitlement/announcement set for portfolio & watch core tickers
    bursa_focus = {"1295.KL", "1066.KL", "1155.KL", "6432.KL", "1961.KL", "0107.KL"}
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
                (t in bursa_focus or len(normalized_targets) <= 12),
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
                    "newest_published_at": None,
                    "raw_article_count": 0,
                    "items": [],
                }

    ordered_tickers = {t: results_by_ticker[t] for t in normalized_targets if t in results_by_ticker}
    total_articles = sum(len(v["items"]) for v in ordered_tickers.values())
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "source": "Yahoo Finance + Google News MY + Bursa Filings" if include_rss else "Yahoo Finance + Bursa Entitlements",
        "sources_checked": ["yfinance", "google_news_rss", "bursa_announcement"] if include_rss else ["yfinance", "bursa_announcement"],
        "ticker_count": len(ordered_tickers),
        "article_count": total_articles,
        "tickers": ordered_tickers,
    }


def export_news_snapshot(
    out_path: Path | None = None,
    tickers: list[str] | None = None,
    limit_per_ticker: int = 8,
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
