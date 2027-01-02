import { calculateBuyCost, defaultLotsForPrice } from './buy-cost.util';

describe('buy-cost.util (M+ Global Bursa Ordinary Shares)', () => {
  it('picks default lots closest to RM1,000 contract value', () => {
    expect(defaultLotsForPrice(4.67)).toBe(2); // 200 * 4.67 = RM934 vs 1 lot RM467
    expect(defaultLotsForPrice(10.46)).toBe(1); // 100 * 10.46 = RM1,046
    expect(defaultLotsForPrice(21.46)).toBe(1);
    expect(defaultLotsForPrice(null)).toBe(1);
  });

  it('1. Public Bank RM4.67, 1 lot, Cash Upfront -> fees RM9.14, 1.96%, total RM476.14, high drag', () => {
    const res = calculateBuyCost({
      price: 4.67,
      lots: 1,
      accountType: 'cash_upfront',
      dividendYieldPct: 4.5,
    });
    expect(res.valid).toBe(true);
    expect(res.shares).toBe(100);
    expect(res.contractValue).toBeCloseTo(467, 2);
    expect(res.brokerage).toBeCloseTo(8.0, 2);
    expect(res.clearingFee).toBeCloseTo(0.14, 2);
    expect(res.stampDuty).toBe(1);
    expect(res.totalFees).toBeCloseTo(9.14, 2);
    expect(res.feePct).toBeCloseTo(1.96, 2);
    expect(res.totalCost).toBeCloseTo(476.14, 2);
    expect(res.breakEvenPrice).toBeCloseTo(4.76, 2);
    expect(res.breakEvenInclSell).toBeCloseTo(4.85, 2);
    expect(res.verdictLevel).toBe('high');
    expect(res.annualDividend).toBeCloseTo(21.02, 2);
    expect(res.feesVsDividendPct).toBeCloseTo(43.49, 1);
    expect(res.netYear1Dividend).toBeCloseTo(11.87, 2);
    expect(res.netYear1YieldPct).toBeCloseTo(2.49, 1);
    expect(res.feePaybackMonths).toBeCloseTo(5.22, 1);
    expect(res.costPaybackYears).toBeCloseTo(22.66, 1);
  });

  it('2. Public Bank RM4.67, 2 lots, Cash Upfront -> fees RM9.28, 0.99%, total RM943.28, low drag', () => {
    const res = calculateBuyCost({
      price: 4.67,
      lots: 2,
      accountType: 'cash_upfront',
      dividendYieldPct: 4.5,
    });
    expect(res.totalFees).toBeCloseTo(9.28, 2);
    expect(res.feePct).toBeCloseTo(0.99, 2);
    expect(res.totalCost).toBeCloseTo(943.28, 2);
    expect(res.verdictLevel).toBe('low');
  });

  it('3. Maybank RM10.46, 1 lot -> stamp duty RM2 (part thereof), total RM1,056.31', () => {
    const res = calculateBuyCost({
      price: 10.46,
      lots: 1,
      accountType: 'cash_upfront',
      dividendYieldPct: 5.93,
    });
    expect(res.stampDuty).toBe(2);
    expect(res.clearingFee).toBeCloseTo(0.31, 2);
    expect(res.totalFees).toBeCloseTo(10.31, 2);
    expect(res.totalCost).toBeCloseTo(1056.31, 2);
    expect(res.verdictLevel).toBe('low');
  });

  it('4. Maybank RM10.46, 1 lot, Collateralised -> RM10 brokerage minimum applies', () => {
    const res = calculateBuyCost({
      price: 10.46,
      lots: 1,
      accountType: 'collateralised',
    });
    expect(res.brokerage).toBe(10);
    expect(res.minimumFeeApplied).toBe(true);
    expect(res.totalFees).toBeCloseTo(12.31, 2);
    expect(res.verdictLevel).toBe('acceptable');
  });

  it('5. Maybank RM10.46, 1 lot, Offline -> RM40 brokerage minimum and warning verdict', () => {
    const res = calculateBuyCost({
      price: 10.46,
      lots: 1,
      accountType: 'offline',
    });
    expect(res.brokerage).toBe(40);
    expect(res.minimumFeeApplied).toBe(true);
    expect(res.totalFees).toBeCloseTo(42.31, 2);
    expect(res.verdictLevel).toBe('high');
    expect(res.verdictText.toLowerCase()).toContain('offline');
  });

  it('6. Contract value RM60,000 Cash Upfront -> drops to 0.05% (RM30 brokerage)', () => {
    const res = calculateBuyCost({
      price: 6.0,
      lots: 100, // 10,000 shares * RM6 = RM60,000
      accountType: 'cash_upfront',
    });
    expect(res.contractValue).toBe(60_000);
    expect(res.brokerageRate).toBe(0.0005);
    expect(res.brokerage).toBeCloseTo(30.0, 2);
    expect(res.clearingFee).toBeCloseTo(18.0, 2);
    expect(res.stampDuty).toBe(60);
    expect(res.totalFees).toBeCloseTo(108.0, 2);
  });

  it('7. Caps clearing fee and stamp duty at RM1,000 on very large trades & prevents NaN on empty/zero', () => {
    const huge = calculateBuyCost({
      price: 10.0,
      lots: 10_000, // RM10,000,000
      accountType: 'cash_upfront',
    });
    expect(huge.clearingFee).toBe(1000);
    expect(huge.stampDuty).toBe(1000);

    for (const bad of [
      { price: 0, lots: 1, accountType: 'cash_upfront' as const },
      { price: null, lots: 2, accountType: 'cash_upfront' as const },
      { price: 4.67, lots: 0, accountType: 'cash_upfront' as const },
      { price: NaN, lots: NaN, accountType: 'cash_upfront' as const, dividendYieldPct: NaN },
    ]) {
      const res = calculateBuyCost(bad);
      expect(res.valid).toBe(false);
      expect(Number.isNaN(res.totalCost)).toBe(false);
      expect(Number.isNaN(res.feePct)).toBe(false);
      expect(Number.isNaN(res.breakEvenPrice)).toBe(false);
      expect(res.annualDividend).toBeNull();
    }
  });
});
