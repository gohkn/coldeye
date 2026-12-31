import { TestBed } from '@angular/core/testing';
import { SNAPSHOT_STOCKS } from '../../core/services/screener.service';
import { ScreenerChartsComponent } from './screener-charts.component';

describe('ScreenerChartsComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScreenerChartsComponent],
    }).compileComponents();
  });

  it('computes scatter points, star distribution, and pillar pass rates', () => {
    const fixture = TestBed.createComponent(ScreenerChartsComponent);
    const comp = fixture.componentInstance;
    comp.stocks = SNAPSHOT_STOCKS;
    fixture.detectChanges();

    expect(comp.scatterPoints().length).toBe(SNAPSHOT_STOCKS.length);
    expect(comp.starDistribution().length).toBe(4);
    expect(comp.pillarPassRates().length).toBe(5);
    expect(comp.sectorBreakdown().length).toBeGreaterThan(0);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('circle.scatter-dot').length).toBe(SNAPSHOT_STOCKS.length);
  });

  it('can collapse and expand the charts section', () => {
    const fixture = TestBed.createComponent(ScreenerChartsComponent);
    const comp = fixture.componentInstance;
    comp.stocks = SNAPSHOT_STOCKS;
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('.charts-grid')).toBeTruthy();
    comp.collapsed.set(true);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.charts-grid')).toBeFalsy();
  });
});
