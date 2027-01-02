import { TestBed } from '@angular/core/testing';
import { PortfolioService } from './portfolio.service';

describe('PortfolioService (Spec §5 Acceptance Tests)', () => {
  let service: PortfolioService;

  beforeEach(() => {
    try {
      localStorage.removeItem('coldeye_portfolio_v1');
    } catch {
      // ignore
    }
    TestBed.configureTestingModule({});
    service = TestBed.inject(PortfolioService);
    service.clearAll();
  });

  it('1. Empty state starts with pending buy targets, zero totals, and no fake holdings', () => {
    expect(service.holdings()).toEqual([]);
    expect(service.totalInvested()).toBe(0);
    expect(service.totalDividendsReceived()).toBe(0);
    expect(service.totalSharesHeld()).toBe(0);
    expect(service.state().targets.map((t) => [t.code, t.status])).toEqual([
      ['1295', 'pending'],
      ['1066', 'pending'],
      ['1155', 'pending'],
    ]);
    expect(service.nextTarget()?.target.code).toBe('1295');
  });

  it('2-6. Records Public Bank & RHB buys, dividend, price update, and partial sell with constant Avg Cost', () => {
    // 2. Public Bank: 2 lots @ RM4.67 Cash Upfront -> fees RM9.28, total RM943.28
    const fees1 = service.computeTransactionFees(4.67, 2, 'cash_upfront');
    expect(fees1.brokerage).toBe(8);
    expect(fees1.clearingFee).toBe(0.28);
    expect(fees1.stampDuty).toBe(1);

    const pbBuy = service.addTransaction({
      date: '2027-02-01',
      type: 'buy',
      code: '1295',
      name: 'Public Bank',
      lots: 2,
      price: 4.67,
      ...fees1,
      notes: 'Grab setup settled',
    });
    expect(pbBuy.total).toBeCloseTo(943.28, 2);
    expect(service.holdings()[0].shares).toBe(200);
    expect(service.holdings()[0].avgCostPerShare).toBeCloseTo(4.7164, 3);
    expect(service.state().targets[0].status).toBe('bought');
    expect(service.nextTarget()?.target.code).toBe('1066');

    // 3. RHB Bank: 1 lot @ RM7.49 -> total RM758.22; summary invested = RM1,701.50
    const fees2 = service.computeTransactionFees(7.49, 1, 'cash_upfront');
    const rhbBuy = service.addTransaction({
      date: '2027-02-15',
      type: 'buy',
      code: '1066',
      name: 'RHB Bank',
      lots: 1,
      price: 7.49,
      ...fees2,
      notes: 'Grab earnings',
    });
    expect(rhbBuy.total).toBeCloseTo(758.22, 2);
    expect(service.totalInvested()).toBeCloseTo(1701.5, 2);

    // 4. Dividend RM42 for Public Bank -> YoC ~ 4.45%
    service.addDividend({
      date: '2027-05-15',
      code: '1295',
      name: 'Public Bank',
      amount: 42,
      notes: 'Final dividend',
    });
    expect(service.totalDividendsReceived()).toBe(42);
    expect(service.holdings().find((h) => h.code === '1295')?.yieldOnCostPct).toBeCloseTo(4.45, 2);

    // 5. Latest price RM5.00 -> Market value RM1,000, Unrealised P/L +RM56.72
    service.setLatestPrice('1295', 5.0);
    const pbHolding = service.holdings().find((h) => h.code === '1295')!;
    expect(pbHolding.marketValue).toBeCloseTo(1000.0, 2);
    expect(pbHolding.unrealisedPl).toBeCloseTo(56.72, 2);

    // 6. Sell 1 lot Public Bank @ RM5.00 -> proceeds RM490.85, remaining 100 shs keep RM4.716 avg cost
    const sellFees = service.computeTransactionFees(5.0, 1, 'cash_upfront');
    const pbSell = service.addTransaction({
      date: '2027-06-01',
      type: 'sell',
      code: '1295',
      name: 'Public Bank',
      lots: 1,
      price: 5.0,
      ...sellFees,
      notes: 'Partial trim',
    });
    expect(pbSell.total).toBeCloseTo(490.85, 2);
    const pbAfter = service.holdings().find((h) => h.code === '1295')!;
    expect(pbAfter.shares).toBe(100);
    expect(pbAfter.avgCostPerShare).toBeCloseTo(4.7164, 3);
    expect(service.totalInvested()).toBeCloseTo(1701.5 - 490.85, 2);
  });

  it('7. Export JSON, clear storage, import -> restores all records identically', () => {
    const fees = service.computeTransactionFees(4.67, 2, 'cash_upfront');
    service.addTransaction({
      date: '2027-02-01',
      type: 'buy',
      code: '1295',
      name: 'Public Bank',
      lots: 2,
      price: 4.67,
      ...fees,
      notes: 'Backup test',
    });
    service.addDividend({
      date: '2027-05-15',
      code: '1295',
      name: 'Public Bank',
      amount: 21,
      notes: 'Interim',
    });

    const json = service.exportBackupJson();
    service.clearAll();
    expect(service.holdings().length).toBe(0);

    service.importBackupJson(json);
    expect(service.holdings().length).toBe(1);
    expect(service.holdings()[0].shares).toBe(200);
    expect(service.totalDividendsReceived()).toBe(21);
    expect(service.state().targets[0].status).toBe('bought');
  });
});
