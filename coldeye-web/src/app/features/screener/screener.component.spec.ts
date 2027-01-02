import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SNAPSHOT_STOCKS } from '../../core/services/screener.service';
import { ScreenerComponent } from './screener.component';

describe('ScreenerComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScreenerComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('renders filtered stocks and toggles threshold tuning panel', () => {
    const fixture = TestBed.createComponent(ScreenerComponent);
    fixture.detectChanges();

    const apiReq = httpMock.expectOne('/api/results?min_stars=4');
    apiReq.flush({
      source: 'csv',
      full: SNAPSHOT_STOCKS,
      winners: SNAPSHOT_STOCKS.filter((s) => s.stars >= 4 && s.valuation_pass),
      total: SNAPSHOT_STOCKS.length,
      winners_count: 8,
    });

    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.filteredStocks().length).toBe(8);

    component.toggleSort('per', 'PER');
    expect(component.sortKey()).toBe('per');
    expect(component.ariaSortFor('per')).toBe('descending');

    component.showThresholds.set(true);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Cold Eye Defaults');

    component.watchlist.toggle('1295.KL');
    expect(component.watchlist.has('1295.KL')).toBe(true);

    component.toggleCompare('1295.KL');
    component.toggleCompare('1155.KL');
    expect(component.compareStocks().length).toBe(2);

    component.showFullMetrics.set(true);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Rev CAGR');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Excludes bank deposits');

    const expensive = {
      ...SNAPSHOT_STOCKS[0],
      per: 22.0,
      dividend_yield: 0.0395,
      payout_ratio: 0.85,
      price_to_nta: 3.1,
    };
    expect(component.valuationFailReasons(expensive)).toEqual([
      'PER 22.00x',
      'Yield 3.95%',
      'Payout 85.00%',
      'P/NTA 3.10x',
    ]);

    component.screener.apiConnected.set(false);
    component.quickTicker.set('1155');
    component.lookupTicker();
    expect(component.selectedStock()?.ticker).toBe('1155.KL');
    component.selectedStock.set(null);

    component.minMarketCapB.set(100);
    component.applyThresholds();
    expect(component.stocks().find((s) => s.ticker === '1295.KL')?.star5_scale).toBe(false);

    component.applyPreset('nearMiss4');
    expect(component.minStarsFilter()).toBe(4);
    expect(component.valuationFilter()).toBe('fail');

    component.applyPreset('watchlist');
    expect(component.filteredStocks().map((s) => s.ticker)).toEqual(['1295.KL']);
  });

  it('computes symmetric marginal flags, pillar pass summary, trading-day staleness, and track-record return', () => {
    const fixture = TestBed.createComponent(ScreenerComponent);
    fixture.detectChanges();

    const apiReq = httpMock.expectOne('/api/results?min_stars=4');
    apiReq.flush({
      source: 'csv',
      full: SNAPSHOT_STOCKS,
      winners: SNAPSHOT_STOCKS.filter((s) => s.stars >= 4 && s.valuation_pass),
      total: SNAPSHOT_STOCKS.length,
      winners_count: 8,
    });
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    const base = SNAPSHOT_STOCKS[0];

    expect(comp.marginalNoteForRoe({ ...base, roe: 0.1 })).toContain('Marginal pass (+0.00pp');
    expect(comp.marginalNoteForRoe({ ...base, roe: 0.0989 })).toContain('Marginal near-fail (-0.11pp');
    expect(comp.marginalNoteForRoe({ ...base, roe: 0.1189 })).toBeNull();

    expect(comp.marginalNoteForYield({ ...base, dividend_yield: 0.0395 })).toContain('Marginal near-fail (-0.05pp');
    expect(comp.marginalNoteForYield({ ...base, dividend_yield: 0.044 })).toContain('Marginal pass (+0.40pp');

    expect(comp.marginalNoteForPayout({ ...base, payout_ratio: 0.3857 })).toContain('Marginal near-fail (-1.43pp');
    expect(comp.marginalNoteForPayout({ ...base, payout_ratio: 0.785 })).toContain('Marginal pass (1.50pp below 80% cap)');

    expect(comp.marginalNoteForPer({ ...base, per: 15.5 })).toContain('Marginal near-fail (+0.50x above 15x cap)');
    expect(comp.marginalNoteForPNta({ ...base, price_to_nta: 2.6 })).toContain('Marginal near-fail (+0.10x above 2.5x cap)');
    expect(comp.marginalNoteForDe({ ...base, debt_to_equity: 1.05 })).toContain('Marginal near-fail (+0.05 above 1 cap)');

    const pillars = comp.pillarPassSummary();
    expect(pillars.length).toBe(5);
    expect(pillars[0].total).toBe(SNAPSHOT_STOCKS.length);

    expect(comp.tradingDaysAge('2027-01-01T08:00:00Z', new Date('2027-01-04T08:00:00Z'))).toBe(1);
    expect(comp.tradingDaysAge('2027-01-01T08:00:00Z', new Date('2027-01-06T08:00:00Z'))).toBe(3);
    expect(comp.tradingDaysAge('2027-01-01T08:00:00Z', new Date('2027-01-07T08:00:00Z'))).toBe(4);

    comp.screener.dataSource.set('snapshot');
    comp.screener.snapshotUpdated.set('2020-01-01T00:00:00Z');
    expect(comp.isSnapshotStale()).toBe(true);

    expect(comp.trackRecordReturnPct(4.67, 5.137)).toBeCloseTo(10.0, 2);
    expect(comp.trackRecordReturnPct(null, 5.0)).toBeNull();

    const changelogLink = (fixture.nativeElement as HTMLElement).querySelector(
      'a[href*="/changelog"]',
    );
    expect(changelogLink).toBeTruthy();

    comp.autoRelaxedNotice.set(true);
    comp.applyThresholds();
    expect(comp.autoRelaxedNotice()).toBe(false);

    // Loading state shows skeleton rows rather than false "No stocks match" empty copy
    comp.stocks.set([]);
    comp.loading.set(true);
    fixture.detectChanges();
    const loadingEl = fixture.nativeElement as HTMLElement;
    expect(loadingEl.querySelectorAll('.skeleton-line').length).toBeGreaterThan(0);
    expect(loadingEl.textContent).not.toContain('No stocks match the current filters.');
  });
});
