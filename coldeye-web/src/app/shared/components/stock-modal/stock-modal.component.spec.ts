import { TestBed } from '@angular/core/testing';
import { SNAPSHOT_STOCKS } from '../../../core/services/screener.service';
import { StockModalComponent } from './stock-modal.component';

describe('StockModalComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StockModalComponent],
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
    expect(stats!.dots.length).toBe(3);
  });
});
