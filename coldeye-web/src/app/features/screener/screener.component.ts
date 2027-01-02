import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { APPROVED_GATES } from '../../core/config/approved-gates';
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
  | 'market_cap'
  | 'revenue_cagr'
  | 'eps_cagr'
  | 'profitable_years'
  | 'free_cash_flow'
  | 'dividend_streak_years'
  | 'dps_cagr_5y';

type ValuationFilter = 'all' | 'pass' | 'insufficient' | 'fail';

@Component({
  selector: 'app-screener',
  standalone: true,
  imports: [FormsModule, RouterLink, StockModalComponent, CompareModalComponent, ScreenerChartsComponent],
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
  readonly showFullMetrics = signal<boolean>(false);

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
  readonly minRoePct = signal<number>(APPROVED_GATES.pillars.roeMin);
  readonly maxPer = signal<number>(APPROVED_GATES.valuation.perMax);
  readonly minYieldPct = signal<number>(APPROVED_GATES.valuation.yieldMin);
  readonly maxDe = signal<number>(APPROVED_GATES.pillars.deMax);
  readonly minProfYears = signal<number>(APPROVED_GATES.pillars.profitableYearsMin);
  readonly maxPNta = signal<number>(APPROVED_GATES.valuation.pntaMax);
  readonly minMarketCapB = signal<number>(APPROVED_GATES.pillars.mcapMinRM / 1_000_000_000);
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

  readonly activePreset = computed<
    'strict' | 'quality' | 'nearMiss' | 'nearMiss4' | 'valuation' | 'watchlist' | 'all' | null
  >(() => {
    if (this.searchQuery().trim() || this.sectorFilter() !== 'all') return null;
    if (this.watchlistOnly()) return 'watchlist';
    const stars = this.minStarsFilter();
    const val = this.valuationFilter();
    if (stars === 4 && val === 'pass') return 'strict';
    if (stars === 5 && val === 'fail') return 'nearMiss';
    if (stars === 4 && val === 'fail') return 'nearMiss4';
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

  applyPreset(
    preset: 'strict' | 'quality' | 'nearMiss' | 'nearMiss4' | 'valuation' | 'watchlist' | 'all',
  ): void {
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
    } else if (preset === 'nearMiss4') {
      this.minStarsFilter.set(4);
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
    this.autoRelaxedNotice.set(false);
    const overrides = {
      min_roe: this.minRoePct() / 100,
      max_per: this.maxPer(),
      min_dividend_yield: this.minYieldPct() / 100,
      max_debt_to_equity: this.maxDe(),
      min_profitable_years: this.minProfYears(),
      max_price_to_nta: this.maxPNta(),
      min_market_cap_myr: this.minMarketCapB() * 1e9,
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
    this.minRoePct.set(APPROVED_GATES.pillars.roeMin);
    this.maxPer.set(APPROVED_GATES.valuation.perMax);
    this.minYieldPct.set(APPROVED_GATES.valuation.yieldMin);
    this.maxDe.set(APPROVED_GATES.pillars.deMax);
    this.minProfYears.set(APPROVED_GATES.pillars.profitableYearsMin);
    this.maxPNta.set(APPROVED_GATES.valuation.pntaMax);
    this.minMarketCapB.set(APPROVED_GATES.pillars.mcapMinRM / 1_000_000_000);
    this.applyThresholds();
  }

  runLiveScreen(): void {
    this.runningLive.set(true);
    this.autoRelaxedNotice.set(false);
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
        max_price_to_nta: this.maxPNta(),
        min_market_cap_myr: this.minMarketCapB() * 1e9,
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
    const clean = raw.toUpperCase();
    const normalized = clean.endsWith('.KL') ? clean : `${clean}.KL`;
    this.errorMsg.set(null);
    const localMatch = this.stocks().find((s) => s.ticker.toUpperCase() === normalized);
    if (localMatch && !this.screener.apiConnected()) {
      this.selectedStock.set(localMatch);
      return;
    }
    this.screener.getStock(raw).subscribe({
      next: (stock) => {
        const hit = stock ?? localMatch ?? null;
        if (hit) {
          this.selectedStock.set(hit);
        } else {
          this.errorMsg.set(
            `No data found for ${normalized}. Start Python API (\`coldeye serve\`) for live Bursa lookup.`,
          );
        }
      },
      error: () => {
        if (localMatch) {
          this.selectedStock.set(localMatch);
        } else {
          this.errorMsg.set(`Lookup failed for ${normalized}.`);
        }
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
      'revenue_cagr',
      'eps_cagr',
      'profitable_years',
      'dividend_streak_years',
      'dps_cagr_5y',
      'debt_to_equity',
      'free_cash_flow',
      'market_cap',
      'valuation_status',
      'data_period',
      'data_warnings',
    ];
    const escape = (val: unknown): string => {
      if (val === null || val === undefined) return '';
      const s = Array.isArray(val) ? val.join('; ') : String(val);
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
    return this.marginalNoteForRoe(s) !== null;
  }

  isMarginalPayout(s: StockMetrics): boolean {
    return this.marginalNoteForPayout(s) !== null;
  }

  marginalNoteForRoe(s: StockMetrics): string | null {
    if (s.roe === null) return null;
    const pct = Number((s.roe * 100).toFixed(2));
    const thr = this.minRoePct();
    const diff = Number((pct - thr).toFixed(2));
    if (Math.abs(diff) > 0.5) return null;
    return diff >= 0
      ? `Marginal pass (+${diff.toFixed(2)}pp vs ${thr}% bar)`
      : `Marginal near-fail (${diff.toFixed(2)}pp vs ${thr}% bar)`;
  }

  marginalNoteForYield(s: StockMetrics): string | null {
    if (s.dividend_yield === null) return null;
    const pct = Number((s.dividend_yield * 100).toFixed(2));
    const thr = this.minYieldPct();
    const diff = Number((pct - thr).toFixed(2));
    if (Math.abs(diff) > 0.5) return null;
    return diff >= 0
      ? `Marginal pass (+${diff.toFixed(2)}pp vs ${thr}% bar)`
      : `Marginal near-fail (${diff.toFixed(2)}pp vs ${thr}% bar)`;
  }

  marginalNoteForPayout(s: StockMetrics): string | null {
    if (s.payout_ratio === null) return null;
    const pct = Number((s.payout_ratio * 100).toFixed(2));
    const diffLow = Number((pct - 40).toFixed(2));
    if (Math.abs(diffLow) <= 4.0) {
      return diffLow >= 0
        ? `Marginal pass (+${diffLow.toFixed(2)}pp above 40% floor)`
        : `Marginal near-fail (${diffLow.toFixed(2)}pp below 40% floor)`;
    }
    const diffHigh = Number((80 - pct).toFixed(2));
    if (Math.abs(diffHigh) <= 4.0) {
      return diffHigh >= 0
        ? `Marginal pass (${diffHigh.toFixed(2)}pp below 80% cap)`
        : `Marginal near-fail (+${Math.abs(diffHigh).toFixed(2)}pp above 80% cap)`;
    }
    return null;
  }

  marginalNoteForPer(s: StockMetrics): string | null {
    if (s.per === null || s.per <= 0) return null;
    const val = Number(s.per.toFixed(2));
    const cap = this.maxPer();
    const diff = Number((cap - val).toFixed(2));
    if (Math.abs(diff) > 1.0) return null;
    return diff >= 0
      ? `Marginal pass (${diff.toFixed(2)}x below ${cap}x cap)`
      : `Marginal near-fail (+${Math.abs(diff).toFixed(2)}x above ${cap}x cap)`;
  }

  marginalNoteForPNta(s: StockMetrics): string | null {
    if (s.price_to_nta === null || s.price_to_nta === undefined) return null;
    const val = Number(s.price_to_nta.toFixed(2));
    const cap = this.maxPNta();
    const diff = Number((cap - val).toFixed(2));
    if (Math.abs(diff) > 0.25) return null;
    return diff >= 0
      ? `Marginal pass (${diff.toFixed(2)}x below ${cap}x cap)`
      : `Marginal near-fail (+${Math.abs(diff).toFixed(2)}x above ${cap}x cap)`;
  }

  marginalNoteForDe(s: StockMetrics): string | null {
    if (s.debt_to_equity === null) return null;
    const val = Number(s.debt_to_equity.toFixed(2));
    const cap = this.maxDe();
    const diff = Number((cap - val).toFixed(2));
    if (Math.abs(diff) > 0.1) return null;
    return diff >= 0
      ? `Marginal pass (${diff.toFixed(2)} below ${cap} cap)`
      : `Marginal near-fail (+${Math.abs(diff).toFixed(2)} above ${cap} cap)`;
  }

  readonly pillarPassSummary = computed(() => {
    const all = this.stocks();
    const total = all.length;
    if (total === 0) return [];
    const items = [
      { label: '⭐1 Mgmt', count: all.filter((s) => s.star1_management).length },
      { label: '⭐2 Growth', count: all.filter((s) => s.star2_growth).length },
      { label: '⭐3 Stab (4y)', count: all.filter((s) => s.star3_stability).length },
      { label: '⭐4 Fin', count: all.filter((s) => s.star4_financial_strength).length },
      { label: '⭐5 Scale', count: all.filter((s) => s.star5_scale).length },
    ];
    return items.map((x) => ({
      ...x,
      total,
      pct: Math.round((x.count / total) * 100),
    }));
  });

  tradingDaysAge(iso: string | null, now = new Date()): number | null {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const startUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    const endUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    if (endUtc <= startUtc) return 0;
    let count = 0;
    for (let t = startUtc + 86_400_000; t <= endUtc; t += 86_400_000) {
      const day = new Date(t).getUTCDay();
      if (day !== 0 && day !== 6) count += 1;
    }
    return count;
  }

  snapshotAgeDays(): number | null {
    if (this.screener.dataSource() === 'live') return 0;
    return this.tradingDaysAge(this.screener.snapshotUpdated());
  }

  isSnapshotStale(): boolean {
    const age = this.snapshotAgeDays();
    return age !== null && age > 3;
  }

  trackRecordReturnPct(baseline: number | null, current: number | null): number | null {
    if (baseline === null || current === null || baseline <= 0) return null;
    return ((current - baseline) / baseline) * 100;
  }

  valuationFailReasons(s: StockMetrics): string[] {
    const reasons: string[] = [];
    const maxPer = this.maxPer();
    const minY = this.minYieldPct() / 100;
    const maxPNta = this.maxPNta();
    if (s.per !== null && (s.per <= 0 || Math.round(s.per * 100) > Math.round(maxPer * 100))) {
      reasons.push(`PER ${s.per.toFixed(2)}x`);
    }
    if (s.dividend_yield !== null) {
      if (Math.round(s.dividend_yield * 10000) < Math.round(minY * 10000)) {
        reasons.push(`Yield ${(s.dividend_yield * 100).toFixed(2)}%`);
      } else if (Math.round(s.dividend_yield * 10000) > 1500) {
        reasons.push(`Yield ${(s.dividend_yield * 100).toFixed(2)}% (>15%)`);
      }
    }
    if (s.payout_ratio !== null) {
      const p = Math.round(s.payout_ratio * 10000);
      if (p < 4000 || p > 8000) {
        reasons.push(`Payout ${(s.payout_ratio * 100).toFixed(2)}%`);
      }
    }
    if (
      s.price_to_nta !== null &&
      s.price_to_nta !== undefined &&
      Math.round(s.price_to_nta * 100) > Math.round(maxPNta * 100)
    ) {
      reasons.push(`P/NTA ${s.price_to_nta.toFixed(2)}x`);
    }
    return reasons;
  }

  formatSnapshotTime(iso: string | null): string {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
      const formatted = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kuala_Lumpur',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(d);
      return `${formatted.replace(',', '')} MYT`;
    } catch {
      return iso.slice(0, 16);
    }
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
    const abs = Math.abs(v);
    const sign = v < 0 ? '-' : '';
    if (abs >= 1e9) return `${sign}RM ${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}RM ${(abs / 1e6).toFixed(0)}M`;
    return `${sign}RM ${abs.toLocaleString()}`;
  }
}
