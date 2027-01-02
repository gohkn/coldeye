import { Injectable, computed, signal } from '@angular/core';
import {
  BuyTarget,
  HoldingSummary,
  PortfolioDividend,
  PortfolioState,
  PortfolioTransaction,
  TargetStatus,
  WatchOnlyStock,
} from '../models/portfolio.models';
import { BrokerAccountType, calculateBuyCost } from '../utils/buy-cost.util';

const PORTFOLIO_STORAGE_KEY = 'coldeye_portfolio_v1';

export const PORTFOLIO_RULES = [
  {
    zh: '只用 Grab 净收入买入',
    en: 'Only Grab net income funds purchases; salary money stays outside this portfolio.',
  },
  {
    zh: 'Setup Cost 回本后才出手',
    en: 'Buying begins only after Grab setup costs are settled (expected late Jan 2027).',
  },
  {
    zh: '三手银行后转非银行股',
    en: 'After the 3 bank lots (Public / RHB / Maybank), the next buy must be non-bank (sector concentration guard).',
  },
];

export const WATCH_ONLY_STOCKS: WatchOnlyStock[] = [
  { code: '6432', name: 'Apollo Food', note: 'Watch-only (Consumer Defensive)' },
  { code: '1961', name: 'IOI Corp', note: 'Watch-only (Plantation / Consumer)' },
  { code: '0107', name: 'Eduspec', note: 'Watch-only (Speculative / Turnaround)' },
];

export const SEED_BUY_TARGETS: BuyTarget[] = [
  {
    priority: 1,
    code: '1295',
    name: 'Public Bank',
    refPrice: 4.67,
    plannedLots: 2,
    refYieldPct: 4.5,
    sector: 'Financial Services',
    notes: 'Highest ROE of screener winners (11.89%); buy 2 lots at once to halve fee drag',
    status: 'pending',
  },
  {
    priority: 2,
    code: '1066',
    name: 'RHB Bank',
    refPrice: 7.49,
    plannedLots: 1,
    refYieldPct: 6.68,
    sector: 'Financial Services',
    notes: 'Highest yield of winners; ROE 10.08% marginal',
    status: 'pending',
  },
  {
    priority: 3,
    code: '1155',
    name: 'Maybank',
    refPrice: 10.46,
    plannedLots: 1,
    refYieldPct: 5.93,
    sector: 'Financial Services',
    notes: 'Core holding later when fund is bigger',
    status: 'pending',
  },
];

export function normalizeBursaCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\.KL$/i, '');
}

export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function toBrokerAccountType(setting: string | null | undefined): BrokerAccountType {
  if (setting === 'collateralised') return 'collateralised';
  if (setting === 'offline') return 'offline';
  return 'cash_upfront';
}

export function defaultInitialState(): PortfolioState {
  return {
    transactions: [],
    dividends: [],
    latestPrices: {},
    targets: SEED_BUY_TARGETS.map((t) => ({ ...t })),
    settings: {
      accountType: 'cash',
      cashBalance: null,
    },
  };
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

@Injectable({ providedIn: 'root' })
export class PortfolioService {
  readonly state = signal<PortfolioState>(this.loadFromStorage());

  readonly transactionsSorted = computed(() =>
    [...this.state().transactions].sort((a, b) => b.date.localeCompare(a.date)),
  );

  readonly dividendsSorted = computed(() =>
    [...this.state().dividends].sort((a, b) => b.date.localeCompare(a.date)),
  );

  readonly dividendsByCode = computed<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const d of this.state().dividends) {
      const code = normalizeBursaCode(d.code);
      map[code] = round2((map[code] ?? 0) + d.amount);
    }
    return map;
  });

  readonly totalDividendsReceived = computed(() =>
    round2(this.state().dividends.reduce((sum, d) => sum + d.amount, 0)),
  );

  readonly totalInvested = computed(() =>
    round2(
      this.state().transactions.reduce(
        (sum, tx) => sum + (tx.type === 'buy' ? tx.total : -tx.total),
        0,
      ),
    ),
  );

  readonly holdings = computed<HoldingSummary[]>(() => {
    const st = this.state();
    const divMap = this.dividendsByCode();
    const grouped = new Map<
      string,
      { name: string; buyShares: number; buyTotal: number; sellShares: number }
    >();

    for (const tx of st.transactions) {
      const code = normalizeBursaCode(tx.code);
      const cur = grouped.get(code) ?? {
        name: tx.name || code,
        buyShares: 0,
        buyTotal: 0,
        sellShares: 0,
      };
      if (!cur.name && tx.name) cur.name = tx.name;
      if (tx.type === 'buy') {
        cur.buyShares += tx.shares;
        cur.buyTotal += tx.total;
      } else {
        cur.sellShares += tx.shares;
      }
      grouped.set(code, cur);
    }

    const list: HoldingSummary[] = [];
    for (const [code, g] of grouped.entries()) {
      const sharesHeld = g.buyShares - g.sellShares;
      if (sharesHeld <= 0) continue;

      const avgCostPerShare = g.buyShares > 0 ? g.buyTotal / g.buyShares : 0;
      const costBasisHeld = round2(avgCostPerShare * sharesHeld);
      const totalBuyCost = round2(g.buyTotal);
      const latestPrice = st.latestPrices[code] ?? null;
      const marketValue = latestPrice !== null && latestPrice > 0 ? round2(latestPrice * sharesHeld) : null;
      const unrealisedPl = marketValue !== null ? round2(marketValue - costBasisHeld) : null;
      const unrealisedPlPct =
        unrealisedPl !== null && costBasisHeld > 0 ? (unrealisedPl / costBasisHeld) * 100 : null;
      const dividendsReceived = divMap[code] ?? 0;
      const yieldOnCostPct =
        totalBuyCost > 0 && dividendsReceived > 0 ? (dividendsReceived / totalBuyCost) * 100 : null;

      list.push({
        code,
        name: g.name,
        shares: sharesHeld,
        lots: sharesHeld / 100,
        avgCostPerShare,
        totalBuyCost,
        costBasisHeld,
        latestPrice,
        marketValue,
        unrealisedPl,
        unrealisedPlPct,
        dividendsReceived,
        yieldOnCostPct,
      });
    }

    return list.sort((a, b) => a.code.localeCompare(b.code));
  });

  readonly totalSharesHeld = computed(() =>
    this.holdings().reduce((sum, h) => sum + h.shares, 0),
  );

  readonly totalMarketValue = computed(() => {
    const hs = this.holdings();
    if (hs.length === 0) return 0;
    return round2(
      hs.reduce((sum, h) => sum + (h.marketValue !== null ? h.marketValue : h.costBasisHeld), 0),
    );
  });

  readonly bankGuardTriggered = computed(() => {
    const targets = this.state().targets;
    const allTargetsResolved = targets.every((t) => t.status !== 'pending');
    const boughtBankTargets = targets.filter((t) => t.status === 'bought').length;
    return allTargetsResolved && boughtBankTargets >= 3;
  });

  readonly nextTarget = computed(() => {
    const pending = [...this.state().targets]
      .filter((t) => t.status === 'pending')
      .sort((a, b) => a.priority - b.priority);
    if (pending.length === 0) return null;
    const t = pending[0];
    const acct = toBrokerAccountType(this.state().settings.accountType);
    const est = calculateBuyCost({
      price: t.refPrice,
      lots: t.plannedLots,
      accountType: acct,
      dividendYieldPct: t.refYieldPct,
    });
    const estTotalCost = round2(est.contractValue + round2(est.brokerage) + round2(est.clearingFee) + round2(est.stampDuty));
    const cash = this.state().settings.cashBalance;
    const shortfall =
      cash !== null && cash !== undefined && Number.isFinite(cash)
        ? Math.max(0, round2(estTotalCost - cash))
        : null;
    return {
      target: t,
      estTotalCost,
      shortfall,
    };
  });

  readonly knownNamesMap = computed<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const t of SEED_BUY_TARGETS) map[t.code] = t.name;
    for (const w of WATCH_ONLY_STOCKS) map[w.code] = w.name;
    for (const tx of this.state().transactions) {
      if (tx.name) map[normalizeBursaCode(tx.code)] = tx.name;
    }
    return map;
  });

  lookupName(code: string): string {
    return this.knownNamesMap()[normalizeBursaCode(code)] ?? '';
  }

  computeTransactionFees(price: number, lots: number, accountType?: BrokerAccountType): {
    shares: number;
    brokerage: number;
    clearingFee: number;
    stampDuty: number;
  } {
    const acct = accountType ?? toBrokerAccountType(this.state().settings.accountType);
    const b = calculateBuyCost({ price, lots, accountType: acct });
    return {
      shares: b.shares,
      brokerage: round2(b.brokerage),
      clearingFee: round2(b.clearingFee),
      stampDuty: round2(b.stampDuty),
    };
  }

  addTransaction(
    input: Omit<PortfolioTransaction, 'id' | 'shares' | 'total'>,
  ): PortfolioTransaction {
    const code = normalizeBursaCode(input.code);
    const shares = Math.max(1, Math.floor(input.lots)) * 100;
    const contract = input.price * shares;
    const feeSum = round2(input.brokerage + input.clearingFee + input.stampDuty);
    const total = input.type === 'buy' ? round2(contract + feeSum) : round2(contract - feeSum);
    const tx: PortfolioTransaction = {
      ...input,
      id: makeId(),
      code,
      lots: Math.max(1, Math.floor(input.lots)),
      shares,
      brokerage: round2(input.brokerage),
      clearingFee: round2(input.clearingFee),
      stampDuty: round2(input.stampDuty),
      total,
    };

    this.updateState((prev) => {
      const nextTargets =
        tx.type === 'buy'
          ? prev.targets.map((t) =>
              t.code === code && t.status === 'pending' ? { ...t, status: 'bought' as const } : t,
            )
          : prev.targets;

      const nextPrices = { ...prev.latestPrices };
      if (nextPrices[code] === undefined && tx.price > 0) {
        nextPrices[code] = tx.price;
      }

      return {
        ...prev,
        transactions: [tx, ...prev.transactions],
        targets: nextTargets,
        latestPrices: nextPrices,
      };
    });

    return tx;
  }

  updateTransaction(updated: PortfolioTransaction): void {
    const code = normalizeBursaCode(updated.code);
    const shares = Math.max(1, Math.floor(updated.lots)) * 100;
    const contract = updated.price * shares;
    const feeSum = round2(updated.brokerage + updated.clearingFee + updated.stampDuty);
    const total = updated.type === 'buy' ? round2(contract + feeSum) : round2(contract - feeSum);
    const clean: PortfolioTransaction = {
      ...updated,
      code,
      lots: Math.max(1, Math.floor(updated.lots)),
      shares,
      brokerage: round2(updated.brokerage),
      clearingFee: round2(updated.clearingFee),
      stampDuty: round2(updated.stampDuty),
      total,
    };

    this.updateState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) => (t.id === clean.id ? clean : t)),
    }));
  }

  deleteTransaction(id: string): void {
    this.updateState((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => t.id !== id),
    }));
  }

  addDividend(input: Omit<PortfolioDividend, 'id'>): PortfolioDividend {
    const div: PortfolioDividend = {
      ...input,
      id: makeId(),
      code: normalizeBursaCode(input.code),
      amount: round2(input.amount),
    };
    this.updateState((prev) => ({
      ...prev,
      dividends: [div, ...prev.dividends],
    }));
    return div;
  }

  deleteDividend(id: string): void {
    this.updateState((prev) => ({
      ...prev,
      dividends: prev.dividends.filter((d) => d.id !== id),
    }));
  }

  setTargetStatus(code: string, status: TargetStatus): void {
    const clean = normalizeBursaCode(code);
    this.updateState((prev) => ({
      ...prev,
      targets: prev.targets.map((t) => (t.code === clean ? { ...t, status } : t)),
    }));
  }

  setLatestPrice(code: string, price: number | null): void {
    const clean = normalizeBursaCode(code);
    this.updateState((prev) => {
      const nextPrices = { ...prev.latestPrices };
      if (price === null || !Number.isFinite(price) || price <= 0) {
        delete nextPrices[clean];
      } else {
        nextPrices[clean] = price;
      }
      return { ...prev, latestPrices: nextPrices };
    });
  }

  setCashBalance(cash: number | null): void {
    this.updateState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        cashBalance: cash !== null && Number.isFinite(cash) && cash >= 0 ? cash : null,
      },
    }));
  }

  setAccountType(accountType: BrokerAccountType): void {
    const stored = accountType === 'cash_upfront' ? 'cash' : accountType;
    this.updateState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        accountType: stored,
      },
    }));
  }

  exportBackupJson(): string {
    return JSON.stringify(this.state(), null, 2);
  }

  importBackupJson(rawJson: string): void {
    const parsed = JSON.parse(rawJson) as Partial<PortfolioState>;
    if (!parsed || !Array.isArray(parsed.transactions) || !Array.isArray(parsed.dividends)) {
      throw new Error('Invalid portfolio backup format: missing transactions or dividends.');
    }

    const targets =
      Array.isArray(parsed.targets) && parsed.targets.length > 0
        ? parsed.targets.map((t, idx) => {
            const seed = SEED_BUY_TARGETS.find((s) => s.code === normalizeBursaCode(t.code));
            return {
              priority: t.priority ?? seed?.priority ?? idx + 1,
              code: normalizeBursaCode(t.code),
              name: t.name || seed?.name || t.code,
              refPrice: t.refPrice ?? seed?.refPrice ?? 0,
              plannedLots: t.plannedLots ?? seed?.plannedLots ?? 1,
              refYieldPct: t.refYieldPct ?? seed?.refYieldPct ?? 0,
              sector: t.sector ?? seed?.sector ?? 'Other',
              notes: t.notes ?? seed?.notes ?? '',
              status: t.status ?? 'pending',
            };
          })
        : SEED_BUY_TARGETS.map((t) => ({ ...t }));

    const next: PortfolioState = {
      transactions: parsed.transactions.map((tx) => ({
        ...tx,
        code: normalizeBursaCode(tx.code),
      })),
      dividends: parsed.dividends.map((d) => ({
        ...d,
        code: normalizeBursaCode(d.code),
      })),
      latestPrices: parsed.latestPrices ?? {},
      targets,
      settings: {
        accountType: parsed.settings?.accountType ?? 'cash',
        cashBalance: parsed.settings?.cashBalance ?? null,
      },
    };

    this.state.set(next);
    this.saveToStorage(next);
  }

  clearAll(): void {
    const fresh = defaultInitialState();
    this.state.set(fresh);
    this.saveToStorage(fresh);
  }

  private updateState(updater: (prev: PortfolioState) => PortfolioState): void {
    const next = updater(this.state());
    this.state.set(next);
    this.saveToStorage(next);
  }

  private loadFromStorage(): PortfolioState {
    try {
      const raw = localStorage.getItem(PORTFOLIO_STORAGE_KEY);
      if (!raw) return defaultInitialState();
      const parsed = JSON.parse(raw) as Partial<PortfolioState>;
      return {
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
        dividends: Array.isArray(parsed.dividends) ? parsed.dividends : [],
        latestPrices: parsed.latestPrices ?? {},
        targets:
          Array.isArray(parsed.targets) && parsed.targets.length > 0
            ? parsed.targets
            : SEED_BUY_TARGETS.map((t) => ({ ...t })),
        settings: {
          accountType: parsed.settings?.accountType ?? 'cash',
          cashBalance: parsed.settings?.cashBalance ?? null,
        },
      };
    } catch {
      return defaultInitialState();
    }
  }

  private saveToStorage(st: PortfolioState): void {
    try {
      localStorage.setItem(PORTFOLIO_STORAGE_KEY, JSON.stringify(st));
    } catch {
      // ignore storage errors
    }
  }
}
