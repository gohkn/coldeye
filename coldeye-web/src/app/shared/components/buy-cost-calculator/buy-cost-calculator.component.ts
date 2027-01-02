import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  ACCOUNT_OPTIONS,
  BrokerAccountType,
  MPLUS_FEE_AS_OF,
  calculateBuyCost,
  defaultLotsForPrice,
} from '../../../core/utils/buy-cost.util';

const STORAGE_KEY = 'coldeye_broker_account_type';

@Component({
  selector: 'app-buy-cost-calculator',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="score-section" aria-label="Buy Cost Calculator">
      <h2 class="section-heading mono-label">
        Buy Cost Calculator · 买入交易成本 (M+ Global)
      </h2>

      <div class="buy-calc-card">
        <div class="calc-inputs">
          <div class="field">
            <label for="calc-price-input" class="field__label">Buy Price 买入价 (RM)</label>
            <input
              id="calc-price-input"
              type="number"
              min="0.01"
              step="0.01"
              class="input tabular"
              [ngModel]="calcPrice()"
              (ngModelChange)="onPriceChange($event)"
            />
          </div>

          <div class="field">
            <label for="calc-lots-input" class="field__label">
              Lots 手数 (1 lot = 100 shs)
            </label>
            <div class="stepper-row">
              <button
                type="button"
                class="stepper-btn"
                aria-label="Decrease lots"
                [disabled]="(calcLots() ?? 1) <= 1"
                (click)="stepLots(-1)"
              >
                −
              </button>
              <input
                id="calc-lots-input"
                type="number"
                min="1"
                step="1"
                class="input tabular"
                [ngModel]="calcLots()"
                (ngModelChange)="onLotsChange($event)"
              />
              <button
                type="button"
                class="stepper-btn"
                aria-label="Increase lots"
                (click)="stepLots(1)"
              >
                +
              </button>
            </div>
          </div>

          <div class="field">
            <label for="calc-account-select" class="field__label">Account Type 户口类型</label>
            <select
              id="calc-account-select"
              class="input"
              [ngModel]="accountType()"
              (ngModelChange)="setAccountType($event)"
            >
              @for (opt of accountOptions; track opt.id) {
                <option [value]="opt.id">{{ opt.label }} — {{ opt.shortDesc }}</option>
              }
            </select>
          </div>

          <div class="field">
            <label for="calc-yield-input" class="field__label">Dividend Yield 周息率 (% · opt)</label>
            <input
              id="calc-yield-input"
              type="number"
              min="0"
              max="50"
              step="0.01"
              class="input tabular"
              placeholder="Optional"
              [ngModel]="calcYieldPct()"
              (ngModelChange)="onYieldChange($event)"
            />
          </div>
        </div>

        @if (accountType() === 'offline') {
          <div class="alert" role="status">
            <strong>Warning (Offline rate):</strong> Remisier-assisted trades charge 0.60% (≤ RM100k) with a <strong>RM40 minimum</strong>. Use Online Cash Upfront (RM8 min) unless broker support is required.
          </div>
        }

        @if (sector === 'Real Estate') {
          <div class="sector-caveat">
            <strong>REIT fee note:</strong> Ordinary share rules shown below; Bursa REITs may also incur a RM200 stamp cap &amp; 8% SST on brokerage/clearing (effective 1 Oct 2025).
          </div>
        }

        @let res = breakdown();
        <div class="calc-outputs">
          <div class="calc-box">
            <span class="val-label">Contract 合约价值 ({{ res.shares.toLocaleString() }} shs)</span>
            <strong class="tabular">{{ res.valid ? fmtRm(res.contractValue) : '—' }}</strong>
          </div>

          <div class="calc-box">
            <span class="val-label">
              Brokerage 佣金 {{ res.minimumFeeApplied ? '(min)' : '(' + (res.brokerageRate * 100).toFixed(2) + '%)' }}
            </span>
            <strong class="tabular">{{ res.valid ? fmtRm(res.brokerage) : '—' }}</strong>
          </div>

          <div class="calc-box">
            <span class="val-label">Clearing 清算费 (0.03%)</span>
            <strong class="tabular">{{ res.valid ? fmtRm(res.clearingFee) : '—' }}</strong>
          </div>

          <div class="calc-box">
            <span class="val-label">Stamp Duty 印花税</span>
            <strong class="tabular">{{ res.valid ? fmtRm(res.stampDuty) : '—' }}</strong>
          </div>

          <div class="calc-box">
            <span class="val-label">Total Fees 总费用 ({{ res.valid ? res.feePct.toFixed(2) + '%' : '—' }})</span>
            <strong class="tabular">{{ res.valid ? fmtRm(res.totalFees) : '—' }}</strong>
          </div>

          <div class="calc-box calc-box--headline">
            <span class="val-label">Total Cost 总成本</span>
            <strong class="tabular">{{ res.valid ? fmtRm(res.totalCost) : '—' }}</strong>
          </div>

          <div class="calc-box">
            <span class="val-label">Break-Even 回本价 (ex / incl sell)</span>
            <strong class="tabular">
              {{ res.valid ? fmtRm(res.breakEvenPrice) + ' / ' + fmtRm(res.breakEvenInclSell) : '—' }}
            </strong>
          </div>

          <div class="calc-box">
            <span class="val-label">Round-Trip Fees 来回约计</span>
            <strong class="tabular">{{ res.valid ? '~' + fmtRm(res.roundTripFees) : '—' }}</strong>
          </div>

          <div class="calc-box">
            <span class="val-label">Yr-1 Div &amp; Fee/Div 股息占比</span>
            <strong class="tabular">
              @if (res.valid && res.annualDividend !== null && res.feesVsDividendPct !== null) {
                ~{{ fmtRm(res.annualDividend) }} ({{ res.feesVsDividendPct.toFixed(0) }}%)
              } @else {
                —
              }
            </strong>
          </div>

          <div class="calc-box">
            <span class="val-label">Net Yr-1 Div 扣费首年净息</span>
            <strong class="tabular">
              @if (res.valid && res.netYear1Dividend !== null && res.netYear1YieldPct !== null) {
                {{ fmtRm(res.netYear1Dividend) }} ({{ res.netYear1YieldPct.toFixed(2) }}%)
              } @else {
                —
              }
            </strong>
          </div>

          <div class="calc-box">
            <span class="val-label">Fee Recovery 股息抵扣费用</span>
            <strong class="tabular">
              @if (res.valid && res.feePaybackMonths !== null && res.roundTripPaybackYears !== null) {
                {{ fmtDuration(res.feePaybackMonths) }} buy / {{ fmtDuration(res.roundTripPaybackYears * 12) }} RT
              } @else {
                —
              }
            </strong>
          </div>

          <div class="calc-box">
            <span class="val-label">Cost Payback 股息全额回本</span>
            <strong class="tabular">
              @if (res.valid && res.costPaybackYears !== null) {
                {{ res.costPaybackYears.toFixed(1) }} yrs
              } @else {
                —
              }
            </strong>
          </div>
        </div>

        <div
          role="status"
          class="calc-verdict"
          [class.calc-verdict--high]="res.verdictLevel === 'high'"
          [class.calc-verdict--acceptable]="res.verdictLevel === 'acceptable'"
          [class.calc-verdict--low]="res.verdictLevel === 'low'"
          [class.calc-verdict--empty]="res.verdictLevel === 'empty'"
        >
          {{ res.verdictText }}
          @if (res.valid && res.feePaybackMonths !== null && res.netYear1YieldPct !== null) {
            <span class="val-source">
              · Buy fees absorb {{ fmtDuration(res.feePaybackMonths) }} of dividends (Yr-1 net yield {{ res.netYear1YieldPct.toFixed(2) }}%).
            </span>
          } @else if (res.valid && res.contractValue < 800 && accountType() === 'cash_upfront') {
            <span class="val-source"> · Under RM800, RM8 minimum commission lifts fee drag sharply.</span>
          }
        </div>

        @if (showRecordButton) {
          <div class="lookup-form">
            <button
              type="button"
              class="btn btn--primary"
              [disabled]="!res.valid"
              (click)="emitRecordBuy()"
            >
              Record this buy 记录此买入
            </button>
          </div>
        }

        <p class="calc-footnote">
          Fees per M+ Global published schedule as of {{ feeAsOf }}; confirm in app before trading.
          Sell side charges apply again. Ordinary shares brokerage/clearing are SST-exempt; REITs, ETFs &amp; warrants may attract 8% SST from 1 Oct 2025 (out of scope for v1).
          Educational only, not investment advice.
        </p>
      </div>
    </section>
  `,
})
export class BuyCostCalculatorComponent implements OnChanges {
  @Input() price: number | null = null;
  @Input() dividendYield: number | null = null;
  @Input() sector: string | null = null;
  @Input() defaultLots: number | null = null;
  @Input() stockCode: string | null = null;
  @Input() stockName: string | null = null;
  @Input() showRecordButton = false;

  @Output() recordBuy = new EventEmitter<{
    code: string;
    name: string;
    price: number;
    lots: number;
    accountType: BrokerAccountType;
    brokerage: number;
    clearingFee: number;
    stampDuty: number;
  }>();
  @Output() accountTypeChange = new EventEmitter<BrokerAccountType>();

  readonly accountOptions = ACCOUNT_OPTIONS;
  readonly feeAsOf = MPLUS_FEE_AS_OF;

  readonly accountType = signal<BrokerAccountType>(this.loadAccountType());
  readonly calcPrice = signal<number | null>(null);
  readonly calcLots = signal<number | null>(1);
  readonly calcYieldPct = signal<number | null>(null);

  readonly breakdown = computed(() =>
    calculateBuyCost({
      price: this.calcPrice(),
      lots: this.calcLots(),
      accountType: this.accountType(),
      dividendYieldPct: this.calcYieldPct(),
    }),
  );

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['price'] || changes['dividendYield'] || changes['defaultLots'] || changes['stockCode']) {
      this.calcPrice.set(
        this.price !== null && Number.isFinite(this.price) && this.price > 0
          ? Number(this.price.toFixed(2))
          : null,
      );
      const lots =
        this.defaultLots !== null && Number.isFinite(this.defaultLots) && this.defaultLots >= 1
          ? Math.floor(this.defaultLots)
          : defaultLotsForPrice(this.price);
      this.calcLots.set(lots);
      this.calcYieldPct.set(
        this.dividendYield !== null && Number.isFinite(this.dividendYield) && this.dividendYield > 0
          ? Number((this.dividendYield * 100).toFixed(2))
          : null,
      );
    }
  }

  emitRecordBuy(): void {
    const res = this.breakdown();
    const p = this.calcPrice();
    const l = this.calcLots();
    if (!res.valid || p === null || l === null) return;
    const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    this.recordBuy.emit({
      code: this.stockCode ?? '',
      name: this.stockName ?? '',
      price: p,
      lots: Math.max(1, Math.floor(l)),
      accountType: this.accountType(),
      brokerage: round2(res.brokerage),
      clearingFee: round2(res.clearingFee),
      stampDuty: round2(res.stampDuty),
    });
  }

  onPriceChange(val: number | string | null): void {
    const n = val === '' || val === null ? null : Number(val);
    this.calcPrice.set(n !== null && Number.isFinite(n) ? n : null);
  }

  onLotsChange(val: number | string | null): void {
    const n = val === '' || val === null ? null : Number(val);
    this.calcLots.set(n !== null && Number.isFinite(n) ? Math.floor(n) : null);
  }

  onYieldChange(val: number | string | null): void {
    const n = val === '' || val === null ? null : Number(val);
    this.calcYieldPct.set(n !== null && Number.isFinite(n) ? n : null);
  }

  stepLots(delta: number): void {
    const cur = this.calcLots() ?? 1;
    this.calcLots.set(Math.max(1, cur + delta));
  }

  setAccountType(next: BrokerAccountType): void {
    if (next !== 'cash_upfront' && next !== 'collateralised' && next !== 'offline') return;
    this.accountType.set(next);
    this.accountTypeChange.emit(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors in private/restricted modes
    }
  }

  private loadAccountType(): BrokerAccountType {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'cash_upfront' || saved === 'collateralised' || saved === 'offline') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'cash_upfront';
  }

  fmtDuration(months: number): string {
    if (!Number.isFinite(months) || months < 0) return '—';
    if (months >= 24) return `${(months / 12).toFixed(1)} yrs`;
    return `${months.toFixed(1)} mos`;
  }

  fmtRm(val: number): string {
    if (!Number.isFinite(val)) return '—';
    const sign = val < 0 ? '-' : '';
    const abs = Math.abs(val);
    return `${sign}RM ${abs.toLocaleString('en-MY', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
}
