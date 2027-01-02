import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, map, of, shareReplay, tap } from 'rxjs';
import { APPROVED_GATES } from '../config/approved-gates';
import {
  ColdEyeQuote,
  PricePoint,
  ScreenRequest,
  ScreenResponse,
  ScreenerConfig,
  SnapshotChangelogEntry,
  StockMetrics,
  TrackRecordEntry,
} from '../models/screener.models';

export const DEFAULT_CONFIG: ScreenerConfig = {
  min_roe: APPROVED_GATES.pillars.roeMin / 100,
  min_revenue_cagr: APPROVED_GATES.pillars.revCagrMin / 100,
  min_eps_cagr: APPROVED_GATES.pillars.epsCagrMin / 100,
  min_profitable_years: APPROVED_GATES.pillars.profitableYearsMin,
  max_debt_to_equity: APPROVED_GATES.pillars.deMax,
  min_free_cash_flow: 0.0,
  min_market_cap_myr: APPROVED_GATES.pillars.mcapMinRM,
  max_per: APPROVED_GATES.valuation.perMax,
  min_dividend_yield: APPROVED_GATES.valuation.yieldMin / 100,
  max_dividend_yield: APPROVED_GATES.valuation.yieldMax / 100,
  min_payout_ratio: APPROVED_GATES.valuation.payoutMin / 100,
  max_payout_ratio: APPROVED_GATES.valuation.payoutMax / 100,
  max_price_to_nta: APPROVED_GATES.valuation.pntaMax,
  tickers: [
    '1155.KL', '1295.KL', '1023.KL', '1066.KL', '5819.KL', '5347.KL',
    '5209.KL', '6033.KL', '5031.KL', '4863.KL', '4707.KL', '2089.KL',
    '5246.KL', '5398.KL', '5106.KL',
  ],
  output_dir: './data',
};

export const SNAPSHOT_STOCKS: StockMetrics[] = [
  {
    ticker: '1295.KL',
    name: 'Public Bank Berhad',
    sector: 'Financial Services',
    price: 4.52,
    market_cap: 87_730_000_000,
    roe: 0.128,
    revenue_cagr: 0.062,
    eps_cagr: 0.071,
    profitable_years: 5,
    debt_to_equity: 0.42,
    free_cash_flow: 5_420_000_000,
    per: 12.6,
    dividend_yield: 0.0465,
    payout_ratio: 0.56,
    stars: 5,
    star1_management: true,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: true,
  },
  {
    ticker: '1155.KL',
    name: 'Malayan Banking Berhad (Maybank)',
    sector: 'Financial Services',
    price: 10.48,
    market_cap: 126_450_000_000,
    roe: 0.112,
    revenue_cagr: 0.058,
    eps_cagr: 0.064,
    profitable_years: 5,
    debt_to_equity: 0.55,
    free_cash_flow: 7_180_000_000,
    per: 12.1,
    dividend_yield: 0.0585,
    payout_ratio: 0.72,
    stars: 5,
    star1_management: true,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: true,
  },
  {
    ticker: '1023.KL',
    name: 'CIMB Group Holdings Berhad',
    sector: 'Financial Services',
    price: 8.15,
    market_cap: 87_120_000_000,
    roe: 0.114,
    revenue_cagr: 0.067,
    eps_cagr: 0.095,
    profitable_years: 5,
    debt_to_equity: 0.61,
    free_cash_flow: 4_850_000_000,
    per: 10.8,
    dividend_yield: 0.048,
    payout_ratio: 0.55,
    stars: 5,
    star1_management: true,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: true,
  },
  {
    ticker: '5819.KL',
    name: 'Hong Leong Bank Berhad',
    sector: 'Financial Services',
    price: 20.6,
    market_cap: 44_650_000_000,
    roe: 0.118,
    revenue_cagr: 0.049,
    eps_cagr: 0.082,
    profitable_years: 5,
    debt_to_equity: 0.38,
    free_cash_flow: 3_120_000_000,
    per: 10.4,
    dividend_yield: 0.036,
    payout_ratio: 0.38,
    stars: 5,
    star1_management: true,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: false,
  },
  {
    ticker: '1066.KL',
    name: 'RHB Bank Berhad',
    sector: 'Financial Services',
    price: 6.45,
    market_cap: 28_120_000_000,
    roe: 0.096,
    revenue_cagr: 0.044,
    eps_cagr: 0.056,
    profitable_years: 5,
    debt_to_equity: 0.49,
    free_cash_flow: 2_340_000_000,
    per: 9.4,
    dividend_yield: 0.062,
    payout_ratio: 0.61,
    stars: 4,
    star1_management: false,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: true,
  },
  {
    ticker: '2089.KL',
    name: 'United Plantations Berhad',
    sector: 'Consumer Defensive',
    price: 31.2,
    market_cap: 12_980_000_000,
    roe: 0.224,
    revenue_cagr: 0.094,
    eps_cagr: 0.118,
    profitable_years: 5,
    debt_to_equity: 0.02,
    free_cash_flow: 690_000_000,
    per: 14.2,
    dividend_yield: 0.049,
    payout_ratio: 0.71,
    stars: 5,
    star1_management: true,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: true,
  },
  {
    ticker: '5209.KL',
    name: 'Gas Malaysia Berhad',
    sector: 'Utilities',
    price: 4.02,
    market_cap: 5_160_000_000,
    roe: 0.275,
    revenue_cagr: 0.055,
    eps_cagr: 0.088,
    profitable_years: 5,
    debt_to_equity: 0.28,
    free_cash_flow: 410_000_000,
    per: 12.9,
    dividend_yield: 0.057,
    payout_ratio: 0.74,
    stars: 5,
    star1_management: true,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: true,
  },
  {
    ticker: '5031.KL',
    name: 'TIME dotCom Berhad',
    sector: 'Communication Services',
    price: 4.88,
    market_cap: 9_020_000_000,
    roe: 0.115,
    revenue_cagr: 0.081,
    eps_cagr: 0.068,
    profitable_years: 5,
    debt_to_equity: 0.12,
    free_cash_flow: 380_000_000,
    per: 18.6,
    dividend_yield: 0.043,
    payout_ratio: 0.78,
    stars: 5,
    star1_management: true,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: false,
  },
  {
    ticker: '4863.KL',
    name: 'Telekom Malaysia Berhad',
    sector: 'Communication Services',
    price: 6.72,
    market_cap: 25_790_000_000,
    roe: 0.184,
    revenue_cagr: 0.036,
    eps_cagr: 0.104,
    profitable_years: 5,
    debt_to_equity: 0.56,
    free_cash_flow: 1_950_000_000,
    per: 13.8,
    dividend_yield: 0.042,
    payout_ratio: 0.52,
    stars: 5,
    star1_management: true,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: true,
  },
  {
    ticker: '5347.KL',
    name: 'Tenaga Nasional Berhad',
    sector: 'Utilities',
    price: 14.1,
    market_cap: 81_950_000_000,
    roe: 0.064,
    revenue_cagr: 0.048,
    eps_cagr: 0.032,
    profitable_years: 5,
    debt_to_equity: 1.18,
    free_cash_flow: 4_100_000_000,
    per: 21.4,
    dividend_yield: 0.034,
    payout_ratio: 0.65,
    stars: 2,
    star1_management: false,
    star2_growth: false,
    star3_stability: true,
    star4_financial_strength: false,
    star5_scale: true,
    valuation_pass: false,
  },
  {
    ticker: '5246.KL',
    name: 'Westports Holdings Berhad',
    sector: 'Industrials',
    price: 4.42,
    market_cap: 15_070_000_000,
    roe: 0.228,
    revenue_cagr: 0.045,
    eps_cagr: 0.059,
    profitable_years: 5,
    debt_to_equity: 0.34,
    free_cash_flow: 860_000_000,
    per: 17.5,
    dividend_yield: 0.041,
    payout_ratio: 0.75,
    stars: 5,
    star1_management: true,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: false,
  },
  {
    ticker: '5106.KL',
    name: 'Axis Real Estate Investment Trust',
    sector: 'Real Estate',
    price: 2.16,
    market_cap: 7_810_000_000,
    roe: 0.104,
    revenue_cagr: 0.052,
    eps_cagr: 0.061,
    profitable_years: 5,
    debt_to_equity: 0.31,
    free_cash_flow: 340_000_000,
    per: 14.5,
    dividend_yield: 0.051,
    payout_ratio: 0.79,
    stars: 5,
    star1_management: true,
    star2_growth: true,
    star3_stability: true,
    star4_financial_strength: true,
    star5_scale: true,
    valuation_pass: true,
  },
];

export const DEFAULT_QUOTES: ColdEyeQuote[] = [
  {
    zh: '反向 + 成长 + 时间 = 财富',
    en: 'Contrarian + Growth + Time = Wealth',
    tag: 'Equation',
  },
  {
    zh: '投资者把注意力集中在 EPS 上，永远错不了。',
    en: 'Investors who focus on EPS can never go wrong.',
    tag: 'Earnings',
  },
  {
    zh: '价值是本，价格是末，多数人失败在舍本逐末。',
    en: 'Value is the root, price is the branch; most fail by chasing the branch.',
    tag: 'Valuation',
  },
  {
    zh: '股票投资的第一个原则是『不亏本』。',
    en: 'The first rule of stock investing is: do not lose capital.',
    tag: 'Risk',
  },
  {
    zh: '五星级股票如根深巨树，即使干旱，亦不枯死。',
    en: 'Five-star stocks are like deep-rooted giant trees; even in drought, they do not wither.',
    tag: 'Quality',
  },
  {
    zh: '股市赚钱不靠『炒』。',
    en: 'Making money in the stock market does not come from speculation.',
    tag: 'Discipline',
  },
  {
    zh: '越勤劳，做得越多，收获往往越少。',
    en: 'The busier you trade, the less you often harvest.',
    tag: 'Patience',
  },
  {
    zh: '领导人是否诚实可靠，永远是选股时首先要考虑的条件。',
    en: 'Whether leadership is honest and reliable is always the first criterion.',
    tag: 'Management',
  },
];

@Injectable({ providedIn: 'root' })
export class ScreenerService {
  private readonly http = inject(HttpClient);
  readonly apiConnected = signal<boolean>(false);
  readonly dataSource = signal<'live' | 'csv' | 'snapshot'>('snapshot');
  readonly snapshotUpdated = signal<string | null>(null);
  readonly snapshotVersion = signal<string | null>(null);
  readonly snapshotSourceName = signal<string>('Yahoo Finance (yfinance)');
  readonly snapshotChangelog = signal<SnapshotChangelogEntry[]>([]);
  readonly universePolicy = signal<string | null>(null);
  readonly trackRecord = signal<TrackRecordEntry[]>([]);
  readonly knownStocks = signal<StockMetrics[]>(SNAPSHOT_STOCKS);
  private cachedSnapshotStocks: StockMetrics[] = [];
  private snapshotInFlight$?: Observable<StockMetrics[]>;

  private parseStringList(raw: unknown): string[] {
    if (Array.isArray(raw)) return raw.map(String);
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed || trimmed === '[]') return [];
      try {
        const parsed = JSON.parse(trimmed.replace(/'/g, '"'));
        return Array.isArray(parsed) ? parsed.map(String) : [trimmed];
      } catch {
        return [trimmed];
      }
    }
    return [];
  }

  private normalizeRow(row: StockMetrics): StockMetrics {
    const warnings = this.parseStringList(row.data_warnings);
    const basisNotes = this.parseStringList(row.basis_notes);
    const rawAuditNotes = this.parseStringList(row.raw_audit_notes);

    let perSource = row.per_source ?? null;
    if (perSource && perSource.includes('Yahoo trailingPE') && perSource.includes(';')) {
      rawAuditNotes.push(perSource);
      perSource = 'FY Basic EPS (sanity fallback)';
    }

    let payoutSource = row.payout_source ?? null;
    if (payoutSource && payoutSource.includes('vs Cash') && payoutSource.includes(';')) {
      rawAuditNotes.push(payoutSource);
      payoutSource = 'Reconciled TTM DPS/EPS';
    }

    return {
      ...row,
      per_source: perSource,
      payout_source: payoutSource,
      data_warnings: warnings,
      basis_notes: basisNotes,
      raw_audit_notes: Array.from(new Set(rawAuditNotes)),
    };
  }

  checkHealth(): Observable<boolean> {
    return this.http.get<{ status: string }>('/api/health').pipe(
      map((res) => res?.status === 'ok'),
      tap((ok) => this.apiConnected.set(ok)),
      catchError(() => {
        this.apiConnected.set(false);
        return of(false);
      }),
    );
  }

  getConfig(): Observable<ScreenerConfig> {
    return this.http.get<ScreenerConfig>('/api/config').pipe(
      catchError(() => of(DEFAULT_CONFIG)),
    );
  }

  ensureSnapshotLoaded(): Observable<StockMetrics[]> {
    if (this.cachedSnapshotStocks.length > 0) {
      return of(this.cachedSnapshotStocks);
    }
    if (this.snapshotInFlight$) {
      return this.snapshotInFlight$;
    }
    this.snapshotInFlight$ = this.http
      .get<
        | StockMetrics[]
        | {
            generated_at?: string;
            snapshot_version?: string;
            source_name?: string;
            universe_policy?: string;
            track_record?: TrackRecordEntry[];
            changelog?: SnapshotChangelogEntry[];
            stocks?: StockMetrics[];
          }
      >('data/coldeye_snapshot.json')
      .pipe(
        map((payload) => {
          const rows = this.parseStaticSnapshot(payload);
          const resolved = rows.length > 0 ? rows : SNAPSHOT_STOCKS;
          this.knownStocks.set(resolved);
          return resolved;
        }),
        catchError(() => of(SNAPSHOT_STOCKS)),
        finalize(() => {
          this.snapshotInFlight$ = undefined;
        }),
        shareReplay(1),
      );
    return this.snapshotInFlight$;
  }

  findByCode(code: string): StockMetrics | undefined {
    const clean = code.trim().toUpperCase().replace(/\.KL$/i, '');
    const ticker = `${clean}.KL`;
    const pool = this.knownStocks().length > 0 ? this.knownStocks() : SNAPSHOT_STOCKS;
    return pool.find((s) => s.ticker.toUpperCase() === ticker);
  }

  private parseStaticSnapshot(
    payload:
      | StockMetrics[]
      | {
          generated_at?: string;
          snapshot_version?: string;
          source_name?: string;
          universe_policy?: string;
          track_record?: TrackRecordEntry[];
          changelog?: SnapshotChangelogEntry[];
          stocks?: StockMetrics[];
        },
  ): StockMetrics[] {
    if (Array.isArray(payload)) {
      const normalized = payload.map((r) => this.normalizeRow(r));
      this.cachedSnapshotStocks = normalized;
      this.knownStocks.set(normalized);
      return normalized;
    }
    if (payload.generated_at) {
      this.snapshotUpdated.set(payload.generated_at);
    }
    if (payload.snapshot_version) {
      this.snapshotVersion.set(payload.snapshot_version);
    }
    if (payload.source_name) {
      this.snapshotSourceName.set(payload.source_name);
    }
    if (payload.universe_policy) {
      this.universePolicy.set(payload.universe_policy);
    }
    if (Array.isArray(payload.track_record)) {
      this.trackRecord.set(payload.track_record);
    }
    if (Array.isArray(payload.changelog)) {
      this.snapshotChangelog.set(payload.changelog);
    }
    const rows = Array.isArray(payload.stocks) ? payload.stocks.map((r) => this.normalizeRow(r)) : [];
    this.cachedSnapshotStocks = rows;
    if (rows.length > 0) this.knownStocks.set(rows);
    return rows;
  }

  getResults(minStars = 4, overrides?: ScreenRequest): Observable<ScreenResponse> {
    return this.http.get<ScreenResponse>(`/api/results?min_stars=${minStars}`).pipe(
      tap((res) => {
        this.apiConnected.set(true);
        this.dataSource.set(res.full.length > 0 ? 'csv' : 'snapshot');
      }),
      map((res) => {
        if (res.full.length === 0) {
          return this.evaluateList(SNAPSHOT_STOCKS, minStars, overrides);
        }
        const normalizedFull = res.full.map((r) => this.normalizeRow(r));
        this.knownStocks.set(normalizedFull);
        return overrides
          ? this.evaluateList(normalizedFull, minStars, overrides, res.source)
          : {
              ...res,
              full: normalizedFull,
              winners: res.winners.map((w) => this.normalizeRow(w)),
            };
      }),
      catchError(() => {
        this.apiConnected.set(false);
        this.dataSource.set('snapshot');
        return this.http
          .get<
            | StockMetrics[]
            | {
                generated_at?: string;
                snapshot_version?: string;
                source_name?: string;
                universe_policy?: string;
                track_record?: TrackRecordEntry[];
                changelog?: SnapshotChangelogEntry[];
                stocks?: StockMetrics[];
              }
          >('data/coldeye_snapshot.json')
          .pipe(
            map((payload) => {
              const rows = this.parseStaticSnapshot(payload);
              return this.evaluateList(rows.length > 0 ? rows : SNAPSHOT_STOCKS, minStars, overrides, 'snapshot');
            }),
            catchError(() => of(this.evaluateList(SNAPSHOT_STOCKS, minStars, overrides, 'snapshot'))),
          );
      }),
    );
  }

  runScreen(req: ScreenRequest): Observable<ScreenResponse> {
    return this.http.post<ScreenResponse>('/api/screen', req).pipe(
      map((res) => ({
        ...res,
        full: res.full.map((r) => this.normalizeRow(r)),
        winners: res.winners.map((w) => this.normalizeRow(w)),
      })),
      tap((res) => {
        this.apiConnected.set(true);
        this.dataSource.set('live');
        if (res.full.length > 0) this.knownStocks.set(res.full);
      }),
      catchError(() => {
        this.apiConnected.set(false);
        this.dataSource.set('snapshot');
        return this.http
          .get<
            | StockMetrics[]
            | {
                generated_at?: string;
                snapshot_version?: string;
                source_name?: string;
                universe_policy?: string;
                track_record?: TrackRecordEntry[];
                changelog?: SnapshotChangelogEntry[];
                stocks?: StockMetrics[];
              }
          >('data/coldeye_snapshot.json')
          .pipe(
            map((payload) => {
              const rows = this.parseStaticSnapshot(payload);
              return this.evaluateList(
                rows.length > 0 ? rows : SNAPSHOT_STOCKS,
                req.min_stars ?? 4,
                req,
                'snapshot',
              );
            }),
            catchError(() => of(this.evaluateList(SNAPSHOT_STOCKS, req.min_stars ?? 4, req, 'snapshot'))),
          );
      }),
    );
  }

  getStock(ticker: string): Observable<StockMetrics | null> {
    const clean = ticker.trim().toUpperCase();
    const normalized = clean.endsWith('.KL') ? clean : `${clean}.KL`;
    return this.http.get<StockMetrics>(`/api/stocks/${encodeURIComponent(normalized)}`).pipe(
      map((s) => this.normalizeRow(s)),
      tap(() => this.apiConnected.set(true)),
      catchError(() => {
        const pool = this.cachedSnapshotStocks.length > 0 ? this.cachedSnapshotStocks : SNAPSHOT_STOCKS;
        const found = pool.find((s) => s.ticker.toUpperCase() === normalized) ?? null;
        return of(found ? this.normalizeRow(found) : null);
      }),
    );
  }

  getStockHistory(ticker: string, fallback: PricePoint[] = []): Observable<PricePoint[]> {
    const normalized = ticker.trim().toUpperCase().endsWith('.KL')
      ? ticker.trim().toUpperCase()
      : `${ticker.trim().toUpperCase()}.KL`;
    return this.http
      .get<{ points?: PricePoint[] }>(`/api/stocks/${encodeURIComponent(normalized)}/history?period=1y&interval=1wk`)
      .pipe(
        map((res) => (res?.points && res.points.length > 0 ? res.points : fallback)),
        catchError(() => of(fallback)),
      );
  }

  getQuotes(): Observable<ColdEyeQuote[]> {
    return this.http.get<ColdEyeQuote[]>('/api/quotes').pipe(
      catchError(() => of(DEFAULT_QUOTES)),
    );
  }

  evaluateList(
    stocks: StockMetrics[],
    minStars: number,
    overrides?: ScreenRequest,
    source = 'snapshot',
  ): ScreenResponse {
    const minRoe = overrides?.min_roe ?? DEFAULT_CONFIG.min_roe;
    const minRevCagr = overrides?.min_revenue_cagr ?? DEFAULT_CONFIG.min_revenue_cagr;
    const minEpsCagr = overrides?.min_eps_cagr ?? DEFAULT_CONFIG.min_eps_cagr;
    const maxPer = overrides?.max_per ?? DEFAULT_CONFIG.max_per;
    const minYield = overrides?.min_dividend_yield ?? DEFAULT_CONFIG.min_dividend_yield;
    const maxYield = overrides?.max_dividend_yield ?? DEFAULT_CONFIG.max_dividend_yield;
    const minPayout = overrides?.min_payout_ratio ?? DEFAULT_CONFIG.min_payout_ratio;
    const maxPayout = overrides?.max_payout_ratio ?? DEFAULT_CONFIG.max_payout_ratio;
    const maxDe = overrides?.max_debt_to_equity ?? DEFAULT_CONFIG.max_debt_to_equity;
    const minProfYears = overrides?.min_profitable_years ?? DEFAULT_CONFIG.min_profitable_years;
    const maxPNta = overrides?.max_price_to_nta ?? DEFAULT_CONFIG.max_price_to_nta ?? 2.5;
    const minMcap = overrides?.min_market_cap_myr ?? DEFAULT_CONFIG.min_market_cap_myr;

    const round4 = (n: number) => Math.round(n * 10000);
    const round2 = (n: number) => Math.round(n * 100);

    const evaluated = stocks.map((raw) => {
      const s = this.normalizeRow(raw);
      const s1 = s.roe !== null && round4(s.roe) >= round4(minRoe);
      const s2 =
        s.revenue_cagr !== null &&
        s.eps_cagr !== null &&
        round4(s.revenue_cagr) >= round4(minRevCagr) &&
        round4(s.eps_cagr) >= round4(minEpsCagr);
      const s3 = s.profitable_years >= minProfYears;
      const isFcfExempt = s.sector === 'Financial Services' || s.sector === 'Real Estate';
      const s4 = isFcfExempt
        ? s.debt_to_equity !== null
          ? round2(s.debt_to_equity) <= round2(maxDe)
          : s.roe !== null && round4(s.roe) >= round4(minRoe)
        : s.debt_to_equity !== null &&
          round2(s.debt_to_equity) <= round2(maxDe) &&
          s.free_cash_flow !== null &&
          s.free_cash_flow > 0;
      const s5 = s.market_cap !== null && s.market_cap >= minMcap;
      const stars = [s1, s2, s3, s4, s5].filter(Boolean).length;

      const hasValData =
        s.per !== null && s.dividend_yield !== null && s.payout_ratio !== null;
      const perOk = s.per !== null && s.per > 0 && round2(s.per) <= round2(maxPer);
      const yieldOk =
        s.dividend_yield !== null &&
        round4(s.dividend_yield) >= round4(minYield) &&
        round4(s.dividend_yield) <= round4(maxYield);
      const payoutOk =
        s.payout_ratio !== null &&
        round4(s.payout_ratio) >= round4(minPayout) &&
        round4(s.payout_ratio) <= round4(maxPayout);
      const pNtaOk =
        s.price_to_nta === null ||
        s.price_to_nta === undefined ||
        round2(s.price_to_nta) <= round2(maxPNta);

      const valuationStatus: 'pass' | 'fail' | 'insufficient' = !hasValData
        ? 'insufficient'
        : perOk && yieldOk && payoutOk && pNtaOk
          ? 'pass'
          : 'fail';

      const hasCore =
        s.roe !== null &&
        s.revenue_cagr !== null &&
        s.eps_cagr !== null &&
        s.market_cap !== null;
      const hasStrength =
        isFcfExempt || (s.debt_to_equity !== null && s.free_cash_flow !== null);

      const exemptNote = isFcfExempt ? `${s.sector}: FCF N/A (exempt); D/E ex-deposits` : '';
      const notes = s.notes ? s.notes : exemptNote;

      const dataWarnings: string[] = [];
      const basisNotes: string[] = [];
      if (s.per !== null && (s.per < 2.0 || s.per > 100.0)) {
        dataWarnings.push(`Extreme PER (${s.per.toFixed(2)}x) — verify earnings base`);
      }
      if (
        s.payout_ratio !== null &&
        s.dividend_yield !== null &&
        s.per !== null &&
        s.per > 0
      ) {
        const impliedPayout = s.dividend_yield * s.per;
        const gap = Math.abs(s.payout_ratio - impliedPayout);
        if (gap > 0.10) {
          dataWarnings.push(
            `Payout ${(s.payout_ratio * 100).toFixed(1)}% vs Yield×PER ${(impliedPayout * 100).toFixed(1)}% (>10pp gap)`,
          );
        } else if (gap > 0.05) {
          basisNotes.push(
            `Basis differs (${(gap * 100).toFixed(1)}pp gap): Stated TTM Payout ${(s.payout_ratio * 100).toFixed(1)}% vs Trailing Yield×PER ${(impliedPayout * 100).toFixed(1)}%`,
          );
        }
      }
      if (s.dividend_yield !== null && s.dividend_yield > 0.07) {
        dataWarnings.push(`High trailing yield (${(s.dividend_yield * 100).toFixed(1)}%) — verify sustainability`);
      }

      return {
        ...s,
        stars,
        star1_management: s1,
        star2_growth: s2,
        star3_stability: s3,
        star4_financial_strength: s4,
        star5_scale: s5,
        valuation_pass: valuationStatus === 'pass',
        valuation_status: valuationStatus,
        data_sufficient: hasValData && hasCore && hasStrength,
        data_warnings: dataWarnings,
        basis_notes: basisNotes,
        notes,
      };
    });

    const winners = evaluated
      .filter((s) => s.stars >= minStars && (overrides?.no_valuation_filter || s.valuation_pass))
      .sort((a, b) => b.stars - a.stars || (b.dividend_yield ?? 0) - (a.dividend_yield ?? 0));

    return {
      source,
      full: evaluated,
      winners,
      total: evaluated.length,
      winners_count: winners.length,
    };
  }
}
