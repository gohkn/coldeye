import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, map, of, tap } from 'rxjs';
import {
  ConsolidatedNewsResponse,
  StockOfficialLinks,
  TickerNewsBlock,
  TrackedStockBucket,
  TrackedStockMeta,
} from '../models/news.models';
import { PortfolioService, WATCH_ONLY_STOCKS, normalizeBursaCode } from './portfolio.service';
import { ScreenerService } from './screener.service';
import { WatchlistService } from './watchlist.service';

export function normalizeKlTicker(raw: string): string {
  const code = normalizeBursaCode(raw);
  return code ? `${code}.KL` : '';
}

export function buildOfficialLinks(tickerOrCode: string): StockOfficialLinks {
  const ticker = normalizeKlTicker(tickerOrCode);
  const code = normalizeBursaCode(tickerOrCode);
  return {
    bursa: `https://www.bursamalaysia.com/market_information/announcements/company_announcement?company=${encodeURIComponent(code)}`,
    yahoo: `https://finance.yahoo.com/quote/${encodeURIComponent(ticker)}/news/`,
    klse_screener: `https://www.klsescreener.com/v2/stocks/view/${encodeURIComponent(code)}`,
  };
}

@Injectable({ providedIn: 'root' })
export class NewsService {
  private readonly http = inject(HttpClient);
  private readonly portfolio = inject(PortfolioService);
  private readonly watchlist = inject(WatchlistService);
  private readonly screener = inject(ScreenerService);

  readonly blocksByTicker = signal<Record<string, TickerNewsBlock>>({});
  readonly generatedAt = signal<string>('');
  readonly sourceLabel = signal<string>('Yahoo Finance + Google News MY');
  readonly dataMode = signal<'live' | 'snapshot' | 'offline'>('snapshot');
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  /** Unified tracked universe combining Holdings, Plan Buy Targets, and Watchlist. */
  readonly trackedStocks = computed<TrackedStockMeta[]>(() => {
    const mapByTicker = new Map<string, TrackedStockMeta>();
    const stockNamesByTicker = new Map<string, string>();
    for (const s of this.screener.knownStocks()) {
      stockNamesByTicker.set(s.ticker.toUpperCase(), s.name || s.ticker);
    }

    const ensureEntry = (rawTicker: string, fallbackName?: string): TrackedStockMeta => {
      const ticker = normalizeKlTicker(rawTicker);
      const code = normalizeBursaCode(rawTicker);
      const existing = mapByTicker.get(ticker);
      if (existing) {
        if (!existing.name || existing.name === ticker) {
          existing.name = fallbackName || stockNamesByTicker.get(ticker) || ticker;
        }
        return existing;
      }
      const created: TrackedStockMeta = {
        ticker,
        code,
        name: fallbackName || stockNamesByTicker.get(ticker) || code,
        buckets: [],
        holdingShares: 0,
        holdingAvgCost: null,
        targetPriority: null,
        targetLots: null,
        targetStatus: null,
        watchNote: null,
      };
      mapByTicker.set(ticker, created);
      return created;
    };

    const addBucket = (meta: TrackedStockMeta, bucket: TrackedStockBucket) => {
      if (!meta.buckets.includes(bucket)) {
        meta.buckets.push(bucket);
      }
    };

    for (const h of this.portfolio.holdings()) {
      const meta = ensureEntry(h.code, h.name);
      addBucket(meta, 'holding');
      meta.holdingShares = h.shares;
      meta.holdingAvgCost = h.avgCostPerShare;
    }

    for (const t of this.portfolio.state().targets) {
      const meta = ensureEntry(t.code, t.name);
      addBucket(meta, 'plan_buy');
      meta.targetPriority = t.priority;
      meta.targetLots = t.plannedLots;
      meta.targetStatus = t.status;
    }

    for (const w of WATCH_ONLY_STOCKS) {
      const meta = ensureEntry(w.code, w.name);
      addBucket(meta, 'watchlist');
      meta.watchNote = w.note;
    }

    for (const wt of this.watchlist.tickers()) {
      const meta = ensureEntry(wt);
      addBucket(meta, 'watchlist');
      if (!meta.watchNote) {
        meta.watchNote = 'Screener Watchlist';
      }
    }

    const bucketRank = (m: TrackedStockMeta): number => {
      if (m.buckets.includes('holding')) return 0;
      if (m.buckets.includes('plan_buy')) return 1;
      return 2;
    };

    return Array.from(mapByTicker.values()).sort((a, b) => {
      const ra = bucketRank(a);
      const rb = bucketRank(b);
      if (ra !== rb) return ra - rb;
      if (a.targetPriority !== null && b.targetPriority !== null) {
        return a.targetPriority - b.targetPriority;
      }
      return a.code.localeCompare(b.code);
    });
  });

  loadConsolidatedNews(forceRefresh = false): Observable<ConsolidatedNewsResponse | null> {
    const tracked = this.trackedStocks();
    const tickers = tracked.map((s) => s.ticker).filter(Boolean);
    if (tickers.length === 0) {
      return of(null);
    }

    this.loading.set(true);
    this.error.set(null);

    let params = new HttpParams()
      .set('tickers', tickers.join(','))
      .set('limit', '8');
    if (forceRefresh) {
      params = params.set('refresh', 'true');
    }

    return this.http.get<ConsolidatedNewsResponse>('/api/news', { params }).pipe(
      tap((res) => {
        this.applyPayload(res, 'live');
      }),
      catchError(() =>
        this.http.get<ConsolidatedNewsResponse>('data/coldeye_news.json').pipe(
          tap((snapshot) => {
            this.applyPayload(snapshot, 'snapshot');
          }),
          catchError(() => {
            this.dataMode.set('offline');
            this.error.set(
              'Unable to load live /api/news or cached coldeye_news.json — official Bursa, Yahoo, and KLSE links remain available below.',
            );
            return of(null);
          }),
        ),
      ),
      map((res) => res),
      finalize(() => this.loading.set(false)),
    );
  }

  newestDateFor(tickerOrCode: string): string | null {
    const ticker = normalizeKlTicker(tickerOrCode);
    const block = this.blocksByTicker()[ticker];
    if (!block) return null;
    if (block.newest_published_at) return block.newest_published_at;
    return block.items.length > 0 ? block.items[0].published_at || null : null;
  }

  rawCountFor(tickerOrCode: string): number {
    const ticker = normalizeKlTicker(tickerOrCode);
    const block = this.blocksByTicker()[ticker];
    if (!block) return 0;
    return block.raw_article_count ?? block.items.length;
  }

  linksFor(tickerOrCode: string): StockOfficialLinks {
    const ticker = normalizeKlTicker(tickerOrCode);
    return this.blocksByTicker()[ticker]?.links ?? buildOfficialLinks(ticker);
  }

  private applyPayload(res: ConsolidatedNewsResponse | null | undefined, mode: 'live' | 'snapshot'): void {
    if (!res || !res.tickers) return;
    const normalizedTickers: Record<string, TickerNewsBlock> = {};
    for (const [k, block] of Object.entries(res.tickers)) {
      const items = (block.items ?? []).map((item) => ({
        ...item,
        url: item.url.startsWith('http://') ? `https://${item.url.slice(7)}` : item.url,
        related_articles: (item.related_articles ?? []).map((rel) => ({
          ...rel,
          url: rel.url.startsWith('http://') ? `https://${rel.url.slice(7)}` : rel.url,
        })),
      }));
      const newest =
        block.newest_published_at ||
        items.map((x) => x.published_at).filter(Boolean).sort().reverse()[0] ||
        undefined;
      normalizedTickers[k] = {
        ...block,
        newest_published_at: newest,
        items,
      };
    }
    this.blocksByTicker.set(normalizedTickers);
    if (res.generated_at) this.generatedAt.set(res.generated_at);
    if (res.source) this.sourceLabel.set(res.source);
    this.dataMode.set(mode);
  }
}
