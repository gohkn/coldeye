import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  ConsolidatedArticleView,
  TrackedStockBucket,
  TrackedStockMeta,
} from '../../core/models/news.models';
import { NewsService } from '../../core/services/news.service';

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

  readonly bucketFilter = signal<NewsBucketFilter>('plan_and_holdings');
  readonly selectedTicker = signal<string>('all');
  readonly sourceFilter = signal<'all' | 'yfinance' | 'google_news_rss'>('all');
  readonly searchTerm = signal<string>('');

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

  readonly filteredArticles = computed<ConsolidatedArticleView[]>(() => {
    const blocks = this.news.blocksByTicker();
    const visible = this.visibleStocks();
    const tickerPick = this.selectedTicker();
    const srcPick = this.sourceFilter();
    const q = this.searchTerm().trim().toLowerCase();

    const metaByTicker = new Map<string, TrackedStockMeta>();
    for (const s of visible) {
      metaByTicker.set(s.ticker, s);
    }

    const combined: ConsolidatedArticleView[] = [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();

    for (const stock of visible) {
      if (tickerPick !== 'all' && stock.ticker !== tickerPick) continue;
      const block = blocks[stock.ticker];
      if (!block) continue;

      for (const item of block.items) {
        if (srcPick !== 'all' && item.source_type !== srcPick) continue;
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
        });
      }
    }

    return combined.sort((a, b) => (b.published_at || '').localeCompare(a.published_at || ''));
  });

  ngOnInit(): void {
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

  clearFilters(): void {
    this.selectedTicker.set('all');
    this.sourceFilter.set('all');
    this.searchTerm.set('');
  }

  articleCountFor(ticker: string): number {
    return this.news.blocksByTicker()[ticker]?.items.length ?? 0;
  }

  formatUtc(iso: string): string {
    try {
      const d = new Date(iso);
      return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    } catch {
      return iso;
    }
  }

  formatDateLabel(iso: string): string {
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return new Intl.DateTimeFormat('en-MY', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        timeZone: 'Asia/Kuala_Lumpur',
      }).format(d);
    } catch {
      return iso;
    }
  }
}
