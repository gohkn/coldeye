import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NewsService } from './news.service';
import { PortfolioService } from './portfolio.service';
import { WatchlistService } from './watchlist.service';

describe('NewsService', () => {
  let newsService: NewsService;
  let portfolio: PortfolioService;
  let watchlist: WatchlistService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    portfolio = TestBed.inject(PortfolioService);
    watchlist = TestBed.inject(WatchlistService);
    newsService = TestBed.inject(NewsService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('consolidates Plan Buy targets, Holdings, and Watchlist with zero duplicate tickers', () => {
    const initial = newsService.trackedStocks();
    // Initial empty portfolio: 3 Plan Buy targets (1295, 1066, 1155) + 3 Watch-only (6432, 1961, 0107)
    expect(initial.map((s) => s.ticker)).toEqual([
      '1295.KL',
      '1066.KL',
      '1155.KL',
      '0107.KL',
      '1961.KL',
      '6432.KL',
    ]);
    expect(initial.find((s) => s.ticker === '1295.KL')?.buckets).toEqual(['plan_buy']);

    // Record a buy on Public Bank -> 1295.KL now carries BOTH 'holding' and 'plan_buy' buckets
    portfolio.addTransaction({
      date: '2027-02-01',
      type: 'buy',
      code: '1295',
      name: 'Public Bank',
      lots: 2,
      price: 4.67,
      brokerage: 8.0,
      clearingFee: 0.28,
      stampDuty: 1.0,
      notes: 'First 2 lots',
    });
    watchlist.toggle('5819.KL');

    const updated = newsService.trackedStocks();
    const pbb = updated.find((s) => s.ticker === '1295.KL');
    expect(pbb?.buckets).toEqual(['holding', 'plan_buy']);
    expect(pbb?.holdingShares).toBe(200);
    expect(updated.some((s) => s.ticker === '5819.KL' && s.buckets.includes('watchlist'))).toBe(true);
  });

  it('uses /api/news when available and falls back to static coldeye_news.json offline', () => {
    let loadedArticles = 0;
    newsService.loadConsolidatedNews().subscribe((res) => {
      loadedArticles = res?.article_count ?? 0;
    });

    const apiReq = httpMock.expectOne((r) => r.url === '/api/news');
    expect(apiReq.request.params.get('tickers')).toContain('1295.KL');
    apiReq.error(new ProgressEvent('error'));

    const staticReq = httpMock.expectOne('data/coldeye_news.json');
    staticReq.flush({
      generated_at: '2027-01-02T09:53:00+00:00',
      source: 'Yahoo Finance (yfinance) + Google News MY RSS',
      sources_checked: ['yfinance', 'google_news_rss'],
      ticker_count: 1,
      article_count: 1,
      tickers: {
        '1295.KL': {
          ticker: '1295.KL',
          code: '1295',
          name: 'Public Bank Berhad',
          links: newsService.linksFor('1295.KL'),
          items: [
            {
              id: 'pbb-1',
              ticker: '1295.KL',
              code: '1295',
              stock_name: 'Public Bank Berhad',
              title: 'Public Bank steady dividend outlook',
              summary: '',
              url: 'http://example.com/pbb',
              publisher: 'The Edge Malaysia',
              published_at: '2027-01-02T08:00:00+00:00',
              source_type: 'google_news_rss',
              related_articles: [
                {
                  title: 'Related story',
                  url: 'http://mirror.example.com/pbb',
                  publisher: 'The Star',
                  published_at: '2027-01-02T07:00:00+00:00',
                  source_type: 'yfinance',
                },
              ],
            },
          ],
        },
      },
    });

    expect(loadedArticles).toBe(1);
    expect(newsService.dataMode()).toBe('snapshot');
    const item = newsService.blocksByTicker()['1295.KL'].items[0];
    expect(item.title).toContain('Public Bank');
    expect(item.url).toBe('https://example.com/pbb');
    expect(item.related_articles?.[0].url).toBe('https://mirror.example.com/pbb');
    expect(newsService.newestDateFor('1295.KL')).toBe('2027-01-02T08:00:00+00:00');
  });
});
