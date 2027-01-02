export type NewsSourceType = 'yfinance' | 'google_news_rss';

export type TrackedStockBucket = 'holding' | 'plan_buy' | 'watchlist';

export interface StockOfficialLinks {
  bursa: string;
  yahoo: string;
  klse_screener: string;
}

export interface StockNewsItem {
  id: string;
  ticker: string;
  code: string;
  stock_name: string;
  title: string;
  summary: string;
  url: string;
  publisher: string;
  published_at: string;
  source_type: NewsSourceType | string;
}

export interface TickerNewsBlock {
  ticker: string;
  code: string;
  name: string;
  links: StockOfficialLinks;
  items: StockNewsItem[];
}

export interface ConsolidatedNewsResponse {
  generated_at: string;
  source: string;
  sources_checked: string[];
  ticker_count: number;
  article_count: number;
  tickers: Record<string, TickerNewsBlock>;
}

export interface TrackedStockMeta {
  ticker: string;
  code: string;
  name: string;
  buckets: TrackedStockBucket[];
  holdingShares: number;
  holdingAvgCost: number | null;
  targetPriority: number | null;
  targetLots: number | null;
  targetStatus: string | null;
  watchNote: string | null;
}

export interface ConsolidatedArticleView extends StockNewsItem {
  buckets: TrackedStockBucket[];
  targetPriority: number | null;
  holdingShares: number;
}
