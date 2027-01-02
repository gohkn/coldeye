import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SNAPSHOT_STOCKS } from '../../core/services/screener.service';
import { ChangelogComponent } from './changelog.component';

describe('ChangelogComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ChangelogComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads snapshot metadata and renders universe policy, changelog entries, and winner track record', () => {
    const fixture = TestBed.createComponent(ChangelogComponent);
    fixture.detectChanges();

    const req = httpMock.expectOne('data/coldeye_snapshot.json');
    req.flush({
      generated_at: '2027-01-09T01:00:00+00:00',
      snapshot_version: '20270109-0100',
      source_name: 'Yahoo Finance (yfinance)',
      universe_policy: 'Validated 52-stock Bursa Malaysia core policy.',
      changelog: [
        {
          version: '20270109-0100',
          date: '2027-01-09 01:00 UTC',
          summary: 'Weekly scheduled refresh preserving baselines.',
        },
      ],
      klci_benchmark: {
        symbol: '^KLSE',
        name: 'FBM KLCI',
        baseline_date: '2027-01-01',
        baseline_close: 1601.16,
        current_date: '2027-01-08',
        current_close: 1625.0,
        return_pct: 1.49,
      },
      track_record: [
        {
          ticker: '1295.KL',
          name: 'Public Bank Berhad',
          stars: 5,
          baseline_date: '2027-01-01',
          baseline_price: 4.67,
          current_price: 4.97,
          dividend_yield: 0.045,
          per: 12.6,
        },
      ],
      stocks: [SNAPSHOT_STOCKS[0]],
    });

    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';

    expect(text).toContain('Changelog & Track Record');
    expect(text).toContain('v0.3.0');
    expect(text).toContain('v20270109-0100');
    expect(text).toContain('Validated 52-stock Bursa Malaysia core policy.');
    expect(text).toContain('Weekly scheduled refresh preserving baselines.');
    expect(text).toContain('FBM KLCI (^KLSE)');
    expect(text).toContain('1601.16');
    expect(text).toContain('1625.00');
    expect(text).toContain('+1.49%');
    expect(text).toContain('1295.KL');
    expect(text).toContain('RM 4.67');
    expect(text).toContain('RM 4.97');
    expect(text).toContain('+6.4%');
    expect(el.querySelector('a[href*="/screener"]')).toBeTruthy();
  });
});
