import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PortfolioComponent } from './portfolio.component';

describe('PortfolioComponent', () => {
  beforeEach(async () => {
    try {
      localStorage.removeItem('coldeye_portfolio_v1');
      localStorage.removeItem('coldeye_broker_account_type');
    } catch {
      // ignore
    }
    await TestBed.configureTestingModule({
      imports: [PortfolioComponent],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('renders empty state with pending targets and records buy from calculator', () => {
    const fixture = TestBed.createComponent(PortfolioComponent);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('还没有持仓 — 第一手 Public Bank 等 setup cost 回本后买入。');
    expect(text).toContain('Public Bank');
    expect(text).toContain('RHB Bank');
    expect(text).toContain('Maybank');
    expect(text).toContain('Not set');
    expect(text).toContain('RM 0.00');
    expect(text).not.toContain('4,000');
    expect(text).not.toContain('1,271');
    expect(text).not.toContain('只用 Grab 净收入买入');
    expect(text).not.toContain('Setup Cost 回本后才出手');
    expect(text).not.toContain('三手银行后转非银行股');
    expect(text).toContain('RM 2,729.00');
    expect(text).toContain('34.2%');
    expect(text).toContain('27.4%');
    expect(text).toContain('38.3%');
    expect(text).toContain('100.0%');
    expect(text).toContain('99.9%');
    expect(text).toContain('Estimated Dividend Calendar');
    expect(text).toContain('Mar & Sep');

    const comp = fixture.componentInstance;
    comp.onCapitalChange('2500');
    comp.onCashBalanceChange('1000');
    fixture.detectChanges();
    const updatedText = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(updatedText).toContain('RM 2,500.00');
    expect(updatedText).toContain('RM 1,000.00');
    expect(updatedText).toContain('Cash ready!');

    compStepAndRecord(fixture);
  });

  it('hydrates from Screener pendingDraft, updates txName when code changes, and adds custom target', () => {
    const fixture = TestBed.createComponent(PortfolioComponent);
    const comp = fixture.componentInstance;
    comp.portfolio.setPendingDraft({
      code: '1023',
      name: 'CIMB Group',
      price: 7.8,
      lots: 2,
      yieldPct: 5.16,
      accountType: 'cash_upfront',
      brokerage: 8,
      clearingFee: 0.47,
      stampDuty: 2,
    });
    fixture.detectChanges();

    expect(comp.txCode()).toBe('1023');
    expect(comp.txName()).toBe('CIMB Group');
    expect(comp.txLots()).toBe(2);

    // Reset and verify changing txCode updates auto-filled txName cleanly
    comp.resetTxForm();
    comp.onTxCodeInput('1295');
    expect(comp.txName()).toBe('Public Bank');
    comp.onTxCodeInput('1066');
    expect(comp.txName()).toBe('RHB Bank');

    // Add custom buy target
    comp.newTargetCode.set('5209');
    comp.newTargetName.set('Gas Malaysia');
    comp.newTargetPrice.set(4.02);
    comp.newTargetLots.set(2);
    comp.saveNewTarget();
    expect(comp.portfolio.hasTarget('5209')).toBe(true);
  });
});

function compStepAndRecord(fixture: { componentInstance: PortfolioComponent; detectChanges: () => void; nativeElement: unknown }) {
  const comp = fixture.componentInstance;
  comp.onRecordBuyFromCalculator({
    code: '1295',
    name: 'Public Bank',
    price: 4.67,
    lots: 2,
    accountType: 'cash_upfront',
    brokerage: 8.0,
    clearingFee: 0.28,
    stampDuty: 1.0,
  });
  expect(comp.txPreviewTotal()).toBeCloseTo(943.28, 2);

  comp.saveTransaction();
  fixture.detectChanges();

  const textAfter = (fixture.nativeElement as HTMLElement).textContent ?? '';
  expect(textAfter).toContain('RM 943.28');
  expect(textAfter).toContain('RM 4.716');
  expect(comp.portfolio.nextTarget()?.target.code).toBe('1066');
}

