import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PortfolioService } from '../../core/services/portfolio.service';
import { NewsComponent } from './news.component';

describe('NewsComponent', () => {
  let httpMock: HttpTestingController;
  let portfolio: PortfolioService;

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [NewsComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    portfolio = TestBed.inject(PortfolioService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('renders plan-buy and holding news with interactive bucket and ticker filters', () => {
    // Seed a user buy so Public Bank appears as both Holding and Plan Buy #1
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
      notes: 'Bought 2 lots',
    });

    const fixture = TestBed.createComponent(NewsComponent);
    fixture.detectChanges();

    for (const snapReq of httpMock.match('data/coldeye_snapshot.json')) {
      snapReq.flush({ generated_at: '2027-01-02T08:20:00+00:00', stocks: [] });
    }
    const apiReq = httpMock.expectOne((r) => r.url === '/api/news');
    apiReq.flush({
      generated_at: '2027-01-02T09:55:00+00:00',
      source: 'Yahoo Finance + Google News MY RSS',
      sources_checked: ['yfinance', 'google_news_rss'],
      ticker_count: 2,
      article_count: 2,
      tickers: {
        '1295.KL': {
          ticker: '1295.KL',
          code: '1295',
          name: 'Public Bank Berhad',
          links: {
            bursa: 'https://www.bursamalaysia.com/1295',
            yahoo: 'https://finance.yahoo.com/quote/1295.KL/news/',
            klse_screener: 'https://www.klsescreener.com/v2/stocks/view/1295',
          },
          items: [
            {
              id: 'pbb-1',
              ticker: '1295.KL',
              code: '1295',
              stock_name: 'Public Bank Berhad',
              title: 'Public Bank raises interim dividend',
              summary: 'Steady loan growth supported payout.',
              url: 'https://example.com/pbb-news',
              publisher: 'The Edge Malaysia',
              published_at: '2027-01-02T09:00:00+00:00',
              source_type: 'google_news_rss',
            },
          ],
        },
        '1066.KL': {
          ticker: '1066.KL',
          code: '1066',
          name: 'RHB Bank Berhad',
          links: {
            bursa: 'https://www.bursamalaysia.com/1066',
            yahoo: 'https://finance.yahoo.com/quote/1066.KL/news/',
            klse_screener: 'https://www.klsescreener.com/v2/stocks/view/1066',
          },
          items: [
            {
              id: 'rhb-1',
              ticker: '1066.KL',
              code: '1066',
              stock_name: 'RHB Bank Berhad',
              title: 'RHB Bank expands wealth management',
              summary: '',
              url: 'https://example.com/rhb-news',
              publisher: 'The Star',
              published_at: '2027-01-01T10:00:00+00:00',
              source_type: 'yfinance',
            },
          ],
        },
      },
    });
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.holdingStocksCount()).toBe(1);
    expect(comp.planBuyStocksCount()).toBe(3);
    expect(comp.filteredArticles().length).toBe(2);
    expect(comp.filteredArticles()[0].id).toBe('pbb-1');

    // Filter to Holding Only -> shows only 1295.KL
    comp.setBucket('holding');
    fixture.detectChanges();
    expect(comp.visibleStocks().map((s) => s.ticker)).toEqual(['1295.KL']);
    expect(comp.filteredArticles().length).toBe(1);

    const text = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(text).toContain('Public Bank raises interim dividend');
    expect(text).toContain('Stock News Consolidator');
    expect(text).not.toContain('STORYS');
    expect(text).toContain('via Google News');
    expect(text).toContain('via Yahoo');
  });

  it('expands multi-source clusters, filters 90d archive, supports Bursa source filter, and explains 0-story watchlist tickers', () => {
    const recentIso = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const oldIso = '2026-02-01T08:00:00+00:00';
    const fixture = TestBed.createComponent(NewsComponent);
    fixture.detectChanges();

    for (const snapReq of httpMock.match('data/coldeye_snapshot.json')) {
      snapReq.flush({ generated_at: recentIso, stocks: [] });
    }
    const apiReq = httpMock.expectOne((r) => r.url === '/api/news');
    apiReq.flush({
      generated_at: recentIso,
      source: 'Bursa Filings + Yahoo Finance + Google News MY RSS',
      sources_checked: ['bursa_announcement', 'yfinance', 'google_news_rss'],
      ticker_count: 2,
      article_count: 3,
      tickers: {
        '1155.KL': {
          ticker: '1155.KL',
          code: '1155',
          name: 'Malayan Banking Berhad',
          links: {
            bursa: 'https://www.bursamalaysia.com/1155',
            yahoo: 'https://finance.yahoo.com/quote/1155.KL/news/',
            klse_screener: 'https://www.klsescreener.com/v2/stocks/view/1155',
          },
          newest_published_at: recentIso,
          items: [
            {
              id: 'may-bursa-1',
              ticker: '1155.KL',
              code: '1155',
              stock_name: 'Malayan Banking Berhad',
              title: 'Maybank Ex-Dividend Entitlement: RM 0.3100/share',
              summary: 'Entitlement record.',
              url: 'https://www.bursamalaysia.com/1155',
              publisher: 'Bursa Entitlement History',
              published_at: recentIso,
              source_type: 'bursa_announcement',
              tag_type: 'single_stock',
              related_articles: [
                {
                  title: 'Maybank declares interim dividend of 31 sen',
                  url: 'https://theedgemalaysia.com/maybank-div',
                  publisher: 'The Edge Malaysia',
                  published_at: recentIso,
                  source_type: 'google_news_rss',
                },
              ],
            },
            {
              id: 'may-old',
              ticker: '1155.KL',
              code: '1155',
              stock_name: 'Malayan Banking Berhad',
              title: 'Very old archived article',
              summary: '',
              url: 'https://example.com/old',
              publisher: 'Old Press',
              published_at: oldIso,
              source_type: 'google_news_rss',
            },
          ],
        },
        '0107.KL': {
          ticker: '0107.KL',
          code: '0107',
          name: 'Eduspec Holdings Berhad',
          links: {
            bursa: 'https://www.bursamalaysia.com/0107',
            yahoo: 'https://finance.yahoo.com/quote/0107.KL/news/',
            klse_screener: 'https://www.klsescreener.com/v2/stocks/view/0107',
          },
          items: [],
        },
      },
    });
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    // Archive item hidden by default
    expect(comp.filteredArticles().length).toBe(1);
    expect(comp.hiddenArchiveCount()).toBe(1);

    // Toggle cluster expansion
    comp.toggleCluster('may-bursa-1');
    fixture.detectChanges();
    const expandedText = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(expandedText).toContain('The Edge Malaysia: Maybank declares interim dividend');
    expect(expandedText).toContain('Bursa Notice');

    // Toggle archive on
    comp.toggleArchive();
    fixture.detectChanges();
    expect(comp.filteredArticles().length).toBe(2);

    // Bursa filter keeps only Bursa notice
    comp.sourceFilter.set('bursa_announcement');
    fixture.detectChanges();
    expect(comp.filteredArticles().length).toBe(1);

    // Switch to watchlist -> shows Eduspec 0-story explanation
    comp.sourceFilter.set('all');
    comp.setBucket('watchlist');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent || '').toContain('ACE Market small cap');
  });
});
