import { TestBed } from '@angular/core/testing';
import { SNAPSHOT_STOCKS } from '../../../core/services/screener.service';
import { CompareModalComponent } from './compare-modal.component';

describe('CompareModalComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CompareModalComponent],
    }).compileComponents();
  });

  it('renders side-by-side comparison columns and statuses', () => {
    const fixture = TestBed.createComponent(CompareModalComponent);
    const comp = fixture.componentInstance;
    comp.stocks = [SNAPSHOT_STOCKS[0], SNAPSHOT_STOCKS[1]];
    expect(comp.statusOf(SNAPSHOT_STOCKS[0])).toBe('PASS');
    expect(comp.statusOf({ ...SNAPSHOT_STOCKS[0], per: null })).toBe('INSUFFICIENT');
    expect(comp.formatMoney(1_500_000_000)).toBe('RM 1.50B');
  });
});
