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

  it('emits filterStar and filterSector when bars are clicked', () => {
    const fixture = TestBed.createComponent(ScreenerChartsComponent);
    const comp = fixture.componentInstance;
    comp.stocks = SNAPSHOT_STOCKS;
    fixture.detectChanges();

    let emittedStar: number | undefined;
    let emittedSector: string | undefined;
    comp.filterStar.subscribe((v) => (emittedStar = v));
    comp.filterSector.subscribe((v) => (emittedSector = v));

    const el = fixture.nativeElement as HTMLElement;
    const buttons = el.querySelectorAll('button.bar-btn');
    expect(buttons.length).toBeGreaterThan(4);
    (buttons[0] as HTMLButtonElement).click();
    (buttons[4] as HTMLButtonElement).click();

    expect(emittedStar).toBe(5);
    expect(emittedSector).toBeTruthy();
  });

  it('marks out-of-range scatter points as clipped with a visual ring', () => {
    const fixture = TestBed.createComponent(ScreenerChartsComponent);
    const comp = fixture.componentInstance;
    comp.stocks = [{ ...SNAPSHOT_STOCKS[0], per: 48.0, dividend_yield: 0.03 }];
    fixture.detectChanges();

    expect(comp.scatterPoints()[0].clipped).toBe(true);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('circle.clipped-ring').length).toBe(1);
  });
});

