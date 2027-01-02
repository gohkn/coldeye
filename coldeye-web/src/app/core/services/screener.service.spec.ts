import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { APPROVED_GATES } from '../config/approved-gates';
import { DEFAULT_CONFIG, SNAPSHOT_STOCKS, ScreenerService } from './screener.service';

describe('ScreenerService', () => {
  let service: ScreenerService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ScreenerService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('falls back to snapshot stocks when /api/results and static json fail', () => {
    let resultTotal = 0;
    let winnersCount = 0;

    service.getResults(4).subscribe((res) => {
      resultTotal = res.total;
      winnersCount = res.winners_count;
    });

    const apiReq = httpMock.expectOne('/api/results?min_stars=4');
    apiReq.error(new ProgressEvent('error'));

    const staticReq = httpMock.expectOne('data/coldeye_snapshot.json');
    staticReq.error(new ProgressEvent('error'));

    expect(resultTotal).toBe(SNAPSHOT_STOCKS.length);
    expect(winnersCount).toBeGreaterThan(0);
    expect(service.dataSource()).toBe('snapshot');
  });

  it('returns live API results when backend responds', () => {
    let source = '';

    service.getResults(4).subscribe((res) => {
      source = res.source;
    });

    const req = httpMock.expectOne('/api/results?min_stars=4');
    req.flush({
      source: 'data/coldeye_full.csv',
      full: [SNAPSHOT_STOCKS[0]],
      winners: [SNAPSHOT_STOCKS[0]],
      total: 1,
      winners_count: 1,
    });

    expect(source).toBe('data/coldeye_full.csv');
    expect(service.apiConnected()).toBe(true);
    expect(service.dataSource()).toBe('csv');
  });

  it('re-evaluates stars and valuation when threshold overrides change', () => {
    const strict = service.evaluateList(SNAPSHOT_STOCKS, 4, { max_per: 10.0 });
    const relaxed = service.evaluateList(SNAPSHOT_STOCKS, 4, { max_per: 25.0 });
    expect(relaxed.winners_count).toBeGreaterThan(strict.winners_count);
  });

  it('marks stocks with missing valuation inputs as insufficient', () => {
    const res = service.evaluateList(
      [{ ...SNAPSHOT_STOCKS[0], per: null, payout_ratio: null }],
      4,
    );
    expect(res.full[0].valuation_pass).toBe(false);
    expect(res.full[0].valuation_status).toBe('insufficient');
    expect(res.full[0].data_sufficient).toBe(false);
  });

  it('exempts Financial Services from FCF > 0 even when FCF is negative', () => {
    const res = service.evaluateList(
      [
        {
          ...SNAPSHOT_STOCKS[0],
          sector: 'Financial Services',
          profitable_years: 4,
          debt_to_equity: 0.56,
          free_cash_flow: -16_020_000_000,
        },
      ],
      4,
    );
    expect(res.full[0].stars).toBe(5);
    expect(res.full[0].star4_financial_strength).toBe(true);
    expect(res.full[0].notes).toContain('FCF N/A (exempt)');
  });

  it('flags data_warnings when Payout diverges > 10pp from Yield × PER', () => {
    const res = service.evaluateList(
      [
        {
          ...SNAPSHOT_STOCKS[0],
          dividend_yield: 0.0268,
          per: 14.63,
          payout_ratio: 0.268,
        },
      ],
      4,
    );
    expect(res.full[0].data_warnings?.length).toBeGreaterThan(0);
    expect(res.full[0].data_warnings?.[0]).toContain('10pp');
  });

  it('treats 0.09999 ROE (10.00% displayed) as passing Star 1 and enforces P/NTA <= 2.5x', () => {
    const res = service.evaluateList(
      [
        {
          ...SNAPSHOT_STOCKS[0],
          roe: 0.099989995,
          price_to_nta: 2.8,
        },
      ],
      4,
    );
    expect(res.full[0].star1_management).toBe(true);
    expect(res.full[0].valuation_pass).toBe(false);
    expect(res.full[0].valuation_status).toBe('fail');
  });

  it('parses metadata, changelog, and resolves getStock from cached static snapshot', () => {
    service.getResults(4).subscribe();

    const apiReq = httpMock.expectOne('/api/results?min_stars=4');
    apiReq.error(new ProgressEvent('error'));

    const staticReq = httpMock.expectOne('data/coldeye_snapshot.json');
    staticReq.flush({
      generated_at: '2026-12-31T18:00:00+00:00',
      snapshot_version: '20261231-1800',
      source_name: 'Yahoo Finance (yfinance)',
      changelog: [{ version: '20261231-1800', date: '2026-12-31', summary: 'Initial' }],
      stocks: [{ ...SNAPSHOT_STOCKS[0], ticker: '2488.KL', name: 'Alliance Bank' }],
    });

    expect(service.snapshotUpdated()).toBe('2026-12-31T18:00:00+00:00');
    expect(service.snapshotVersion()).toBe('20261231-1800');
    expect(service.snapshotSourceName()).toBe('Yahoo Finance (yfinance)');
    expect(service.snapshotChangelog().length).toBe(1);

    let lookedUp: string | undefined;
    service.getStock('2488').subscribe((s) => {
      lookedUp = s?.ticker;
    });
    const stockReq = httpMock.expectOne('/api/stocks/2488.KL');
    stockReq.error(new ProgressEvent('error'));
    expect(lookedUp).toBe('2488.KL');
  });

  it('defensively normalizes stringified CSV data_warnings and applies payout/CAGR overrides', () => {
    const csvMalformed = {
      ...SNAPSHOT_STOCKS[0],
      data_warnings: "['Sample warning']" as unknown as string[],
      revenue_cagr: 0.04,
      eps_cagr: 0.06,
      payout_ratio: 0.56,
    };
    const res1 = service.evaluateList([csvMalformed], 4, { min_revenue_cagr: 0.05 });
    expect(res1.full[0].star2_growth).toBe(false);
    expect(Array.isArray(res1.full[0].data_warnings)).toBe(true);

    const apiReq = service.getResults(4);
    let parsedWarnings: unknown;
    apiReq.subscribe((r) => {
      parsedWarnings = r.full[0]?.data_warnings;
    });
    const req = httpMock.expectOne('/api/results?min_stars=4');
    req.flush({
      source: 'csv',
      full: [{ ...SNAPSHOT_STOCKS[0], data_warnings: '[]' as unknown as string[] }],
      winners: [],
      total: 1,
      winners_count: 0,
    });
    expect(parsedWarnings).toEqual([]);
  });

  it('populates 5-10pp basis_notes without hard warning, cleans legacy audit strings, and stores universe_policy/track_record', () => {
    const gap8 = {
      ...SNAPSHOT_STOCKS[0],
      dividend_yield: 0.0455,
      per: 10.3125,
      payout_ratio: 0.5488,
    };
    const res = service.evaluateList([gap8], 4);
    expect(res.full[0].basis_notes?.length).toBe(1);
    expect(res.full[0].basis_notes?.[0]).toContain('Basis differs');
    expect(res.full[0].data_warnings ?? []).toEqual([]);

    let loaded: typeof SNAPSHOT_STOCKS = [];
    service.getResults(4).subscribe((r) => {
      loaded = r.full;
    });
    httpMock.expectOne('/api/results?min_stars=4').error(new ProgressEvent('error'));
    httpMock.expectOne('data/coldeye_snapshot.json').flush({
      generated_at: '2027-01-02T08:20:00+00:00',
      snapshot_version: '20270102-0820',
      universe_policy: 'Validated 52-stock Bursa Malaysia core',
      track_record: [
        {
          ticker: '1295.KL',
          name: 'Public Bank Berhad',
          stars: 5,
          baseline_date: '2027-01-01',
          baseline_price: 4.67,
          current_price: 4.67,
          dividend_yield: 0.045,
          per: 12.62,
        },
      ],
      stocks: [
        {
          ...SNAPSHOT_STOCKS[0],
          per_source: 'FY Basic EPS (PER 9.31x; Yahoo trailingPE 0.36x)',
          payout_source: 'Reconciled TTM DPS/EPS (49.3%; Yahoo 79.9% vs Cash 44.3%)',
        },
      ],
    });

    expect(service.universePolicy()).toBe('Validated 52-stock Bursa Malaysia core');
    expect(service.trackRecord().length).toBe(1);
    const cleaned = loaded[0];
    expect(cleaned.per_source).toBe('FY Basic EPS (sanity fallback)');
    expect(cleaned.payout_source).toBe('Reconciled TTM DPS/EPS');
    expect(cleaned.raw_audit_notes?.some((n) => n.includes('Yahoo trailingPE 0.36x'))).toBe(true);
    expect(cleaned.raw_audit_notes?.some((n) => n.includes('Yahoo 79.9%'))).toBe(true);
  });

  it('deduplicates concurrent ensureSnapshotLoaded calls and names 5106.KL as Axis REIT', () => {
    expect(SNAPSHOT_STOCKS.find((s) => s.ticker === '5106.KL')?.name).toBe(
      'Axis Real Estate Investment Trust',
    );

    let countA = 0;
    let countB = 0;
    service.ensureSnapshotLoaded().subscribe((rows) => {
      countA = rows.length;
    });
    service.ensureSnapshotLoaded().subscribe((rows) => {
      countB = rows.length;
    });

    const req = httpMock.expectOne('data/coldeye_snapshot.json');
    req.flush({
      snapshot_version: '20270102-0820',
      stocks: [SNAPSHOT_STOCKS[0]],
    });

    expect(countA).toBe(1);
    expect(countB).toBe(1);
  });

  it('keeps DEFAULT_CONFIG strictly aligned with canonical config/gates.json via APPROVED_GATES', () => {
    expect(DEFAULT_CONFIG.min_roe).toBeCloseTo(APPROVED_GATES.pillars.roeMin / 100, 6);
    expect(DEFAULT_CONFIG.min_revenue_cagr).toBeCloseTo(APPROVED_GATES.pillars.revCagrMin / 100, 6);
    expect(DEFAULT_CONFIG.min_eps_cagr).toBeCloseTo(APPROVED_GATES.pillars.epsCagrMin / 100, 6);
    expect(DEFAULT_CONFIG.min_profitable_years).toBe(APPROVED_GATES.pillars.profitableYearsMin);
    expect(DEFAULT_CONFIG.max_debt_to_equity).toBe(APPROVED_GATES.pillars.deMax);
    expect(DEFAULT_CONFIG.min_market_cap_myr).toBe(APPROVED_GATES.pillars.mcapMinRM);
    expect(DEFAULT_CONFIG.max_per).toBe(APPROVED_GATES.valuation.perMax);
    expect(DEFAULT_CONFIG.min_dividend_yield).toBeCloseTo(APPROVED_GATES.valuation.yieldMin / 100, 6);
    expect(DEFAULT_CONFIG.max_dividend_yield).toBeCloseTo(APPROVED_GATES.valuation.yieldMax / 100, 6);
    expect(DEFAULT_CONFIG.min_payout_ratio).toBeCloseTo(APPROVED_GATES.valuation.payoutMin / 100, 6);
    expect(DEFAULT_CONFIG.max_payout_ratio).toBeCloseTo(APPROVED_GATES.valuation.payoutMax / 100, 6);
    expect(DEFAULT_CONFIG.max_price_to_nta).toBe(APPROVED_GATES.valuation.pntaMax);
  });
});


