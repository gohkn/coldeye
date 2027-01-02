import { Injectable, computed, signal } from '@angular/core';
import {
  BuyTarget,
  DividendCalendarEstimate,
  HoldingSummary,
  PendingBuyDraft,
  PortfolioDividend,
  PortfolioState,
  PortfolioTransaction,
  TargetStatus,
  WatchOnlyStock,
} from '../models/portfolio.models';
import { BrokerAccountType, calculateBuyCost } from '../utils/buy-cost.util';
import { round2 } from '../utils/formatters.util';

export const PORTFOLIO_STORAGE_KEY = 'coldeye_portfolio_v1';
export const PORTFOLIO_SCHEMA_VERSION = 2;
const LEGACY_SEED_CAPITAL = 4000;
const LEGACY_SEED_CASH = 1271;

export const DIVIDEND_CALENDAR_ESTIMATES: DividendCalendarEstimate[] = [
  {
    code: '1295',
    name: 'Public Bank',
    expectedExMonths: 'Mar & Sep',
    expectedPayMonths: 'Mar/Apr & Sep/Oct',
    typicalDpsNote: '~RM0.10–0.12 interim / ~RM0.105–0.125 final',
    basis: 'Est. from 2023–2026 Yahoo Finance ex-dividend history (semi-annual)',
  },
  {
    code: '1066',
    name: 'RHB Bank',
    expectedExMonths: 'Mar/Apr & Sep',
    expectedPayMonths: 'Apr/May & Oct',
    typicalDpsNote: '~RM0.25–0.35 final / ~RM0.15 interim',
    basis: 'Est. from 2023–2026 Yahoo Finance ex-dividend history (semi-annual)',
  },
  {
    code: '1155',
    name: 'Maybank',
    expectedExMonths: 'Mar & Sep',
    expectedPayMonths: 'Apr & Oct',
    typicalDpsNote: '~RM0.30–0.33 final / ~RM0.29–0.31 interim',
    basis: 'Est. from 2023–2026 Yahoo Finance ex-dividend history (semi-annual)',
  },
];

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

export { round2 } from '../utils/formatters.util';

export function toBrokerAccountType(setting: string | null | undefined): BrokerAccountType {
  if (setting === 'collateralised') return 'collateralised';
  if (setting === 'offline') return 'offline';
  return 'cash_upfront';
}

export function defaultInitialState(): PortfolioState {
  return {
    schemaVersion: 2,
    transactions: [],
    dividends: [],
    latestPrices: {},
    targets: SEED_BUY_TARGETS.map((t) => ({ ...t })),
    settings: {
      accountType: 'cash',
      capital: null,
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

interface CycleLedger {
  name: string;
  sharesHeld: number;
  costPool: number;
  cycleBuyCost: number;
  realisedPl: number;
}

@Injectable({ providedIn: 'root' })
export class PortfolioService {
  readonly state = signal<PortfolioState>(this.loadFromStorage());
  readonly pendingDraft = signal<PendingBuyDraft | null>(null);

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

  /** Chronological weighted-average-cost ledger per ticker (resets cost pool on full exit). */
  private readonly ledgerByCode = computed<Map<string, CycleLedger>>(() => {
    const st = this.state();
    // Transactions are stored newest-first; reverse to restore insertion chronological order before date sort
    const chronological = [...st.transactions]
      .reverse()
      .sort((a, b) => a.date.localeCompare(b.date));

    const grouped = new Map<string, CycleLedger>();
    for (const tx of chronological) {
      const code = normalizeBursaCode(tx.code);
      const cur = grouped.get(code) ?? {
        name: tx.name || code,
        sharesHeld: 0,
        costPool: 0,
        cycleBuyCost: 0,
        realisedPl: 0,
      };
      if (tx.name) cur.name = tx.name;

      if (tx.type === 'buy') {
        cur.sharesHeld += tx.shares;
        cur.costPool += tx.total;
        cur.cycleBuyCost += tx.total;
      } else {
        const sellQty = Math.min(tx.shares, Math.max(0, cur.sharesHeld));
        const avgCost = cur.sharesHeld > 0 ? cur.costPool / cur.sharesHeld : 0;
        const costRemoved = avgCost * sellQty;
        cur.realisedPl = round2(cur.realisedPl + (tx.total - costRemoved));
        cur.sharesHeld = Math.max(0, cur.sharesHeld - tx.shares);
        if (cur.sharesHeld === 0) {
          cur.costPool = 0;
          cur.cycleBuyCost = 0;
        } else {
          cur.costPool = Math.max(0, cur.costPool - costRemoved);
        }
      }
      grouped.set(code, cur);
    }
    return grouped;
  });

  readonly holdings = computed<HoldingSummary[]>(() => {
    const st = this.state();
    const divMap = this.dividendsByCode();
    const ledger = this.ledgerByCode();

    const list: HoldingSummary[] = [];
    for (const [code, g] of ledger.entries()) {
      if (g.sharesHeld <= 0) continue;

      const avgCostPerShare = g.sharesHeld > 0 ? g.costPool / g.sharesHeld : 0;
      const costBasisHeld = round2(avgCostPerShare * g.sharesHeld);
      const totalBuyCost = round2(g.cycleBuyCost);
      const latestPrice = st.latestPrices[code] ?? null;
      const marketValue = latestPrice !== null && latestPrice > 0 ? round2(latestPrice * g.sharesHeld) : null;
      const unrealisedPl = marketValue !== null ? round2(marketValue - costBasisHeld) : null;
      const unrealisedPlPct =
        unrealisedPl !== null && costBasisHeld > 0 ? (unrealisedPl / costBasisHeld) * 100 : null;
      const dividendsReceived = divMap[code] ?? 0;
      const yieldOnCostPct =
        totalBuyCost > 0 && dividendsReceived > 0 ? (dividendsReceived / totalBuyCost) * 100 : null;

      list.push({
        code,
        name: g.name,
        shares: g.sharesHeld,
        lots: g.sharesHeld / 100,
        avgCostPerShare,
        totalBuyCost,
        costBasisHeld,
        realisedPl: round2(g.realisedPl),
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

  readonly totalCostBasisHeld = computed(() =>
    round2(this.holdings().reduce((sum, h) => sum + h.costBasisHeld, 0)),
  );

  readonly totalMarketValue = computed(() => {
    const hs = this.holdings();
    if (hs.length === 0) return 0;
    return round2(
      hs.reduce((sum, h) => sum + (h.marketValue !== null ? h.marketValue : h.costBasisHeld), 0),
    );
  });

  readonly totalUnrealisedPl = computed(() =>
    round2(this.holdings().reduce((sum, h) => sum + (h.unrealisedPl ?? 0), 0)),
  );

  readonly totalRealisedPl = computed(() => {
    let total = 0;
    for (const g of this.ledgerByCode().values()) {
      total += g.realisedPl;
    }
    return round2(total);
  });

  readonly bankGuardTriggered = computed(() => {
    const targets = this.state().targets;
    const bankTargets = targets.filter((t) => t.sector === 'Financial Services');
    if (bankTargets.length === 0) return false;
    const allBanksResolved = bankTargets.every((t) => t.status !== 'pending');
    const boughtBankTargets = bankTargets.filter((t) => t.status === 'bought').length;
    return allBanksResolved && boughtBankTargets >= 3;
  });

  readonly activePlanTargets = computed(() =>
    this.state().targets.filter((t) => t.status !== 'skipped'),
  );

  readonly planContractTotal = computed(() =>
    round2(
      this.activePlanTargets().reduce(
        (sum, t) => sum + this.targetContractValue(t),
        0,
      ),
    ),
  );

  targetContractValue(t: BuyTarget): number {
    return round2(Math.max(0, t.refPrice) * Math.max(0, t.plannedLots) * 100);
  }

  planSharePct(t: BuyTarget): number | null {
    if (t.status === 'skipped') return null;
    const total = this.planContractTotal();
    if (total <= 0) return null;
    return (this.targetContractValue(t) / total) * 100;
  }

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
    const estTotalCost = round2(
      est.contractValue + round2(est.brokerage) + round2(est.clearingFee) + round2(est.stampDuty),
    );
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
    for (const t of this.state().targets) {
      if (t.name) map[normalizeBursaCode(t.code)] = t.name;
    }
    for (const w of WATCH_ONLY_STOCKS) map[w.code] = w.name;
    for (const tx of this.state().transactions) {
      if (tx.name) map[normalizeBursaCode(tx.code)] = tx.name;
    }
    return map;
  });

  lookupName(code: string): string {
    return this.knownNamesMap()[normalizeBursaCode(code)] ?? '';
  }

  hasTarget(code: string): boolean {
    const clean = normalizeBursaCode(code);
    return this.state().targets.some((t) => normalizeBursaCode(t.code) === clean);
  }

  setPendingDraft(draft: PendingBuyDraft | null): void {
    this.pendingDraft.set(draft);
  }

  consumePendingDraft(): PendingBuyDraft | null {
    const d = this.pendingDraft();
    this.pendingDraft.set(null);
    return d;
  }

  addBuyTarget(input: {
    code: string;
    name: string;
    refPrice: number;
    plannedLots: number;
    refYieldPct: number;
    sector?: string;
    notes?: string;
  }): BuyTarget {
    const clean = normalizeBursaCode(input.code);
    const lots = Math.max(1, Math.floor(input.plannedLots || 1));
    const existing = this.state().targets.find((t) => normalizeBursaCode(t.code) === clean);
    if (existing) {
      return existing;
    }
    const maxPriority = this.state().targets.reduce((m, t) => Math.max(m, t.priority), 0);
    const target: BuyTarget = {
      priority: maxPriority + 1,
      code: clean,
      name: input.name.trim() || clean,
      refPrice: round2(Math.max(0.01, input.refPrice || 1)),
      plannedLots: lots,
      refYieldPct: round2(Math.max(0, input.refYieldPct || 0)),
      sector: input.sector?.trim() || 'Other',
      notes: input.notes?.trim() || 'Added from Cold Eye Screener',
      status: 'pending',
    };
    this.updateState((prev) => ({
      ...prev,
      targets: [...prev.targets, target],
    }));
    return target;
  }

  removeBuyTarget(code: string): void {
    const clean = normalizeBursaCode(code);
    this.updateState((prev) => ({
      ...prev,
      targets: prev.targets.filter((t) => normalizeBursaCode(t.code) !== clean),
    }));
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
    const lots = Math.max(1, Math.floor(input.lots));
    const shares = lots * 100;
    const contract = input.price * shares;
    const brokerage = round2(Math.max(0, input.brokerage));
    const clearingFee = round2(Math.max(0, input.clearingFee));
    const stampDuty = round2(Math.max(0, input.stampDuty));
    const feeSum = round2(brokerage + clearingFee + stampDuty);
    const total = input.type === 'buy' ? round2(contract + feeSum) : round2(contract - feeSum);
    const tx: PortfolioTransaction = {
      ...input,
      id: makeId(),
      code,
      lots,
      shares,
      brokerage,
      clearingFee,
      stampDuty,
      total,
    };

    this.updateState((prev) => {
      const nextTargets =
        tx.type === 'buy'
          ? prev.targets.map((t) =>
              normalizeBursaCode(t.code) === code && t.status === 'pending'
                ? { ...t, status: 'bought' as const }
                : t,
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
    const lots = Math.max(1, Math.floor(updated.lots));
    const shares = lots * 100;
    const contract = updated.price * shares;
    const brokerage = round2(Math.max(0, updated.brokerage));
    const clearingFee = round2(Math.max(0, updated.clearingFee));
    const stampDuty = round2(Math.max(0, updated.stampDuty));
    const feeSum = round2(brokerage + clearingFee + stampDuty);
    const total = updated.type === 'buy' ? round2(contract + feeSum) : round2(contract - feeSum);
    const clean: PortfolioTransaction = {
      ...updated,
      code,
      lots,
      shares,
      brokerage,
      clearingFee,
      stampDuty,
      total,
    };

    this.updateState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) => (t.id === clean.id ? clean : t)),
      targets:
        clean.type === 'buy'
          ? prev.targets.map((t) =>
              normalizeBursaCode(t.code) === code && t.status === 'pending'
                ? { ...t, status: 'bought' as const }
                : t,
            )
          : prev.targets,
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
      targets: prev.targets.map((t) =>
        normalizeBursaCode(t.code) === clean ? { ...t, status } : t,
      ),
    }));
  }

  setLatestPrice(code: string, price: number | null): void {
    const clean = normalizeBursaCode(code);
    this.updateState((prev) => {
      const nextPrices = { ...prev.latestPrices };
      if (price === null || !Number.isFinite(price) || price <= 0) {
        delete nextPrices[clean];
      } else {
        nextPrices[clean] = Math.round((price + Number.EPSILON) * 1000) / 1000;
      }
      return { ...prev, latestPrices: nextPrices };
    });
  }

  setCapital(capital: number | null): void {
    this.updateState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        capital: capital !== null && Number.isFinite(capital) && capital >= 0 ? round2(capital) : null,
      },
    }));
  }

  setCashBalance(cash: number | null): void {
    this.updateState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        cashBalance: cash !== null && Number.isFinite(cash) && cash >= 0 ? round2(cash) : null,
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
            const cleanCode = normalizeBursaCode(String(t.code ?? ''));
            const seed = SEED_BUY_TARGETS.find((s) => s.code === cleanCode);
            const validStatus: TargetStatus =
              t.status === 'bought' || t.status === 'skipped' ? t.status : 'pending';
            return {
              priority: Number.isFinite(Number(t.priority)) ? Number(t.priority) : (seed?.priority ?? idx + 1),
              code: cleanCode,
              name: String(t.name || seed?.name || cleanCode),
              refPrice: Number.isFinite(Number(t.refPrice)) ? Number(t.refPrice) : (seed?.refPrice ?? 0),
              plannedLots: Math.max(1, Math.floor(Number(t.plannedLots) || seed?.plannedLots || 1)),
              refYieldPct: Number.isFinite(Number(t.refYieldPct)) ? Number(t.refYieldPct) : (seed?.refYieldPct ?? 0),
              sector: String(t.sector ?? seed?.sector ?? 'Other'),
              notes: String(t.notes ?? seed?.notes ?? ''),
              status: validStatus,
            };
          })
        : SEED_BUY_TARGETS.map((t) => ({ ...t }));

    const sanitizedTx: PortfolioTransaction[] = parsed.transactions.map((tx) => {
      const code = normalizeBursaCode(String(tx.code ?? ''));
      const lots = Math.max(1, Math.floor(Number(tx.lots) || 1));
      const shares = lots * 100;
      const price = Math.max(0, Number(tx.price) || 0);
      const brokerage = round2(Math.max(0, Number(tx.brokerage) || 0));
      const clearingFee = round2(Math.max(0, Number(tx.clearingFee) || 0));
      const stampDuty = round2(Math.max(0, Number(tx.stampDuty) || 0));
      const type = tx.type === 'sell' ? 'sell' : 'buy';
      const contract = price * shares;
      const feeSum = round2(brokerage + clearingFee + stampDuty);
      const total = Number.isFinite(Number(tx.total))
        ? round2(Number(tx.total))
        : type === 'buy'
          ? round2(contract + feeSum)
          : round2(contract - feeSum);
      return {
        id: String(tx.id || makeId()),
        date: String(tx.date || new Date().toISOString().slice(0, 10)),
        type,
        code,
        name: String(tx.name || code),
        lots,
        shares,
        price,
        brokerage,
        clearingFee,
        stampDuty,
        total,
        notes: String(tx.notes ?? ''),
      };
    });

    const sanitizedDivs: PortfolioDividend[] = parsed.dividends.map((d) => ({
      id: String(d.id || makeId()),
      date: String(d.date || new Date().toISOString().slice(0, 10)),
      code: normalizeBursaCode(String(d.code ?? '')),
      name: String(d.name || d.code || ''),
      amount: round2(Math.max(0, Number(d.amount) || 0)),
      notes: String(d.notes ?? ''),
    }));

    const sanitizedPrices: Record<string, number> = {};
    if (parsed.latestPrices && typeof parsed.latestPrices === 'object') {
      for (const [k, v] of Object.entries(parsed.latestPrices)) {
        const n = Number(v);
        const cleanKey = normalizeBursaCode(k);
        if (cleanKey && Number.isFinite(n) && n > 0) {
          sanitizedPrices[cleanKey] = n;
        }
      }
    }

    const acct = parsed.settings?.accountType;
    const validAcct =
      acct === 'collateralised' || acct === 'offline' || acct === 'cash_upfront' ? acct : 'cash';
    const rawCapital = parsed.settings?.capital;
    const validCapital =
      rawCapital !== null && rawCapital !== undefined && Number.isFinite(Number(rawCapital)) && Number(rawCapital) >= 0
        ? round2(Number(rawCapital))
        : null;
    const rawCash = parsed.settings?.cashBalance;
    const validCash =
      rawCash !== null && rawCash !== undefined && Number.isFinite(Number(rawCash)) && Number(rawCash) >= 0
        ? round2(Number(rawCash))
        : null;

    const next: PortfolioState = {
      transactions: sanitizedTx,
      dividends: sanitizedDivs,
      latestPrices: sanitizedPrices,
      targets,
      settings: {
        accountType: validAcct,
        capital: validCapital,
        cashBalance: validCash,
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
      const txs = Array.isArray(parsed.transactions) ? parsed.transactions : [];
      const divs = Array.isArray(parsed.dividends) ? parsed.dividends : [];
      const rawCapital = parsed.settings?.capital;
      let validCapital =
        rawCapital !== null && rawCapital !== undefined && Number.isFinite(Number(rawCapital)) && Number(rawCapital) >= 0
          ? round2(Number(rawCapital))
          : null;
      const rawCash = parsed.settings?.cashBalance;
      let validCash =
        rawCash !== null && rawCash !== undefined && Number.isFinite(Number(rawCash)) && Number(rawCash) >= 0
          ? round2(Number(rawCash))
          : null;

      const schemaVer = typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 1;
      const needsMigration = schemaVer < PORTFOLIO_SCHEMA_VERSION;
      if (
        needsMigration &&
        txs.length === 0 &&
        divs.length === 0 &&
        validCapital === LEGACY_SEED_CAPITAL &&
        (validCash === LEGACY_SEED_CASH || validCash === null)
      ) {
        validCapital = null;
        validCash = null;
      }

      const nextState: PortfolioState = {
        schemaVersion: PORTFOLIO_SCHEMA_VERSION,
        transactions: txs,
        dividends: divs,
        latestPrices: parsed.latestPrices ?? {},
        targets:
          Array.isArray(parsed.targets) && parsed.targets.length > 0
            ? parsed.targets
            : SEED_BUY_TARGETS.map((t) => ({ ...t })),
        settings: {
          accountType: parsed.settings?.accountType ?? 'cash',
          capital: validCapital,
          cashBalance: validCash,
        },
      };

      if (needsMigration) {
        this.saveToStorage(nextState);
      }
      return nextState;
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

