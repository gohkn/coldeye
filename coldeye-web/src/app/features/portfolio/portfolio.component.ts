import { Component, ElementRef, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  PortfolioService,
  SEED_BUY_TARGETS,
  WATCH_ONLY_STOCKS,
  normalizeBursaCode,
  round2,
  toBrokerAccountType,
} from '../../core/services/portfolio.service';
import { ScreenerService } from '../../core/services/screener.service';
import {
  BuyTarget,
  PortfolioTransaction,
  TargetStatus,
  TransactionType,
} from '../../core/models/portfolio.models';
import { BrokerAccountType, defaultLotsForPrice } from '../../core/utils/buy-cost.util';
import { BuyCostCalculatorComponent } from '../../shared/components/buy-cost-calculator/buy-cost-calculator.component';

const ALLOC_COLORS = ['#0891b2', '#15803d', '#d97706', '#6d28d9', '#be123c', '#0f766e'];
const SEED_CODES = new Set(SEED_BUY_TARGETS.map((t) => t.code));

@Component({
  selector: 'app-portfolio',
  standalone: true,
  imports: [FormsModule, RouterLink, BuyCostCalculatorComponent],
  templateUrl: './portfolio.component.html',
  styleUrl: './portfolio.component.scss',
})
export class PortfolioComponent implements OnInit {
  readonly portfolio = inject(PortfolioService);
  private readonly screener = inject(ScreenerService, { optional: true });
  readonly watchOnly = WATCH_ONLY_STOCKS;

  @ViewChild('buyCalcSection') buyCalcSection?: ElementRef<HTMLElement>;
  @ViewChild('txSection') txSection?: ElementRef<HTMLElement>;
  @ViewChild('divSection') divSection?: ElementRef<HTMLElement>;
  @ViewChild('divAmountInput') divAmountInput?: ElementRef<HTMLInputElement>;

  readonly statusMsg = signal<string | null>(null);
  readonly errorMsg = signal<string | null>(null);
  readonly confirmReset = signal<boolean>(false);
  readonly confirmDeleteTxId = signal<string | null>(null);
  readonly confirmDeleteDivId = signal<string | null>(null);
  readonly txSubmittedInvalid = signal<boolean>(false);
  readonly divSubmittedInvalid = signal<boolean>(false);
  private txNameManuallyEdited = false;

  // Custom Buy Target form state (§2.2)
  readonly showAddTarget = signal<boolean>(false);
  readonly newTargetCode = signal<string>('');
  readonly newTargetName = signal<string>('');
  readonly newTargetPrice = signal<number | null>(null);
  readonly newTargetLots = signal<number | null>(1);
  readonly newTargetYieldPct = signal<number | null>(null);
  readonly newTargetSector = signal<string>('Consumer Defensive');

  // Selected target/stock feeding §2.6 Buy Cost Calculator
  readonly calcCode = signal<string>('1295');
  readonly calcName = signal<string>('Public Bank');
  readonly calcPrice = signal<number>(4.67);
  readonly calcLots = signal<number>(2);
  readonly calcYieldDec = signal<number | null>(0.045);

  // Transaction Form state (§2.4)
  readonly editingTxId = signal<string | null>(null);
  readonly txDate = signal<string>(this.todayIso());
  readonly txType = signal<TransactionType>('buy');
  readonly txCode = signal<string>('');
  readonly txName = signal<string>('');
  readonly txLots = signal<number | null>(1);
  readonly txPrice = signal<number | null>(4.67);
  readonly txBrokerage = signal<number | null>(8.0);
  readonly txClearingFee = signal<number | null>(0.14);
  readonly txStampDuty = signal<number | null>(1.0);
  readonly txNotes = signal<string>('');
  readonly manualFeeOverride = signal<boolean>(false);

  // Dividend Form state (§2.5)
  readonly divDate = signal<string>(this.todayIso());
  readonly divCode = signal<string>('1295');
  readonly divName = signal<string>('Public Bank');
  readonly divAmount = signal<number | null>(null);
  readonly divNotes = signal<string>('');

  readonly stockSuggestions = computed<{ code: string; name: string }[]>(() => {
    const map = new Map<string, string>();
    for (const [code, name] of Object.entries(this.portfolio.knownNamesMap())) {
      map.set(code, name);
    }
    if (this.screener) {
      for (const s of this.screener.knownStocks()) {
        const clean = normalizeBursaCode(s.ticker);
        if (!map.has(clean)) {
          map.set(clean, s.name || clean);
        }
      }
    }
    return Array.from(map.entries())
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.code.localeCompare(b.code));
  });

  readonly boughtSharesByCode = computed<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const tx of this.portfolio.state().transactions) {
      if (tx.type === 'buy') {
        const clean = normalizeBursaCode(tx.code);
        map[clean] = (map[clean] ?? 0) + tx.shares;
      }
    }
    return map;
  });

  readonly txPreviewTotal = computed(() => {
    const shares = Math.max(0, Math.floor(this.txLots() || 0)) * 100;
    const contract = (this.txPrice() || 0) * shares;
    const fees = round2(
      (this.txBrokerage() || 0) + (this.txClearingFee() || 0) + (this.txStampDuty() || 0),
    );
    return this.txType() === 'buy' ? round2(contract + fees) : round2(contract - fees);
  });

  readonly allocationSegments = computed(() => {
    const hs = this.portfolio.holdings();
    const total = this.portfolio.totalMarketValue();
    if (hs.length === 0 || total <= 0) return [];
    return hs.map((h, idx) => {
      const val = h.marketValue !== null ? h.marketValue : h.costBasisHeld;
      return {
        code: h.code,
        name: h.name,
        val,
        pct: (val / total) * 100,
        color: ALLOC_COLORS[idx % ALLOC_COLORS.length],
      };
    });
  });

  readonly planContractTotal = computed(() => this.portfolio.planContractTotal());

  readonly planEstCostTotal = computed(() =>
    round2(
      this.portfolio.activePlanTargets().reduce((sum, t) => sum + this.targetEstCost(t), 0),
    ),
  );

  readonly buyPlanSegments = computed(() => {
    const active = this.portfolio.activePlanTargets();
    const total = this.planContractTotal();
    if (active.length === 0 || total <= 0) return [];
    return active.map((t, idx) => {
      const val = this.targetContractValue(t);
      return {
        code: t.code,
        name: t.name,
        val,
        pct: (val / total) * 100,
        color: ALLOC_COLORS[idx % ALLOC_COLORS.length],
      };
    });
  });

  readonly planShareSumPct = computed(() =>
    this.buyPlanSegments().reduce((sum, seg) => sum + seg.pct, 0),
  );

  readonly deploymentPct = computed(() => {
    const cap = this.portfolio.state().settings.capital;
    if (cap === null || cap <= 0) return null;
    return (this.portfolio.totalInvested() / cap) * 100;
  });

  readonly bankAllocationPct = computed(() => {
    const hs = this.portfolio.holdings();
    const total = this.portfolio.totalMarketValue();
    if (hs.length === 0 || total <= 0) return null;
    const targetSectorMap = new Map(
      this.portfolio.state().targets.map((t) => [normalizeBursaCode(t.code), t.sector]),
    );
    let bankVal = 0;
    for (const h of hs) {
      const sector =
        targetSectorMap.get(h.code) ?? this.screener?.findByCode(h.code)?.sector ?? '';
      if (sector === 'Financial Services') {
        bankVal += h.marketValue !== null ? h.marketValue : h.costBasisHeld;
      }
    }
    return (bankVal / total) * 100;
  });

  ngOnInit(): void {
    this.screener?.ensureSnapshotLoaded().subscribe();
    const draft = this.portfolio.consumePendingDraft();
    if (draft) {
      this.calcCode.set(draft.code);
      this.calcName.set(draft.name);
      this.calcPrice.set(draft.price);
      this.calcLots.set(draft.lots);
      this.calcYieldDec.set(draft.yieldPct !== null ? draft.yieldPct / 100 : null);
      this.onRecordBuyFromCalculator(draft);
      this.statusMsg.set(
        `Loaded ${draft.name} (${draft.code}) from Screener into Calculator & Transaction form.`,
      );
    }
  }

  isSeedTarget(code: string): boolean {
    return SEED_CODES.has(normalizeBursaCode(code));
  }

  boughtSharesFor(code: string): number {
    return this.boughtSharesByCode()[normalizeBursaCode(code)] ?? 0;
  }

  targetContractValue(t: BuyTarget): number {
    return this.portfolio.targetContractValue(t);
  }

  buyPlanSharePct(t: BuyTarget): number | null {
    return this.portfolio.planSharePct(t);
  }

  targetEstCost(t: BuyTarget): number {
    const fees = this.portfolio.computeTransactionFees(t.refPrice, t.plannedLots);
    return round2(
      t.refPrice * t.plannedLots * 100 + fees.brokerage + fees.clearingFee + fees.stampDuty,
    );
  }

  onCapitalChange(raw: number | string | null): void {
    const n = raw === '' || raw === null ? null : Number(raw);
    this.portfolio.setCapital(n !== null && Number.isFinite(n) ? n : null);
  }

  onCashBalanceChange(raw: number | string | null): void {
    const n = raw === '' || raw === null ? null : Number(raw);
    this.portfolio.setCashBalance(n !== null && Number.isFinite(n) ? n : null);
  }

  onTargetStatusChange(code: string, status: TargetStatus): void {
    this.portfolio.setTargetStatus(code, status);
  }

  onNewTargetCodeInput(code: string): void {
    this.newTargetCode.set(code);
    const snap = this.screener?.findByCode(code);
    if (snap) {
      if (snap.name) this.newTargetName.set(snap.name);
      if (snap.price !== null) {
        this.newTargetPrice.set(snap.price);
        this.newTargetLots.set(defaultLotsForPrice(snap.price));
      }
      if (snap.dividend_yield !== null) {
        this.newTargetYieldPct.set(Number((snap.dividend_yield * 100).toFixed(2)));
      }
      if (snap.sector) this.newTargetSector.set(snap.sector);
    } else {
      const known = this.portfolio.lookupName(code);
      if (known) this.newTargetName.set(known);
    }
  }

  saveNewTarget(): void {
    this.errorMsg.set(null);
    const code = normalizeBursaCode(this.newTargetCode());
    const price = this.newTargetPrice() ?? 0;
    const lots = Math.floor(this.newTargetLots() ?? 0);
    if (!code || price <= 0 || lots < 1) {
      this.errorMsg.set('Enter valid Target Code, Ref Price (> 0), and Lots (≥ 1).');
      return;
    }
    const created = this.portfolio.addBuyTarget({
      code,
      name: this.newTargetName().trim() || code,
      refPrice: price,
      plannedLots: lots,
      refYieldPct: this.newTargetYieldPct() ?? 0,
      sector: this.newTargetSector().trim() || 'Other',
    });
    this.newTargetCode.set('');
    this.newTargetName.set('');
    this.newTargetPrice.set(null);
    this.newTargetLots.set(1);
    this.newTargetYieldPct.set(null);
    this.showAddTarget.set(false);
    this.statusMsg.set(`Added ${created.name} (${created.code}) to Buy Order Plan.`);
  }

  loadTargetIntoCalculator(t: BuyTarget): void {
    this.calcCode.set(t.code);
    this.calcName.set(t.name);
    this.calcPrice.set(t.refPrice);
    this.calcLots.set(t.plannedLots);
    this.calcYieldDec.set(t.refYieldPct > 0 ? t.refYieldPct / 100 : null);
    this.statusMsg.set(`Loaded ${t.name} (${t.code}) into Buy Cost Calculator.`);
    this.buyCalcSection?.nativeElement?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  loadWatchIntoCalculator(code: string, name: string): void {
    const snap = this.screener?.findByCode(code);
    const price = snap?.price && snap.price > 0 ? snap.price : 1.0;
    const lots = defaultLotsForPrice(price);
    const yieldDec = snap?.dividend_yield && snap.dividend_yield > 0 ? snap.dividend_yield : null;
    this.calcCode.set(code);
    this.calcName.set(snap?.name || name);
    this.calcPrice.set(price);
    this.calcLots.set(lots);
    this.calcYieldDec.set(yieldDec);
    this.statusMsg.set(
      snap?.price
        ? `Loaded ${snap.name || name} (${code}) snapshot ref RM ${price.toFixed(2)} into Calculator.`
        : `Loaded ${name} (${code}) into Buy Cost Calculator — enter current share price.`,
    );
    this.buyCalcSection?.nativeElement?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  syncHeldPricesFromSnapshot(): void {
    let updated = 0;
    for (const h of this.portfolio.holdings()) {
      const target = this.portfolio.state().targets.find((t) => normalizeBursaCode(t.code) === h.code);
      const snap = this.screener?.findByCode(h.code);
      const refPrice = snap?.price && snap.price > 0 ? snap.price : target?.refPrice;
      if (refPrice && refPrice > 0) {
        this.portfolio.setLatestPrice(h.code, refPrice);
        updated += 1;
      }
    }
    this.statusMsg.set(
      updated > 0
        ? `Updated ${updated} holding price(s) from snapshot reference data (not live).`
        : 'No matching snapshot reference prices found for held stocks.',
    );
  }

  onCalculatorAccountChange(acct: BrokerAccountType): void {
    this.portfolio.setAccountType(acct);
  }

  onRecordBuyFromCalculator(ev: {
    code: string;
    name: string;
    price: number;
    lots: number;
    accountType: BrokerAccountType;
    brokerage: number;
    clearingFee: number;
    stampDuty: number;
  }): void {
    this.editingTxId.set(null);
    this.txSubmittedInvalid.set(false);
    this.txDate.set(this.todayIso());
    this.txType.set('buy');
    this.txCode.set(ev.code);
    this.txName.set(ev.name || this.resolveName(ev.code));
    this.txNameManuallyEdited = false;
    this.txLots.set(ev.lots);
    this.txPrice.set(ev.price);
    this.txBrokerage.set(ev.brokerage);
    this.txClearingFee.set(ev.clearingFee);
    this.txStampDuty.set(ev.stampDuty);
    this.manualFeeOverride.set(true);
    this.portfolio.setAccountType(ev.accountType);
    this.statusMsg.set('Calculator values copied into the Transaction form below.');
    this.txSection?.nativeElement?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  private resolveName(code: string): string {
    return (
      this.portfolio.lookupName(code) ||
      this.screener?.findByCode(code)?.name ||
      ''
    );
  }

  onTxCodeInput(code: string): void {
    this.txCode.set(code);
    if (!this.txNameManuallyEdited || !this.txName().trim()) {
      const known = this.resolveName(code);
      if (known) this.txName.set(known);
    }
  }

  onTxNameInput(name: string): void {
    this.txName.set(name);
    this.txNameManuallyEdited = Boolean(name.trim());
  }

  onTxLotsInput(raw: number | string | null): void {
    const n = raw === '' || raw === null ? null : Number(raw);
    this.txLots.set(n !== null && Number.isFinite(n) ? n : null);
    this.onTxLotsOrPriceChange();
  }

  onTxPriceInput(raw: number | string | null): void {
    const n = raw === '' || raw === null ? null : Number(raw);
    this.txPrice.set(n !== null && Number.isFinite(n) ? n : null);
    this.onTxLotsOrPriceChange();
  }

  onTxFeeInput(field: 'brokerage' | 'clearing' | 'stamp', raw: number | string | null): void {
    const n = raw === '' || raw === null ? null : Number(raw);
    const val = n !== null && Number.isFinite(n) ? n : null;
    if (field === 'brokerage') this.txBrokerage.set(val);
    else if (field === 'clearing') this.txClearingFee.set(val);
    else this.txStampDuty.set(val);
    this.manualFeeOverride.set(true);
  }

  onTxLotsOrPriceChange(): void {
    if (!this.manualFeeOverride()) {
      this.recalculateTxFees();
    }
  }

  recalculateTxFees(): void {
    this.manualFeeOverride.set(false);
    const acct = toBrokerAccountType(this.portfolio.state().settings.accountType);
    const lots = Math.max(1, Math.floor(this.txLots() || 1));
    const price = this.txPrice() || 0;
    const fees = this.portfolio.computeTransactionFees(price, lots, acct);
    this.txBrokerage.set(fees.brokerage);
    this.txClearingFee.set(fees.clearingFee);
    this.txStampDuty.set(fees.stampDuty);
  }

  saveTransaction(): void {
    this.errorMsg.set(null);
    const code = this.txCode().trim();
    const lots = Math.floor(this.txLots() ?? 0);
    const price = this.txPrice() ?? 0;
    if (!code || lots < 1 || price <= 0) {
      this.txSubmittedInvalid.set(true);
      this.errorMsg.set('Enter valid Code, Lots (≥ 1), and Price (> 0).');
      return;
    }
    this.txSubmittedInvalid.set(false);
    const name = this.txName().trim() || this.resolveName(code) || normalizeBursaCode(code);
    const editId = this.editingTxId();

    if (editId) {
      const shares = lots * 100;
      const payload: PortfolioTransaction = {
        id: editId,
        date: this.txDate() || this.todayIso(),
        type: this.txType(),
        code,
        name,
        lots,
        shares,
        price,
        brokerage: this.txBrokerage() ?? 0,
        clearingFee: this.txClearingFee() ?? 0,
        stampDuty: this.txStampDuty() ?? 0,
        total: this.txPreviewTotal(),
        notes: this.txNotes().trim(),
      };
      this.portfolio.updateTransaction(payload);
      this.statusMsg.set(`Updated ${payload.type} ${payload.code} (${payload.shares} shs).`);
    } else {
      const added = this.portfolio.addTransaction({
        date: this.txDate() || this.todayIso(),
        type: this.txType(),
        code,
        name,
        lots,
        price,
        brokerage: this.txBrokerage() ?? 0,
        clearingFee: this.txClearingFee() ?? 0,
        stampDuty: this.txStampDuty() ?? 0,
        notes: this.txNotes().trim(),
      });
      this.statusMsg.set(
        `Recorded ${added.type} ${added.code} (${added.shares} shs · ${this.fmtRm(added.total)}).`,
      );
    }

    this.resetTxForm();
  }

  startEditTx(tx: PortfolioTransaction): void {
    this.editingTxId.set(tx.id);
    this.txSubmittedInvalid.set(false);
    this.txDate.set(tx.date);
    this.txType.set(tx.type);
    this.txCode.set(tx.code);
    this.txName.set(tx.name);
    this.txNameManuallyEdited = true;
    this.txLots.set(tx.lots);
    this.txPrice.set(tx.price);
    this.txBrokerage.set(tx.brokerage);
    this.txClearingFee.set(tx.clearingFee);
    this.txStampDuty.set(tx.stampDuty);
    this.txNotes.set(tx.notes);
    this.manualFeeOverride.set(true);
    this.txSection?.nativeElement?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  resetTxForm(): void {
    this.editingTxId.set(null);
    this.txSubmittedInvalid.set(false);
    this.txDate.set(this.todayIso());
    this.txType.set('buy');
    this.txCode.set('');
    this.txName.set('');
    this.txNameManuallyEdited = false;
    this.txLots.set(1);
    this.txPrice.set(4.67);
    this.txNotes.set('');
    this.recalculateTxFees();
  }

  deleteTx(id: string): void {
    this.portfolio.deleteTransaction(id);
    this.confirmDeleteTxId.set(null);
    this.statusMsg.set('Transaction deleted.');
  }

  onDivCodeInput(code: string): void {
    this.divCode.set(code);
    const known = this.resolveName(code);
    if (known) this.divName.set(known);
  }

  onDivAmountInput(raw: number | string | null): void {
    const n = raw === '' || raw === null ? null : Number(raw);
    this.divAmount.set(n !== null && Number.isFinite(n) ? n : null);
  }

  prefillDivForHolding(code: string, name: string): void {
    this.divDate.set(this.todayIso());
    this.divCode.set(code);
    this.divName.set(name);
    this.divSubmittedInvalid.set(false);
    this.divSection?.nativeElement?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    this.divAmountInput?.nativeElement?.focus?.();
  }

  saveDividend(): void {
    this.errorMsg.set(null);
    const code = this.divCode().trim();
    const amount = this.divAmount() ?? 0;
    if (!code || amount <= 0) {
      this.divSubmittedInvalid.set(true);
      this.errorMsg.set('Enter valid Dividend Code and Amount (> 0).');
      return;
    }
    this.divSubmittedInvalid.set(false);
    const name = this.divName().trim() || this.resolveName(code) || normalizeBursaCode(code);
    const added = this.portfolio.addDividend({
      date: this.divDate() || this.todayIso(),
      code,
      name,
      amount,
      notes: this.divNotes().trim(),
    });
    this.divAmount.set(null);
    this.divNotes.set('');
    this.statusMsg.set(`Recorded ${this.fmtRm(added.amount)} dividend for ${added.code}.`);
  }

  deleteDiv(id: string): void {
    this.portfolio.deleteDividend(id);
    this.confirmDeleteDivId.set(null);
    this.statusMsg.set('Dividend deleted.');
  }

  onLatestPriceChange(code: string, raw: number | string | null): void {
    const n = raw === '' || raw === null ? null : Number(raw);
    this.portfolio.setLatestPrice(code, n);
  }

  exportTxCsv(): void {
    const rows = this.portfolio.transactionsSorted();
    if (rows.length === 0) return;
    const headers = [
      'date',
      'type',
      'code',
      'name',
      'lots',
      'shares',
      'price',
      'brokerage',
      'clearingFee',
      'stampDuty',
      'total',
      'notes',
    ];
    const esc = (v: unknown): string => {
      const s = v === null || v === undefined ? '' : String(v);
      return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      headers.join(','),
      ...rows.map((r) => headers.map((h) => esc(r[h as keyof PortfolioTransaction])).join(',')),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `portfolio-transactions-${this.todayIso()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.statusMsg.set(`Exported portfolio-transactions-${this.todayIso()}.csv`);
  }

  exportBackup(): void {
    const json = this.portfolio.exportBackupJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `portfolio-backup-${this.todayIso()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.statusMsg.set(`Exported portfolio-backup-${this.todayIso()}.json`);
  }

  onImportFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        this.portfolio.importBackupJson(String(reader.result ?? ''));
        this.errorMsg.set(null);
        this.statusMsg.set(`Imported backup from ${file.name}.`);
      } catch (e) {
        this.errorMsg.set(`Import failed: ${e instanceof Error ? e.message : 'Invalid JSON'}`);
      } finally {
        input.value = '';
      }
    };
    reader.readAsText(file);
  }

  resetPortfolio(): void {
    this.portfolio.clearAll();
    this.confirmReset.set(false);
    this.statusMsg.set('Portfolio reset to initial empty state (pending targets restored).');
  }

  fmtRm(v: number | null | undefined, decimals = 2): string {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    const sign = v < 0 ? '-' : '';
    const abs = Math.abs(v);
    return `${sign}RM ${abs.toLocaleString('en-MY', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })}`;
  }

  fmtPct(v: number | null | undefined): string {
    return v !== null && v !== undefined && Number.isFinite(v) ? `${v.toFixed(2)}%` : '—';
  }

  private todayIso(): string {
    return new Date().toISOString().slice(0, 10);
  }
}

