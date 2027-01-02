export interface PricePoint {
  date: string;
  close: number;
}

export interface StockMetrics {
  ticker: string;
  name: string | null;
  sector: string | null;
  price: number | null;
  market_cap: number | null;
  roe: number | null;
  revenue_cagr: number | null;
  eps_cagr: number | null;
  profitable_years: number;
  debt_to_equity: number | null;
  free_cash_flow: number | null;
  per: number | null;
  dividend_yield: number | null;
  payout_ratio: number | null;
  nta_per_share?: number | null;
  price_to_nta?: number | null;
  stars: number;
  star1_management?: boolean;
  star2_growth?: boolean;
  star3_stability?: boolean;
  star4_financial_strength?: boolean;
  star5_scale?: boolean;
  valuation_pass: boolean;
  valuation_status?: 'pass' | 'fail' | 'insufficient';
  data_sufficient?: boolean;
  data_warnings?: string[];
  basis_notes?: string[];
  raw_audit_notes?: string[];
  dividend_streak_years?: number | null;
  dps_cagr_5y?: number | null;
  data_period?: string | null;
  per_source?: string | null;
  payout_source?: string | null;
  price_history?: PricePoint[];
  notes?: string;
}

export interface SnapshotChangelogEntry {
  version: string;
  date: string;
  summary: string;
}

export interface TrackRecordEntry {
  ticker: string;
  name: string | null;
  stars: number;
  baseline_date: string;
  baseline_price: number | null;
  current_price: number | null;
  dividend_yield: number | null;
  per: number | null;
}

export interface ScreenerConfig {
  min_roe: number;
  min_revenue_cagr: number;
  min_eps_cagr: number;
  min_profitable_years: number;
  max_debt_to_equity: number;
  min_free_cash_flow: number;
  min_market_cap_myr: number;
  max_per: number;
  min_dividend_yield: number;
  max_dividend_yield: number;
  min_payout_ratio: number;
  max_payout_ratio: number;
  max_price_to_nta?: number;
  tickers: string[];
  output_dir: string;
}

export interface KlciBenchmark {
  symbol: string;
  name: string;
  baseline_date: string;
  baseline_close: number;
  current_date: string;
  current_close: number;
  return_pct: number;
}

export interface ScreenResponse {
  source: string;
  full: StockMetrics[];
  winners: StockMetrics[];
  total: number;
  winners_count: number;
  generated_at?: string;
  snapshot_version?: string;
  source_name?: string;
  universe_size?: number;
  universe_policy?: string;
  klci_benchmark?: KlciBenchmark;
  track_record?: TrackRecordEntry[];
  changelog?: SnapshotChangelogEntry[];
}

export interface ScreenRequest {
  tickers?: string[];
  min_stars?: number;
  no_valuation_filter?: boolean;
  min_roe?: number;
  min_revenue_cagr?: number;
  min_eps_cagr?: number;
  max_per?: number;
  min_dividend_yield?: number;
  max_dividend_yield?: number;
  min_payout_ratio?: number;
  max_payout_ratio?: number;
  max_debt_to_equity?: number;
  min_profitable_years?: number;
  max_price_to_nta?: number;
  min_market_cap_myr?: number;
}

export interface ColdEyeQuote {
  zh: string;
  en: string;
  tag: string;
}
