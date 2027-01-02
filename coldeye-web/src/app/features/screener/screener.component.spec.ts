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
});
