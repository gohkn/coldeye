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
  });
});
