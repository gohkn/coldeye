import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SNAPSHOT_STOCKS } from '../../../core/services/screener.service';
import { StockModalComponent } from './stock-modal.component';

describe('StockModalComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StockModalComponent],
      providers: [provideRouter([{ path: 'portfolio', component: StockModalComponent }])],
    }).compileComponents();
  });

  it('computes fairValue, radarPoints, and valuationLabel accurately', () => {
    const fixture = TestBed.createComponent(StockModalComponent);
    const comp = fixture.componentInstance;
    const stock = { ...SNAPSHOT_STOCKS[0], nta_per_share: 2.8, price_to_nta: 1.61 };

    const fv = comp.fairValue(stock);
    expect(fv).toBeTruthy();
    expect(fv!.per15).toBeGreaterThan(fv!.per10);
    expect(fv!.ntaCeiling).toBeCloseTo(7.0, 2);
    expect(fv!.grahamNumber).toBeGreaterThan(0);
    expect(typeof fv!.premium10).toBe('number');
    expect(fv!.stressedPer).toBeCloseTo(stock.per! / 0.8, 2);
    expect(fv!.buy5).toBeGreaterThan(0);
    expect(fv!.buy6).toBeGreaterThan(0);
    expect(comp.valuationLabel(stock)).toBe('PASS');
    expect(comp.radarPoints(stock).split(' ').length).toBe(5);
  });

  it('returns INSUFFICIENT DATA when valuation metrics are missing', () => {
    const fixture = TestBed.createComponent(StockModalComponent);
    const comp = fixture.componentInstance;
    const incomplete = { ...SNAPSHOT_STOCKS[0], per: null, valuation_pass: false };
    expect(comp.valuationLabel(incomplete)).toBe('INSUFFICIENT DATA');
    expect(comp.fairValue(incomplete)).toBeNull();
  });

  it('computes 52W high, low, drawdown, and SVG points from price_history', () => {
    const fixture = TestBed.createComponent(StockModalComponent);
    const comp = fixture.componentInstance;
    comp.stock = { ...SNAPSHOT_STOCKS[0], price: 4.5 };
    comp.historyPoints.set([
      { date: '2026-01-01', close: 4.0 },
      { date: '2026-06-01', close: 5.0 },
      { date: '2026-12-01', close: 4.5 },
    ]);
    const stats = comp.priceStats();
    expect(stats).toBeTruthy();
    expect(stats!.high).toBe(5.0);
    expect(stats!.low).toBe(4.0);
    expect(stats!.drawdownPct).toBeCloseTo(-10.0, 1);
    expect(stats!.rangePosPct).toBeCloseTo(50.0, 1);
    expect(stats!.return1yPct).toBeCloseTo(12.5, 1);
    expect(stats!.dots.length).toBe(3);
  });

  it('computes bank justified P/B, implied payout %, and sanitizes legacy audit source labels', () => {
    const fixture = TestBed.createComponent(StockModalComponent);
    const comp = fixture.componentInstance;
    const bank = {
      ...SNAPSHOT_STOCKS[0],
      roe: 0.1189,
      dividend_yield: 0.045,
      per: 12.62,
      per_source: 'FY Basic EPS (PER 9.31x; Yahoo trailingPE 0.36x)',
      payout_source: 'Reconciled TTM DPS/EPS (49.3%; Yahoo 79.9% vs Cash 44.3%)',
    };

    expect(comp.justifiedPB(bank)).toBeCloseTo((0.1189 - 0.03) / 0.055, 3);
    expect(comp.impliedPayoutPct(bank)).toBeCloseTo(56.79, 2);
    expect(comp.cleanPerSource(bank)).toBe('FY Basic EPS (sanity fallback)');
    expect(comp.cleanPayoutSource(bank)).toBe('Reconciled TTM DPS/EPS');
  });

  it('adds stock to Portfolio Buy Plan and creates PendingBuyDraft on recordBuy', () => {
    const fixture = TestBed.createComponent(StockModalComponent);
    const comp = fixture.componentInstance;
    const targetStock = { ...SNAPSHOT_STOCKS[5], ticker: '2089.KL', name: 'United Plantations Berhad' };

    expect(comp.inBuyPlan('2089.KL')).toBe(false);
    comp.toggleBuyPlan(targetStock);
    expect(comp.inBuyPlan('2089.KL')).toBe(true);

    comp.stock = targetStock;
    comp.onRecordToPortfolio({
      code: '2089',
      name: 'United Plantations Berhad',
      price: 31.2,
      lots: 1,
      accountType: 'cash_upfront',
      brokerage: 8,
      clearingFee: 0.94,
      stampDuty: 4,
    });
    expect(comp.portfolio?.consumePendingDraft()?.code).toBe('2089');

    comp.toggleBuyPlan(targetStock);
    expect(comp.inBuyPlan('2089.KL')).toBe(false);
  });

  it('computes symmetric marginal flags for borderline ROE, PER, and D/E ratios inside modal scorecards', () => {
    const fixture = TestBed.createComponent(StockModalComponent);
    const comp = fixture.componentInstance;
    const rhbBorderline = {
      ...SNAPSHOT_STOCKS[0],
      ticker: '1066.KL',
      roe: 0.1008,
      per: 14.9,
      debt_to_equity: 0.95,
    };
    expect(comp.cleanCode('1066.KL')).toBe('1066');
    expect(comp.marginalRoe(rhbBorderline)).toContain('Marginal pass');
    expect(comp.marginalPer(rhbBorderline)).toContain('Marginal pass');
    expect(comp.marginalDe(rhbBorderline)).toContain('Marginal pass');
  });
});

