import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { StockMetrics } from '../../core/models/screener.models';
import { ScreenerService } from '../../core/services/screener.service';
import { WatchlistService } from '../../core/services/watchlist.service';
import { CompareModalComponent } from '../../shared/components/compare-modal/compare-modal.component';
import { StockModalComponent } from '../../shared/components/stock-modal/stock-modal.component';
import { ScreenerChartsComponent } from './screener-charts.component';

type SortKey =
  | 'ticker'
  | 'name'
  | 'stars'
  | 'price'
  | 'per'
  | 'dividend_yield'
  | 'payout_ratio'
  | 'price_to_nta'
  | 'roe'
  | 'debt_to_equity'
  | 'market_cap';

type ValuationFilter = 'all' | 'pass' | 'insufficient' | 'fail';

@Component({
  selector: 'app-screener',
  standalone: true,
  imports: [FormsModule, StockModalComponent, CompareModalComponent, ScreenerChartsComponent],
  templateUrl: './screener.component.html',
  styleUrl: './screener.component.scss',
})
export class ScreenerComponent implements OnInit {
  readonly screener = inject(ScreenerService);
  readonly watchlist = inject(WatchlistService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly stocks = signal<StockMetrics[]>([]);
  readonly loading = signal<boolean>(false);
  readonly runningLive = signal<boolean>(false);
  readonly errorMsg = signal<string | null>(null);
  readonly selectedStock = signal<StockMetrics | null>(null);
  readonly sortStatusText = signal<string>('');

  // Filters
  readonly searchQuery = signal<string>('');
  readonly sectorFilter = signal<string>('all');
  readonly minStarsFilter = signal<number>(4);
  readonly valuationFilter = signal<ValuationFilter>('pass');
  readonly watchlistOnly = signal<boolean>(false);
  readonly quickTicker = signal<string>('');

  // Side-by-side comparison
  readonly compareTickers = signal<string[]>([]);
  readonly compareOpen = signal<boolean>(false);
  readonly compareStocks = computed(() => {
    const selected = this.compareTickers();
    return this.stocks().filter((s) => selected.includes(s.ticker));
  });

  // Threshold tuning (Cold Eye rules)
  readonly showThresholds = signal<boolean>(false);
  readonly minRoePct = signal<number>(10);
  readonly maxPer = signal<number>(15);
  readonly minYieldPct = signal<number>(4);
  readonly maxDe = signal<number>(1.0);
  readonly minProfYears = signal<number>(4);
  readonly customTickers = signal<string>('');
  readonly autoRelaxedNotice = signal<boolean>(false);

  // Sort state
  readonly sortKey = signal<SortKey>('stars');
  readonly sortDir = signal<'ascending' | 'descending'>('descending');

  private pendingDeepLinkTicker: string | null = null;
  private initializedFromQuery = false;

  constructor() {
    effect(() => {
      if (!this.initializedFromQuery) return;
      const q = this.searchQuery().trim() || null;
      const sector = this.sectorFilter() !== 'all' ? this.sectorFilter() : null;
      const stars = this.minStarsFilter();
      const val = this.valuationFilter();
      const stock = this.selectedStock()?.ticker ?? null;
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { q, sector, stars, val, stock },
        replaceUrl: true,
      });
    });
  }

  readonly activePreset = computed<'strict' | 'quality' | 'nearMiss' | 'valuation' | 'watchlist' | 'all' | null>(() => {
    if (this.searchQuery().trim() || this.sectorFilter() !== 'all') return null;
    if (this.watchlistOnly()) return 'watchlist';
    const stars = this.minStarsFilter();
    const val = this.valuationFilter();
    if (stars === 4 && val === 'pass') return 'strict';
    if (stars === 5 && val === 'fail') return 'nearMiss';
    if (stars === 3 && val === 'all') return 'quality';
    if (stars === 0 && val === 'pass') return 'valuation';
    if (stars === 0 && val === 'all') return 'all';
    return null;
  });

  readonly sectors = computed(() => {
    const set = new Set<string>();
    for (const s of this.stocks()) {
      if (s.sector) set.add(s.sector);
    }
    return ['all', ...Array.from(set).sort()];
  });

  readonly filteredStocks = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const sector = this.sectorFilter();
    const minStars = this.minStarsFilter();
    const valFilter = this.valuationFilter();
    const wlOnly = this.watchlistOnly();
    const wl = this.watchlist.tickers();
    const key = this.sortKey();
    const dir = this.sortDir();

    const list = this.stocks().filter((s) => {
      if (s.stars < minStars) return false;
      if (valFilter !== 'all' && this.valuationStatus(s) !== valFilter) return false;
      if (wlOnly && !wl.includes(s.ticker)) return false;
      if (sector !== 'all' && s.sector !== sector) return false;
      if (q) {
        const hay = `${s.ticker} ${s.name ?? ''} ${s.sector ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const factor = dir === 'ascending' ? 1 : -1;
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

    return [...list].sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av === null || av === undefined) return 1;
      if (bv === null || bv === undefined) return -1;
      if (typeof av === 'number' && typeof bv === 'number') {
        return factor * (av - bv);
      }
      return factor * collator.compare(String(av), String(bv));
    });
  });

  readonly winnersCount = computed(
    () => this.stocks().filter((s) => s.stars >= 4 && s.valuation_pass).length,
  );

  readonly avgWinnerYield = computed(() => {
    const winners = this.stocks().filter((s) => s.stars >= 4 && s.valuation_pass && s.dividend_yield !== null);
    if (winners.length === 0) return null;
    const sum = winners.reduce((acc, s) => acc + (s.dividend_yield ?? 0), 0);
    return sum / winners.length;
  });

  readonly avgWinnerPer = computed(() => {
    const winners = this.stocks().filter((s) => s.stars >= 4 && s.valuation_pass && s.per !== null);
    if (winners.length === 0) return null;
    const sum = winners.reduce((acc, s) => acc + (s.per ?? 0), 0);
    return sum / winners.length;
  });

  readonly sectorConcentration = computed<{ sector: string; count: number; total: number } | null>(() => {
    const list = this.filteredStocks();
    if (list.length < 4) return null;
    const counts = new Map<string, number>();
    for (const s of list) {
      const sec = s.sector || 'Other';
      counts.set(sec, (counts.get(sec) ?? 0) + 1);
    }
    let topSector = '';
    let topCount = 0;
    for (const [sec, cnt] of counts.entries()) {
      if (cnt > topCount) {
        topSector = sec;
        topCount = cnt;
      }
    }
    if (topCount / list.length >= 0.5) {
      return { sector: topSector, count: topCount, total: list.length };
    }
    return null;
  });

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    const hasQueryFilters = qp.has('stars') || qp.has('val') || qp.has('sector') || qp.has('q');
    if (qp.get('q')) this.searchQuery.set(qp.get('q')!);
    if (qp.get('sector')) this.sectorFilter.set(qp.get('sector')!);
    if (qp.get('stars') !== null) this.minStarsFilter.set(Number(qp.get('stars')));
    const val = qp.get('val');
    if (val === 'all' || val === 'pass' || val === 'insufficient' || val === 'fail') {
      this.valuationFilter.set(val);
    }
    this.pendingDeepLinkTicker = qp.get('stock');
    this.initializedFromQuery = true;
    this.loadResults(hasQueryFilters);
  }

  loadResults(preserveFilters = false): void {
    this.loading.set(true);
    this.errorMsg.set(null);
    this.screener.getResults(4).subscribe({
      next: (res) => {
        this.stocks.set(res.full);
        if (!preserveFilters && res.full.length > 0 && this.filteredStocks().length === 0) {
          this.minStarsFilter.set(3);
          this.valuationFilter.set('all');
          this.autoRelaxedNotice.set(true);
        }
        if (this.pendingDeepLinkTicker) {
          const match = res.full.find(
            (s) => s.ticker.toUpperCase() === this.pendingDeepLinkTicker!.toUpperCase(),
          );
          if (match) this.selectedStock.set(match);
          this.pendingDeepLinkTicker = null;
        }
        this.loading.set(false);
      },
      error: () => {
        this.errorMsg.set('Unable to load screener results.');
        this.loading.set(false);
      },
    });
  }

  applyPreset(preset: 'strict' | 'quality' | 'nearMiss' | 'valuation' | 'watchlist' | 'all'): void {
    this.autoRelaxedNotice.set(false);
    this.searchQuery.set('');
    this.sectorFilter.set('all');
    this.watchlistOnly.set(preset === 'watchlist');
    if (preset === 'strict') {
      this.minStarsFilter.set(4);
      this.valuationFilter.set('pass');
    } else if (preset === 'nearMiss') {
      this.minStarsFilter.set(5);
      this.valuationFilter.set('fail');
    } else if (preset === 'quality') {
      this.minStarsFilter.set(3);
      this.valuationFilter.set('all');
    } else if (preset === 'valuation') {
      this.minStarsFilter.set(0);
      this.valuationFilter.set('pass');
    } else {
      this.minStarsFilter.set(0);
      this.valuationFilter.set('all');
    }
  }

  toggleCompare(ticker: string): void {
    const cur = this.compareTickers();
    if (cur.includes(ticker)) {
      this.compareTickers.set(cur.filter((t) => t !== ticker));
    } else if (cur.length < 3) {
      this.compareTickers.set([...cur, ticker]);
    } else {
      this.compareTickers.set([...cur.slice(1), ticker]);
    }
  }

  applyThresholds(): void {
    const overrides = {
      min_roe: this.minRoePct() / 100,
      max_per: this.maxPer(),
      min_dividend_yield: this.minYieldPct() / 100,
      max_debt_to_equity: this.maxDe(),
      min_profitable_years: this.minProfYears(),
    };
    const evaluated = this.screener.evaluateList(
      this.stocks(),
      this.minStarsFilter(),
      overrides,
      this.screener.dataSource(),
    );
    this.stocks.set(evaluated.full);
  }

  resetThresholds(): void {
    this.minRoePct.set(10);
    this.maxPer.set(15);
    this.minYieldPct.set(4);
    this.maxDe.set(1.0);
    this.minProfYears.set(4);
    this.applyThresholds();
  }

  runLiveScreen(): void {
    this.runningLive.set(true);
    this.errorMsg.set(null);
    const parsedTickers = this.customTickers()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    this.screener
      .runScreen({
        tickers: parsedTickers.length > 0 ? parsedTickers : undefined,
        min_stars: this.minStarsFilter(),
        min_roe: this.minRoePct() / 100,
        max_per: this.maxPer(),
        min_dividend_yield: this.minYieldPct() / 100,
        max_debt_to_equity: this.maxDe(),
        min_profitable_years: this.minProfYears(),
      })
      .subscribe({
        next: (res) => {
          this.stocks.set(res.full);
          this.runningLive.set(false);
        },
        error: () => {
          this.errorMsg.set('Live screen failed. Ensure Python API is running (`coldeye serve`).');
          this.runningLive.set(false);
        },
      });
  }

  lookupTicker(): void {
    const raw = this.quickTicker().trim();
    if (!raw) return;
    this.errorMsg.set(null);
    this.screener.getStock(raw).subscribe({
      next: (stock) => {
        if (stock) {
          this.selectedStock.set(stock);
        } else {
          this.errorMsg.set(`No data found for ${raw.toUpperCase()}. Start Python API (\`coldeye serve\`) for live Bursa lookup.`);
        }
      },
      error: () => {
        this.errorMsg.set(`Lookup failed for ${raw.toUpperCase()}.`);
      },
    });
  }

  toggleSort(column: SortKey, label: string): void {
    if (this.sortKey() === column) {
      const next = this.sortDir() === 'ascending' ? 'descending' : 'ascending';
      this.sortDir.set(next);
    } else {
      this.sortKey.set(column);
      this.sortDir.set(column === 'ticker' || column === 'name' ? 'ascending' : 'descending');
    }
    this.sortStatusText.set(
      `Sorted by ${label}, ${this.sortDir()}, ${this.filteredStocks().length} rows`,
    );
  }

  ariaSortFor(column: SortKey): 'ascending' | 'descending' | null {
    return this.sortKey() === column ? this.sortDir() : null;
  }

  resetFilters(): void {
    this.searchQuery.set('');
    this.sectorFilter.set('all');
    this.minStarsFilter.set(0);
    this.valuationFilter.set('all');
    this.watchlistOnly.set(false);
  }

  onChartFilterStar(stars: number): void {
    this.minStarsFilter.set(stars);
    if (stars === 0) {
      this.valuationFilter.set('all');
    }
  }

  onChartFilterSector(sector: string): void {
    const next = this.sectorFilter() === sector ? 'all' : sector;
    this.sectorFilter.set(next);
  }

  exportCsv(): void {
    const rows = this.filteredStocks();
    if (rows.length === 0) return;
    const headers = [
      'ticker',
      'name',
      'sector',
      'stars',
      'price',
      'per',
      'dividend_yield',
      'payout_ratio',
      'price_to_nta',
      'roe',
      'debt_to_equity',
      'free_cash_flow',
      'market_cap',
      'valuation_status',
    ];
    const escape = (val: unknown): string => {
      if (val === null || val === undefined) return '';
      const s = String(val);
      return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      headers.join(','),
      ...rows.map((r) => headers.map((h) => escape(r[h as keyof StockMetrics])).join(',')),
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'coldeye_screened.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  isMarginalRoe(s: StockMetrics): boolean {
    const minRoe = this.minRoePct() / 100;
    return s.roe !== null && s.roe >= minRoe && s.roe <= minRoe + 0.005;
  }

  isMarginalPayout(s: StockMetrics): boolean {
    return s.payout_ratio !== null && s.payout_ratio >= 0.76 && s.payout_ratio <= 0.80;
  }

  sortLabel(): string {
    const arrow = this.sortDir() === 'ascending' ? '↑' : '↓';
    return `${this.sortKey().replace('_', ' ')} ${arrow}`;
  }

  valuationStatus(s: StockMetrics): 'pass' | 'fail' | 'insufficient' {
    if (s.valuation_status) return s.valuation_status;
    if (s.per === null || s.dividend_yield === null || s.payout_ratio === null) {
      return 'insufficient';
    }
    return s.valuation_pass ? 'pass' : 'fail';
  }

  renderStars(n: number): string {
    return '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(Math.max(0, 5 - n));
  }

  formatPct(v: number | null | undefined): string {
    return v !== null && v !== undefined ? `${(v * 100).toFixed(2)}%` : '—';
  }

  formatMoney(v: number | null | undefined): string {
    if (v === null || v === undefined) return '—';
    if (v >= 1e9) return `RM ${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `RM ${(v / 1e6).toFixed(0)}M`;
    return `RM ${v.toLocaleString()}`;
  }
}
