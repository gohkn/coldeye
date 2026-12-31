import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SNAPSHOT_STOCKS, ScreenerService } from './screener.service';

describe('ScreenerService', () => {
  let service: ScreenerService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ScreenerService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('falls back to snapshot stocks when /api/results fails', () => {
    let resultTotal = 0;
    let winnersCount = 0;

    service.getResults(4).subscribe((res) => {
      resultTotal = res.total;
      winnersCount = res.winners_count;
    });

    const req = httpMock.expectOne('/api/results?min_stars=4');
    req.error(new ProgressEvent('error'));

    expect(resultTotal).toBe(SNAPSHOT_STOCKS.length);
    expect(winnersCount).toBeGreaterThan(0);
    expect(service.dataSource()).toBe('snapshot');
  });

  it('returns live API results when backend responds', () => {
    let source = '';

    service.getResults(4).subscribe((res) => {
      source = res.source;
    });

    const req = httpMock.expectOne('/api/results?min_stars=4');
    req.flush({
      source: 'data/coldeye_full.csv',
      full: [SNAPSHOT_STOCKS[0]],
      winners: [SNAPSHOT_STOCKS[0]],
      total: 1,
      winners_count: 1,
    });

    expect(source).toBe('data/coldeye_full.csv');
    expect(service.apiConnected()).toBe(true);
    expect(service.dataSource()).toBe('csv');
  });
});
