import { BrokerAccountType } from '../utils/buy-cost.util';

export type TransactionType = 'buy' | 'sell';
export type TargetStatus = 'pending' | 'bought' | 'skipped';
export type StoredAccountSetting = 'cash' | BrokerAccountType;

export interface PortfolioTransaction {
  id: string;
  date: string;
  type: TransactionType;
  code: string;
  name: string;
  lots: number;
  shares: number;
  price: number;
  brokerage: number;
  clearingFee: number;
  stampDuty: number;
  total: number;
  notes: string;
}

export interface PortfolioDividend {
  id: string;
  date: string;
  code: string;
  name: string;
  amount: number;
  notes: string;
}

export interface BuyTarget {
  priority: number;
  code: string;
  name: string;
  refPrice: number;
  plannedLots: number;
  refYieldPct: number;
  sector: string;
  notes: string;
  status: TargetStatus;
}

export interface WatchOnlyStock {
  code: string;
  name: string;
  note: string;
}

export interface PortfolioSettings {
  accountType: StoredAccountSetting;
  capital: number | null;
  cashBalance: number | null;
}

export interface DividendCalendarEstimate {
  code: string;
  name: string;
  expectedExMonths: string;
  expectedPayMonths: string;
  typicalDpsNote: string;
  basis: string;
}

export interface PortfolioState {
  schemaVersion?: number;
  transactions: PortfolioTransaction[];
  dividends: PortfolioDividend[];
  latestPrices: Record<string, number>;
  targets: BuyTarget[];
  settings: PortfolioSettings;
}

export interface HoldingSummary {
  code: string;
  name: string;
  shares: number;
  lots: number;
  avgCostPerShare: number;
  totalBuyCost: number;
  costBasisHeld: number;
  realisedPl: number;
  latestPrice: number | null;
  marketValue: number | null;
  unrealisedPl: number | null;
  unrealisedPlPct: number | null;
  dividendsReceived: number;
  yieldOnCostPct: number | null;
}

export interface PendingBuyDraft {
  code: string;
  name: string;
  price: number;
  lots: number;
  yieldPct: number | null;
  accountType: BrokerAccountType;
  brokerage: number;
  clearingFee: number;
  stampDuty: number;
}

