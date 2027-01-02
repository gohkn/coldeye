import { SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BuyCostCalculatorComponent } from './buy-cost-calculator.component';

describe('BuyCostCalculatorComponent', () => {
  beforeEach(async () => {
    try {
      localStorage.removeItem('coldeye_broker_account_type');
    } catch {
      // ignore
    }
    await TestBed.configureTestingModule({
      imports: [BuyCostCalculatorComponent],
    }).compileComponents();
  });

  it('pre-fills price, default lots (~RM1,000), and yield, and persists only accountType across stock switches', () => {
    const fixture = TestBed.createComponent(BuyCostCalculatorComponent);
    const comp = fixture.componentInstance;

    comp.price = 4.67;
    comp.dividendYield = 0.045;
    comp.ngOnChanges({
      price: new SimpleChange(null, 4.67, true),
      dividendYield: new SimpleChange(null, 0.045, true),
    });
    fixture.detectChanges();

    expect(comp.calcPrice()).toBe(4.67);
    expect(comp.calcLots()).toBe(2);
    expect(comp.calcYieldPct()).toBe(4.5);
    expect(comp.accountType()).toBe('cash_upfront');

    const text1 = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text1).toContain('RM 943.28');
    expect(text1).toContain('0.99%');
    expect(text1).toContain('mos buy');

    // Step down to 1 lot
    comp.stepLots(-1);
    fixture.detectChanges();
    expect(comp.calcLots()).toBe(1);
    const text1Lot = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text1Lot).toContain('RM 476.14');
    expect(text1Lot).toContain('5.2 mos buy');
    expect(text1Lot).toContain('Fee drag is high');

    // Change account type -> persisted
    comp.setAccountType('collateralised');

    // Switch stock to Maybank (RM10.46, 5.93%)
    comp.price = 10.46;
    comp.dividendYield = 0.0593;
    comp.ngOnChanges({
      price: new SimpleChange(4.67, 10.46, false),
      dividendYield: new SimpleChange(0.045, 0.0593, false),
    });
    fixture.detectChanges();

    expect(comp.calcPrice()).toBe(10.46);
    expect(comp.calcLots()).toBe(1);
    expect(comp.calcYieldPct()).toBe(5.93);
    expect(comp.accountType()).toBe('collateralised');
    expect(comp.breakdown().brokerage).toBe(10);

    const yieldInput = (fixture.nativeElement as HTMLElement).querySelector(
      '#calc-yield-input',
    ) as HTMLInputElement | null;
    expect(yieldInput).toBeTruthy();
    expect(yieldInput!.step).toBe('0.01');
    yieldInput!.value = '5.18';
    expect(yieldInput!.validity.valid).toBe(true);

    // Float noise & trailing zero formatting hygiene (6.6 -> 6.60, 4.59000015 -> 4.59)
    comp.price = 4.590000152587891;
    comp.dividendYield = 0.045;
    comp.ngOnChanges({
      price: new SimpleChange(10.46, 4.590000152587891, false),
      dividendYield: new SimpleChange(0.0593, 0.045, false),
    });
    fixture.detectChanges();
    expect(comp.priceInputStr()).toBe('4.59');
    expect(comp.yieldInputStr()).toBe('4.50');

    comp.price = 6.6;
    comp.ngOnChanges({
      price: new SimpleChange(4.59, 6.6, false),
    });
    fixture.detectChanges();
    expect(comp.priceInputStr()).toBe('6.60');
  });
});
