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

  it('8. Resets cost pool after full exit so re-entry starts fresh while preserving Realised P/L', () => {
    const f1 = service.computeTransactionFees(4.0, 1, 'cash_upfront');
    service.addTransaction({
      date: '2027-02-01',
      type: 'buy',
      code: '1295',
      name: 'Public Bank',
      lots: 1,
      price: 4.0,
      ...f1,
      notes: 'First entry',
    });
    const fSell = service.computeTransactionFees(5.0, 1, 'cash_upfront');
    service.addTransaction({
      date: '2027-03-01',
      type: 'sell',
      code: '1295',
      name: 'Public Bank',
      lots: 1,
      price: 5.0,
      ...fSell,
      notes: 'Full exit',
    });
    expect(service.holdings().length).toBe(0);
    expect(service.totalRealisedPl()).toBeCloseTo(490.85 - 409.12, 2);

    const f2 = service.computeTransactionFees(6.0, 1, 'cash_upfront');
    service.addTransaction({
      date: '2027-04-01',
      type: 'buy',
      code: '1295',
      name: 'Public Bank',
      lots: 1,
      price: 6.0,
      ...f2,
      notes: 'Re-entry',
    });
    const holding = service.holdings()[0];
    expect(holding.shares).toBe(100);
    expect(holding.avgCostPerShare).toBeCloseTo(6.0918, 3);
    expect(service.totalRealisedPl()).toBeCloseTo(81.73, 2);
  });

  it('9. Supports adding/removing Buy Targets, consuming PendingBuyDraft, and sanitizing legacy backup JSON', () => {
    const added = service.addBuyTarget({
      code: '5209.KL',
      name: 'Gas Malaysia',
      refPrice: 4.02,
      plannedLots: 2,
      refYieldPct: 5.7,
      sector: 'Utilities',
    });
    expect(added.code).toBe('5209');
    expect(service.hasTarget('5209')).toBe(true);
    service.removeBuyTarget('5209');
    expect(service.hasTarget('5209')).toBe(false);

    service.setPendingDraft({
      code: '1023',
      name: 'CIMB Group',
      price: 7.8,
      lots: 1,
      yieldPct: 5.16,
      accountType: 'cash_upfront',
      brokerage: 8,
      clearingFee: 0.23,
      stampDuty: 1,
    });
    expect(service.consumePendingDraft()?.code).toBe('1023');
    expect(service.consumePendingDraft()).toBeNull();

    const legacyJson = JSON.stringify({
      transactions: [{ date: '2027-02-01', type: 'buy', code: '1295.KL', lots: 1, price: 4.67 }],
      dividends: [],
      latestPrices: { '1295.KL': 4.8 },
    });
    service.importBackupJson(legacyJson);
    expect(service.holdings()[0].code).toBe('1295');
    expect(service.holdings()[0].latestPrice).toBe(4.8);
    expect(service.holdings()[0].costBasisHeld).toBe(467);
    expect(service.state().settings.capital).toBeNull();
    expect(service.state().settings.cashBalance).toBeNull();
  });

  it('10. Defaults capital & cashBalance to null (RM0 / not set), persists user amounts, and computes RM2,729 plan shares (34.2%, 27.4%, 38.3%)', () => {
    expect(service.state().settings.capital).toBeNull();
    expect(service.state().settings.cashBalance).toBeNull();
    expect(service.planContractTotal()).toBe(2729);

    const targets = service.state().targets;
    const shares = targets.map((t) => service.planSharePct(t)!);
    expect(shares[0]).toBeCloseTo(34.225, 2); // Public Bank 934 / 2729 -> 34.2%
    expect(shares[1]).toBeCloseTo(27.446, 2); // RHB Bank 749 / 2729 -> 27.4%
    expect(shares[2]).toBeCloseTo(38.329, 2); // Maybank 1046 / 2729 -> 38.3%
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);

    service.setCapital(2500);
    service.setCashBalance(800);
    expect(service.state().settings.capital).toBe(2500);
    expect(service.state().settings.cashBalance).toBe(800);

    const savedJson = service.exportBackupJson();
    service.clearAll();
    expect(service.state().settings.capital).toBeNull();
    expect(service.state().settings.cashBalance).toBeNull();

    service.importBackupJson(savedJson);
    expect(service.state().settings.capital).toBe(2500);
    expect(service.state().settings.cashBalance).toBe(800);

    service.setTargetStatus('1066', 'skipped');
    expect(service.planContractTotal()).toBe(1980);
    expect(service.planSharePct(service.state().targets[1])).toBeNull();
    expect(
      (service.planSharePct(service.state().targets[0]) ?? 0) +
        (service.planSharePct(service.state().targets[2]) ?? 0),
    ).toBeCloseTo(100, 6);
  });

  it('11. Migrates legacy schema v1 (RM4,000/1,271 seed with no transactions) to null while preserving real user records', () => {
    localStorage.setItem(
      'coldeye_portfolio_v1',
      JSON.stringify({
        transactions: [],
        dividends: [],
        latestPrices: {},
        settings: { accountType: 'cash', capital: 4000, cashBalance: 1271 },
      }),
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const migrated = TestBed.inject(PortfolioService);
    expect(migrated.state().schemaVersion).toBe(2);
    expect(migrated.state().settings.capital).toBeNull();
    expect(migrated.state().settings.cashBalance).toBeNull();

    // Real user who happened to set RM 4,000 capital AND has an actual transaction keeps their capital
    localStorage.setItem(
      'coldeye_portfolio_v1',
      JSON.stringify({
        transactions: [
          {
            id: 'tx-user-1',
            date: '2027-02-01',
            type: 'buy',
            code: '1295',
            name: 'Public Bank',
            lots: 1,
            shares: 100,
            price: 4.67,
            brokerage: 8,
            clearingFee: 0.14,
            stampDuty: 1,
            total: 476.14,
            notes: 'User buy',
          },
        ],
        dividends: [],
        latestPrices: {},
        settings: { accountType: 'cash', capital: 4000, cashBalance: 1271 },
      }),
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const preserved = TestBed.inject(PortfolioService);
    expect(preserved.state().settings.capital).toBe(4000);
    expect(preserved.state().settings.cashBalance).toBe(1271);
  });
});

