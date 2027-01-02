import { Component, ElementRef, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  PORTFOLIO_RULES,
  PortfolioService,
  WATCH_ONLY_STOCKS,
  round2,
  toBrokerAccountType,
} from '../../core/services/portfolio.service';
import {
  BuyTarget,
  PortfolioTransaction,
  TargetStatus,
  TransactionType,
} from '../../core/models/portfolio.models';
import { BrokerAccountType } from '../../core/utils/buy-cost.util';
import { BuyCostCalculatorComponent } from '../../shared/components/buy-cost-calculator/buy-cost-calculator.component';

const ALLOC_COLORS = ['#0891b2', '#15803d', '#d97706', '#6d28d9', '#be123c', '#0f766e'];

@Component({
  selector: 'app-portfolio',
  standalone: true,
  imports: [FormsModule, BuyCostCalculatorComponent],
  templateUrl: './portfolio.component.html',
  styleUrl: './portfolio.component.scss',
})
export class PortfolioComponent {
  readonly portfolio = inject(PortfolioService);
  readonly rules = PORTFOLIO_RULES;
  readonly watchOnly = WATCH_ONLY_STOCKS;

  @ViewChild('txSection') txSection?: ElementRef<HTMLElement>;

  readonly statusMsg = signal<string | null>(null);
  readonly errorMsg = signal<string | null>(null);
  readonly confirmReset = signal<boolean>(false);
  readonly confirmDeleteTxId = signal<string | null>(null);
  readonly confirmDeleteDivId = signal<string | null>(null);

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
  readonly txLots = signal<number>(1);
  readonly txPrice = signal<number>(4.67);
  readonly txBrokerage = signal<number>(8.0);
  readonly txClearingFee = signal<number>(0.14);
  readonly txStampDuty = signal<number>(1.0);
  readonly txNotes = signal<string>('');
  readonly manualFeeOverride = signal<boolean>(false);

  // Dividend Form state (§2.5)
  readonly divDate = signal<string>(this.todayIso());
  readonly divCode = signal<string>('1295');
  readonly divName = signal<string>('Public Bank');
  readonly divAmount = signal<number | null>(null);
  readonly divNotes = signal<string>('');

  readonly txPreviewTotal = computed(() => {
    const shares = Math.max(0, Math.floor(this.txLots() || 0)) * 100;
    const contract = (this.txPrice() || 0) * shares;
    const fees = round2((this.txBrokerage() || 0) + (this.txClearingFee() || 0) + (this.txStampDuty() || 0));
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

  targetEstCost(t: BuyTarget): number {
    const fees = this.portfolio.computeTransactionFees(t.refPrice, t.plannedLots);
    return round2(t.refPrice * t.plannedLots * 100 + fees.brokerage + fees.clearingFee + fees.stampDuty);
  }

  onCashBalanceChange(raw: number | string | null): void {
    const n = raw === '' || raw === null ? null : Number(raw);
    this.portfolio.setCashBalance(n !== null && Number.isFinite(n) ? n : null);
  }

  onTargetStatusChange(code: string, status: TargetStatus): void {
    this.portfolio.setTargetStatus(code, status);
  }

  loadTargetIntoCalculator(t: BuyTarget): void {
    this.calcCode.set(t.code);
    this.calcName.set(t.name);
    this.calcPrice.set(t.refPrice);
    this.calcLots.set(t.plannedLots);
    this.calcYieldDec.set(t.refYieldPct / 100);
  }

  loadWatchIntoCalculator(code: string, name: string): void {
    this.calcCode.set(code);
    this.calcName.set(name);
    this.calcPrice.set(1.0);
    this.calcLots.set(10);
    this.calcYieldDec.set(null);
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
    this.txDate.set(this.todayIso());
    this.txType.set('buy');
    this.txCode.set(ev.code);
    this.txName.set(ev.name || this.portfolio.lookupName(ev.code));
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

  onTxCodeInput(code: string): void {
    this.txCode.set(code);
    const known = this.portfolio.lookupName(code);
    if (known && !this.txName().trim()) {
      this.txName.set(known);
    }
  }

  onTxLotsOrPriceChange(): void {
    if (!this.manualFeeOverride()) {
      this.recalculateTxFees();
    }
  }

  recalculateTxFees(): void {
    this.manualFeeOverride.set(false);
    const acct = toBrokerAccountType(this.portfolio.state().settings.accountType);
    const fees = this.portfolio.computeTransactionFees(this.txPrice() || 0, this.txLots() || 1, acct);
    this.txBrokerage.set(fees.brokerage);
    this.txClearingFee.set(fees.clearingFee);
    this.txStampDuty.set(fees.stampDuty);
  }

  saveTransaction(): void {
    this.errorMsg.set(null);
    const code = this.txCode().trim();
    const lots = Math.floor(this.txLots() || 0);
    const price = this.txPrice() || 0;
    if (!code || lots < 1 || price <= 0) {
      this.errorMsg.set('Enter valid Code, Lots (≥ 1), and Price (> 0).');
      return;
    }
    const name = this.txName().trim() || this.portfolio.lookupName(code) || code.toUpperCase();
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
        brokerage: this.txBrokerage() || 0,
        clearingFee: this.txClearingFee() || 0,
        stampDuty: this.txStampDuty() || 0,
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
        brokerage: this.txBrokerage() || 0,
        clearingFee: this.txClearingFee() || 0,
        stampDuty: this.txStampDuty() || 0,
        notes: this.txNotes().trim(),
      });
      this.statusMsg.set(`Recorded ${added.type} ${added.code} (${added.shares} shs · ${this.fmtRm(added.total)}).`);
    }

    this.resetTxForm();
  }

  startEditTx(tx: PortfolioTransaction): void {
    this.editingTxId.set(tx.id);
    this.txDate.set(tx.date);
    this.txType.set(tx.type);
    this.txCode.set(tx.code);
    this.txName.set(tx.name);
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
    this.txDate.set(this.todayIso());
    this.txType.set('buy');
    this.txCode.set('');
    this.txName.set('');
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
    const known = this.portfolio.lookupName(code);
    if (known) this.divName.set(known);
  }

  prefillDivForHolding(code: string, name: string): void {
    this.divDate.set(this.todayIso());
    this.divCode.set(code);
    this.divName.set(name);
  }

  saveDividend(): void {
    this.errorMsg.set(null);
    const code = this.divCode().trim();
    const amount = this.divAmount() || 0;
    if (!code || amount <= 0) {
      this.errorMsg.set('Enter valid Dividend Code and Amount (> 0).');
      return;
    }
    const name = this.divName().trim() || this.portfolio.lookupName(code) || code.toUpperCase();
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
