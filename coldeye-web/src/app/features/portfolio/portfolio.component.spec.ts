import { TestBed } from '@angular/core/testing';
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

    compStepAndRecord(fixture);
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
