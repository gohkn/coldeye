export type NewsSourceType = 'yfinance' | 'google_news_rss' | 'bursa_announcement';

export type NewsTagType = 'single_stock' | 'roundup';

export type TrackedStockBucket = 'holding' | 'plan_buy' | 'watchlist';

export interface StockOfficialLinks {
  bursa: string;
  yahoo: string;
  klse_screener: string;
}

export interface RelatedNewsArticle {
  id: string;
  title: string;
  url: string;
  publisher: string;
  published_at: string;
  source_type: NewsSourceType | string;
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
  tag_type?: NewsTagType | string;
  event_cluster_id?: string;
  cluster_count?: number;
  related_articles?: RelatedNewsArticle[];
}

export interface TickerNewsBlock {
  ticker: string;
  code: string;
  name: string;
  links: StockOfficialLinks;
  newest_published_at?: string | null;
  raw_article_count?: number;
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
  ageDays: number | null;
  isArchive: boolean;
}
