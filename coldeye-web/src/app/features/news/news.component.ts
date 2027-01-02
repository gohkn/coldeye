import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  ConsolidatedArticleView,
  NewsSourceType,
  TrackedStockBucket,
  TrackedStockMeta,
} from '../../core/models/news.models';
import { StockMetrics } from '../../core/models/screener.models';
import { NewsService, normalizeKlTicker } from '../../core/services/news.service';
import { ScreenerService } from '../../core/services/screener.service';
import {
  daysSinceIso,
  formatMyDate,
  formatMytDateTime,
  formatPct,
  formatRelativeAge,
  renderStars,
} from '../../core/utils/formatters.util';

export type NewsBucketFilter =
  | 'plan_and_holdings'
  | 'holding'
  | 'plan_buy'
  | 'watchlist'
  | 'all';

@Component({
  selector: 'app-news',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './news.component.html',
  styleUrl: './news.component.scss',
})
export class NewsComponent implements OnInit {
  readonly news = inject(NewsService);
  readonly screener = inject(ScreenerService);
  private readonly route = inject(ActivatedRoute);

  readonly bucketFilter = signal<NewsBucketFilter>('plan_and_holdings');
  readonly selectedTicker = signal<string>('all');
  readonly sourceFilter = signal<'all' | NewsSourceType>('all');
  readonly searchTerm = signal<string>('');
  readonly includeArchive = signal<boolean>(false);
  readonly expandedClusters = signal<Set<string>>(new Set());

  readonly holdingStocksCount = computed(
    () => this.news.trackedStocks().filter((s) => s.buckets.includes('holding')).length,
  );
  readonly planBuyStocksCount = computed(
    () => this.news.trackedStocks().filter((s) => s.buckets.includes('plan_buy')).length,
  );
  readonly watchlistStocksCount = computed(
    () => this.news.trackedStocks().filter((s) => s.buckets.includes('watchlist')).length,
  );
  readonly planAndHoldingsCount = computed(
    () =>
      this.news
        .trackedStocks()
        .filter((s) => s.buckets.includes('holding') || s.buckets.includes('plan_buy')).length,
  );

  readonly visibleStocks = computed<TrackedStockMeta[]>(() => {
    const mode = this.bucketFilter();
    return this.news.trackedStocks().filter((stock) => {
      if (mode === 'all') return true;
      if (mode === 'plan_and_holdings') {
        return stock.buckets.includes('holding') || stock.buckets.includes('plan_buy');
      }
      return stock.buckets.includes(mode as TrackedStockBucket);
    });
  });

  readonly hiddenArchiveCount = computed<number>(() => {
    if (this.includeArchive()) return 0;
    const blocks = this.news.blocksByTicker();
    const visible = this.visibleStocks();
    const tickerPick = this.selectedTicker();
    const srcPick = this.sourceFilter();
    let hidden = 0;
    for (const stock of visible) {
      if (tickerPick !== 'all' && stock.ticker !== tickerPick) continue;
      const block = blocks[stock.ticker];
      if (!block) continue;
      for (const item of block.items) {
        if (srcPick !== 'all' && item.source_type !== srcPick) continue;
        const age = daysSinceIso(item.published_at);
        if (age !== null && age > 90) hidden += 1;
      }
    }
    return hidden;
  });

  readonly filteredArticles = computed<ConsolidatedArticleView[]>(() => {
    const blocks = this.news.blocksByTicker();
    const visible = this.visibleStocks();
    const tickerPick = this.selectedTicker();
    const srcPick = this.sourceFilter();
    const showArchive = this.includeArchive();
    const q = this.searchTerm().trim().toLowerCase();

    const combined: ConsolidatedArticleView[] = [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();

    for (const stock of visible) {
      if (tickerPick !== 'all' && stock.ticker !== tickerPick) continue;
      const block = blocks[stock.ticker];
      if (!block) continue;

      for (const item of block.items) {
        if (srcPick !== 'all' && item.source_type !== srcPick) continue;
        const age = daysSinceIso(item.published_at);
        const isArchive = age !== null && age > 90;
        if (!showArchive && isArchive) continue;

        if (q) {
          const haystack = `${item.title} ${item.summary} ${item.publisher} ${stock.name} ${stock.code}`.toLowerCase();
          if (!haystack.includes(q)) continue;
        }
        const titleKey = `${stock.ticker}:${item.title.toLowerCase().trim()}`;
        if (seenIds.has(item.id) || seenTitles.has(titleKey)) continue;
        seenIds.add(item.id);
        seenTitles.add(titleKey);

        combined.push({
          ...item,
          stock_name: stock.name || item.stock_name,
          buckets: stock.buckets,
          targetPriority: stock.targetPriority,
          holdingShares: stock.holdingShares,
          ageDays: age,
          isArchive,
        });
      }
    }

    return combined.sort((a, b) => (b.published_at || '').localeCompare(a.published_at || ''));
  });

  ngOnInit(): void {
    this.screener.ensureSnapshotLoaded().subscribe();
    const qTicker = this.route.snapshot.queryParamMap.get('ticker');
    if (qTicker) {
      const norm = normalizeKlTicker(qTicker);
      if (norm) {
        const inPlanOrHolding = this.news
          .trackedStocks()
          .some((s) => s.ticker === norm && (s.buckets.includes('holding') || s.buckets.includes('plan_buy')));
        if (!inPlanOrHolding) {
          this.bucketFilter.set('all');
        }
        this.selectedTicker.set(norm);
      }
    }
    this.news.loadConsolidatedNews().subscribe();
  }

  refreshNews(): void {
    this.news.loadConsolidatedNews(true).subscribe();
  }

  setBucket(mode: NewsBucketFilter): void {
    this.bucketFilter.set(mode);
    const curTicker = this.selectedTicker();
    if (curTicker !== 'all' && !this.visibleStocks().some((s) => s.ticker === curTicker)) {
      this.selectedTicker.set('all');
    }
  }

  toggleTickerFilter(ticker: string): void {
    this.selectedTicker.set(this.selectedTicker() === ticker ? 'all' : ticker);
  }

  toggleArchive(): void {
    this.includeArchive.update((v) => !v);
  }

  toggleCluster(articleId: string): void {
    this.expandedClusters.update((prev) => {
      const next = new Set(prev);
      if (next.has(articleId)) next.delete(articleId);
      else next.add(articleId);
      return next;
    });
  }

  isClusterExpanded(articleId: string): boolean {
    return this.expandedClusters().has(articleId);
  }

  clearFilters(): void {
    this.selectedTicker.set('all');
    this.sourceFilter.set('all');
    this.searchTerm.set('');
  }

  articleCountFor(ticker: string): number {
    const items = this.news.blocksByTicker()[ticker]?.items ?? [];
    if (this.includeArchive()) return items.length;
    return items.filter((i) => {
      const age = daysSinceIso(i.published_at);
      return age === null || age <= 90;
    }).length;
  }

  newestDateLabel(ticker: string): string {
    const iso = this.news.newestDateFor(ticker);
    if (!iso) return 'No recent story';
    const d = formatMyDate(iso);
    const rel = formatRelativeAge(iso);
    return rel ? `${d} (${rel})` : d;
  }

  stockSnapshot(ticker: string): StockMetrics | null {
    return this.screener.findByCode(ticker) ?? null;
  }

  zeroStoryExplanation(s: TrackedStockMeta): string {
    if (s.code === '0107') {
      return 'Eduspec (0107 · ACE Market small cap) rarely attracts broker press — inspect official Bursa Section 138/AGM filings via the link below.';
    }
    return '0 articles in active window — inspect official Bursa 公告 / Yahoo / KLSE Screener links below.';
  }

  sourceBadgeLabel(srcType: NewsSourceType | string): string {
    if (srcType === 'bursa_announcement') return 'Bursa Notice';
    if (srcType === 'yfinance') return 'via Yahoo';
    return 'via Google News';
  }

  formatMytTimestamp(iso: string): string {
    return formatMytDateTime(iso);
  }

  formatDateLabel(iso: string): string {
    return formatMyDate(iso);
  }

  formatRelative(iso: string): string {
    return formatRelativeAge(iso);
  }

  formatYield(val: number | null | undefined): string {
    return formatPct(val);
  }

  starsLabel(stars: number): string {
    return renderStars(stars);
  }
}
