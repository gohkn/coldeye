import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { PricePoint, StockMetrics } from '../../../core/models/screener.models';
import { PortfolioService, normalizeBursaCode } from '../../../core/services/portfolio.service';
import { ScreenerService } from '../../../core/services/screener.service';
import { BrokerAccountType, defaultLotsForPrice } from '../../../core/utils/buy-cost.util';
import { handleDialogBackdropClick, handleDialogCancel } from '../../../core/utils/dialog.util';
import {
  formatCompactMoney,
  formatPct,
  renderStars,
  valuationStatusOf,
} from '../../../core/utils/formatters.util';
import {
  marginalNoteForDe,
  marginalNoteForPNta,
  marginalNoteForPayout,
  marginalNoteForPer,
  marginalNoteForRoe,
  marginalNoteForYield,
} from '../../../core/utils/marginal.util';
import { BuyCostCalculatorComponent } from '../buy-cost-calculator/buy-cost-calculator.component';


@Component({
  selector: 'app-stock-modal',
  standalone: true,
  imports: [BuyCostCalculatorComponent, RouterLink],
  template: `
    <dialog
      #dialogEl
      class="scorecard-dialog"
      closedby="any"
      (close)="onNativeClose()"
      (cancel)="onCancel($event)"
      (click)="onBackdropClick($event)"
      aria-labelledby="modal-stock-title"
    >
      @if (stock) {
        <div class="dialog-panel">
          <div class="dialog-header">
            <div>
              <span class="mono-label">
                {{ stock.ticker }} · {{ stock.sector || 'Bursa Malaysia' }}
                @if (stock.data_period) {
                  · {{ stock.data_period }}
                }
              </span>
              <h1 id="modal-stock-title" class="dialog-title">
                {{ stock.name || stock.ticker }}
              </h1>
            </div>
            <button
              type="button"
              class="close-btn"
              (click)="close()"
              aria-label="Close stock scorecard"
            >
              ✕
            </button>
          </div>

          <div class="dialog-badges">
            <span class="badge" [class.badge--green]="stock.stars >= 4" [class.badge--orange]="stock.stars < 4">
              {{ renderStars(stock.stars) }} ({{ stock.stars }}/5 Stars)
            </span>
            <span
              class="badge"
              [class.badge--cyan]="valuationLabel(stock) === 'PASS'"
              [class.badge--orange]="valuationLabel(stock) === 'INSUFFICIENT DATA'"
              [class.badge--pink]="valuationLabel(stock) === 'FAIL'"
            >
              Valuation: {{ valuationLabel(stock) }}
            </span>
            @if (stock.price !== null) {
              <span class="tech-tag tabular">RM {{ stock.price.toFixed(2) }}</span>
            }
            @if (stock.market_cap !== null) {
              <span class="tech-tag tabular">MCap {{ formatMoney(stock.market_cap) }}</span>
            }
            @if (stock.data_sufficient === false) {
              <span class="badge badge--orange">Incomplete Data</span>
            }
            <a
              [routerLink]="['/news']"
              [queryParams]="{ ticker: cleanCode(stock.ticker) }"
              class="btn btn--secondary btn--sm"
              (click)="close()"
            >
              News &amp; Filings ↗
            </a>
          </div>

          @if (stock.notes) {
            <p class="modal-note">{{ stock.notes }}</p>
          }

          @if (stock.sector === 'Real Estate') {
            <div class="sector-caveat">
              <strong>REIT Lens:</strong> ROE is distorted by property revaluations &amp; trust structure. Cross-check DPU stability, P/NAV discount, gearing limit, and WALE / occupancy.
            </div>
          } @else if (stock.sector === 'Financial Services') {
            <div class="sector-caveat">
              <strong>Bank Lens:</strong> FCF &gt; 0 is exempt (deposit/loan timing); D/E excludes customer deposits. Cross-check CET1 ratio, NPL/gross impaired loans, &amp; loan-to-deposit ratio.
              @if (justifiedPB(stock); as jpb) {
                <span> · Justified P/B (at 8.5% CoE, 3% g): <strong class="tabular">{{ jpb.toFixed(2) }}x</strong> vs P/NTA {{ stock.price_to_nta !== null && stock.price_to_nta !== undefined ? stock.price_to_nta.toFixed(2) + 'x' : '—' }}</span>
              }
            </div>
          } @else if (stock.sector === 'Energy' || stock.sector === 'Basic Materials' || stock.sector === 'Industrials') {
            <div class="sector-caveat">
              <strong>Cyclical Lens:</strong> Compare trailing PER against multi-year cycle-average EPS before treating low PER as cheap.
            </div>
          }

          @if (stock.basis_notes?.length) {
            <div class="sector-caveat" role="status">
              <strong>Basis Note (5–10pp):</strong> {{ stock.basis_notes!.join(' · ') }}
            </div>
          }

          @if (stock.data_warnings?.length) {
            <div class="alert" role="status">
              <strong>Data check:</strong> {{ stock.data_warnings!.join(' · ') }}
            </div>
          }

          <div class="modal-actions">
            <button
              type="button"
              class="btn btn--secondary"
              (click)="toggleWatchlist.emit(stock.ticker)"
            >
              {{ inWatchlist ? '★ Saved in Watchlist' : '☆ Save to Watchlist' }}
            </button>
            <button
              type="button"
              class="btn btn--secondary"
              (click)="toggleCompare.emit(stock.ticker)"
            >
              {{ inCompare ? '✓ Selected for Compare' : '+ Add to Compare' }}
            </button>
            @if (portfolio) {
              <button
                type="button"
                class="btn btn--secondary"
                (click)="toggleBuyPlan(stock)"
              >
                {{ inBuyPlan(stock.ticker) ? '✓ In Buy Plan 已在买入计划' : '+ Add to Buy Plan 加入买入计划' }}
              </button>
            }
          </div>

          @if (priceStats(); as ps) {
            <section class="score-section">
              <div class="price-head">
                <h2 class="section-heading mono-label">1-Year Price Trend (52W Range)</h2>
                <span class="mono-label tabular">
                  52W: RM {{ ps.low.toFixed(2) }} – RM {{ ps.high.toFixed(2) }} ·
                  Pos {{ ps.rangePosPct.toFixed(0) }}% ·
                  {{ ps.drawdownPct <= 0 ? ps.drawdownPct.toFixed(1) + '% vs High' : 'At 52W High' }}
                  @if (ps.return1yPct !== null) {
                    · 1Y {{ ps.return1yPct >= 0 ? '+' : '' }}{{ ps.return1yPct.toFixed(1) }}%
                  }
                </span>
              </div>
              <div class="price-chart-wrap">
                <svg viewBox="0 0 540 130" class="price-svg" role="img" aria-label="1-year weekly stock price chart">
                  <polygon [attr.points]="ps.areaPoints" class="price-area" />
                  <polyline [attr.points]="ps.linePoints" class="price-line" />
                  @for (pt of ps.dots; track pt.date) {
                    <circle
                      [attr.cx]="pt.x"
                      [attr.cy]="pt.y"
                      r="3"
                      class="price-dot"
                      (mouseenter)="hoveredPoint.set(pt)"
                      (mouseleave)="hoveredPoint.set(null)"
                    />
                  }
                </svg>
                @if (hoveredPoint(); as hp) {
                  <div class="price-tooltip tabular">
                    <span>{{ hp.date }}</span>
                    <strong>RM {{ hp.close.toFixed(2) }}</strong>
                  </div>
                }
              </div>
            </section>
          }

          <section class="score-section radar-section">
            <h2 class="section-heading mono-label">Five-Star Visual Profile</h2>
            <svg viewBox="0 0 260 210" class="radar-svg" role="img" aria-label="Five-star criteria radar chart">
              <polygon points="130,30 215,92 183,188 77,188 45,92" class="radar-ring" />
              <polygon points="130,68 176,102 158,154 102,154 84,102" class="radar-ring" />
              <polygon [attr.points]="radarPoints(stock)" class="radar-shape" />
              <text x="130" y="18" text-anchor="middle" class="radar-label">Mgmt (ROE)</text>
              <text x="224" y="95" text-anchor="start" class="radar-label">Growth</text>
              <text x="192" y="203" text-anchor="middle" class="radar-label">Stability</text>
              <text x="68" y="203" text-anchor="middle" class="radar-label">Strength</text>
              <text x="36" y="95" text-anchor="end" class="radar-label">Scale</text>
            </svg>
          </section>

          <section class="score-section">
            <h2 class="section-heading mono-label">Five-Star Criteria (五星级标准)</h2>
            <ul class="criteria-list">
              <li class="criteria-item" [class.is-pass]="stock.star1_management">
                <span class="criteria-icon">{{ stock.star1_management ? '✓' : '✗' }}</span>
                <div>
                  <strong>⭐ 1. Excellent Management (卓越管理)</strong>
                  <p>
                    ROE ≥ 10% · Actual: <span class="tabular">{{ formatPct(stock.roe) }}</span>
                    @if (marginalRoe(stock); as note) {
                      <span class="marginal-flag" [title]="note">~</span>
                    }
                  </p>
                </div>
              </li>
              <li class="criteria-item" [class.is-pass]="stock.star2_growth">
                <span class="criteria-icon">{{ stock.star2_growth ? '✓' : '✗' }}</span>
                <div>
                  <strong>⭐ 2. Growing Business (成长业务)</strong>
                  <p>
                    Rev CAGR ≥ 3% (<span class="tabular">{{ formatPct(stock.revenue_cagr) }}</span>) &amp;
                    EPS CAGR ≥ 5% (<span class="tabular">{{ formatPct(stock.eps_cagr) }}</span>)
                  </p>
                </div>
              </li>
              <li class="criteria-item" [class.is-pass]="stock.star3_stability">
                <span class="criteria-icon">{{ stock.star3_stability ? '✓' : '✗' }}</span>
                <div>
                  <strong>⭐ 3. Earnings Stability (盈利稳定)</strong>
                  <p>Profitable in ≥ 4 yrs (available window) · Actual: <span class="tabular">{{ stock.profitable_years }} yrs</span></p>
                </div>
              </li>
              <li class="criteria-item" [class.is-pass]="stock.star4_financial_strength">
                <span class="criteria-icon">{{ stock.star4_financial_strength ? '✓' : '✗' }}</span>
                <div>
                  <strong>⭐ 4. Financial Strength (财务稳健)</strong>
                  <p>
                    D/E (borrowings/equity) ≤ 1.0 (<span class="tabular">{{ stock.debt_to_equity !== null ? stock.debt_to_equity.toFixed(2) : '—' }}</span>)
                    @if (marginalDe(stock); as note) {
                      <span class="marginal-flag" [title]="note">~</span>
                    }
                    ·
                    @if (stock.sector === 'Financial Services') {
                      <span>FCF: N/A (Financial Services; inspect CET1, NPL &amp; LDR)</span>
                    } @else if (stock.sector === 'Real Estate') {
                      <span>FCF: N/A (REIT; inspect DPU growth, gearing &amp; occupancy)</span>
                    } @else {
                      <span>FCF &gt; 0 (<span class="tabular">{{ formatMoney(stock.free_cash_flow) }}</span>)</span>
                    }
                  </p>
                </div>
              </li>
              <li class="criteria-item" [class.is-pass]="stock.star5_scale">
                <span class="criteria-icon">{{ stock.star5_scale ? '✓' : '✗' }}</span>
                <div>
                  <strong>⭐ 5. Enduring Demand / Scale (规模)</strong>
                  <p>Market Cap ≥ RM 1B · Actual: <span class="tabular">{{ formatMoney(stock.market_cap) }}</span></p>
                </div>
              </li>
            </ul>
          </section>

          <section class="score-section">
            <h2 class="section-heading mono-label">Valuation Rules (估值准则)</h2>
            <div class="val-grid">
              <div class="val-box">
                <span class="val-label">PER (本益比 ≤ 15)</span>
                <strong class="tabular">
                  {{ stock.per !== null ? stock.per.toFixed(2) + 'x' : '—' }}
                  @if (marginalPer(stock); as note) {
                    <span class="marginal-flag" [title]="note">~</span>
                  }
                </strong>
                @if (cleanPerSource(stock); as psrc) {
                  <span class="val-source">{{ psrc }}</span>
                }
              </div>
              <div class="val-box">
                <span class="val-label">Dividend Yield (周息率 4–15%)</span>
                <strong class="tabular">
                  {{ formatPct(stock.dividend_yield) }}
                  @if (marginalYield(stock); as note) {
                    <span class="marginal-flag" [title]="note">~</span>
                  }
                </strong>
                <span class="val-source">Trailing TTM dividend yield</span>
              </div>
              <div class="val-box">
                <span class="val-label">Payout Ratio (40–80%)</span>
                <strong class="tabular">
                  {{ formatPct(stock.payout_ratio) }}
                  @if (marginalPayout(stock); as note) {
                    <span class="marginal-flag" [title]="note">~</span>
                  }
                </strong>
                @if (impliedPayoutPct(stock); as imp) {
                  <span class="val-source tabular">Yield×PER implied: {{ imp.toFixed(1) }}%</span>
                } @else if (cleanPayoutSource(stock); as prsrc) {
                  <span class="val-source">{{ prsrc }}</span>
                }
              </div>
              <div class="val-box">
                <span class="val-label">Price / NTA (≤ 2.5x)</span>
                <strong class="tabular">
                  {{ stock.price_to_nta !== null && stock.price_to_nta !== undefined ? stock.price_to_nta.toFixed(2) + 'x' : '—' }}
                  @if (marginalPNta(stock); as note) {
                    <span class="marginal-flag" [title]="note">~</span>
                  }
                </strong>
                @if (stock.nta_per_share) {
                  <span class="val-source tabular">NTA/sh: RM {{ stock.nta_per_share.toFixed(2) }}</span>
                }
              </div>
              <div class="val-box">
                <span class="val-label">Dividend Streak (Uninterrupted)</span>
                <strong class="tabular">
                  {{ stock.dividend_streak_years !== null && stock.dividend_streak_years !== undefined ? stock.dividend_streak_years + ' yrs' : '—' }}
                </strong>
                @if (stock.dividend_streak_years !== null && stock.dividend_streak_years !== undefined && stock.dividend_streak_years >= 5) {
                  <span class="val-source">Passes ≥5y continuity check</span>
                }
              </div>
              <div class="val-box">
                <span class="val-label">5Y DPS CAGR</span>
                <strong class="tabular">{{ formatPct(stock.dps_cagr_5y) }}</strong>
              </div>
            </div>

            <details class="source-details">
              <summary>Source &amp; Reconciliation Audit 数据来源与校验明细</summary>
              <ul>
                <li>PER Basis: {{ stock.per_source || 'Yahoo trailingPE (TTM)' }}</li>
                <li>Payout Basis: {{ stock.payout_source || 'Yahoo payoutRatio (TTM)' }}</li>
                @if (impliedPayoutPct(stock); as imp) {
                  <li>Cross-Check: Trailing Yield × PER = {{ imp.toFixed(1) }}% vs Stated TTM Payout {{ formatPct(stock.payout_ratio) }} (minor diffs come from fiscal-year vs trailing-12m EPS timing).</li>
                }
                @if (stock.data_period) {
                  <li>Statement Window: {{ stock.data_period }}</li>
                }
                @for (raw of stock.raw_audit_notes ?? []; track raw) {
                  <li>Rejected / Raw Fallback Log: {{ raw }}</li>
                }
              </ul>
            </details>
          </section>

          @if (fairValue(stock); as fv) {
            <section class="score-section">
              <h2 class="section-heading mono-label">Cold Eye Buy-Zone Estimate (安全边际估算)</h2>
              <div class="val-grid">
                <div class="val-box">
                  <span class="val-label">Implied EPS</span>
                  <strong class="tabular">RM {{ fv.eps.toFixed(2) }}</strong>
                </div>
                <div class="val-box">
                  <span class="val-label">Fair @ 10x PER</span>
                  <strong class="tabular">RM {{ fv.per10.toFixed(2) }}</strong>
                </div>
                <div class="val-box">
                  <span class="val-label">vs 10x Fair Value</span>
                  <strong class="tabular">
                    {{ fv.premium10 >= 0 ? '+' : '' }}{{ fv.premium10.toFixed(1) }}%
                  </strong>
                </div>
                <div class="val-box">
                  <span class="val-label">Ceiling @ 15x PER</span>
                  <strong class="tabular">RM {{ fv.per15.toFixed(2) }}</strong>
                </div>
                <div class="val-box">
                  <span class="val-label">Discount to 15x Ceiling</span>
                  <strong class="tabular">
                    {{ fv.discount15 >= 0 ? '+' : '' }}{{ fv.discount15.toFixed(1) }}%
                  </strong>
                </div>
                @if (fv.grahamNumber !== null) {
                  <div class="val-box">
                    <span class="val-label">Graham Number</span>
                    <strong class="tabular">RM {{ fv.grahamNumber.toFixed(2) }}</strong>
                  </div>
                }
                <div class="val-box">
                  <span class="val-label">Stressed PER (-20% EPS)</span>
                  <strong class="tabular">{{ fv.stressedPer.toFixed(1) }}x</strong>
                </div>
                @if (fv.buy5 !== null && fv.buy6 !== null) {
                  <div class="val-box">
                    <span class="val-label">Target @ 5% / 6% Yield</span>
                    <strong class="tabular">RM {{ fv.buy5.toFixed(2) }} / {{ fv.buy6.toFixed(2) }}</strong>
                  </div>
                }
                @if (fv.ntaCeiling !== null) {
                  <div class="val-box">
                    <span class="val-label">2.5x NTA Ceiling</span>
                    <strong class="tabular">RM {{ fv.ntaCeiling.toFixed(2) }}</strong>
                  </div>
                }
              </div>
            </section>
          }

          <app-buy-cost-calculator
            [stockCode]="cleanCode(stock.ticker)"
            [stockName]="stock.name || cleanCode(stock.ticker)"
            [price]="stock.price"
            [dividendYield]="stock.dividend_yield"
            [sector]="stock.sector"
            [showRecordButton]="true"
            (recordBuy)="onRecordToPortfolio($event)"
          />
        </div>
      }
    </dialog>
  `,
  styles: `
    .scorecard-dialog {
      border: 1px solid var(--card-border);
      border-radius: var(--radius-card);
      background: var(--card);
      color: var(--ink);
      padding: 0;
      max-width: 620px;
      width: calc(100% - 32px);
      box-shadow: 0 24px 48px rgba(0, 0, 0, 0.25);

      &::backdrop {
        background: rgba(11, 15, 23, 0.65);
        backdrop-filter: blur(4px);
      }
    }

    .dialog-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 14px;
    }

    .score-section {
      margin-top: 20px;
    }

    .section-heading {
      margin: 0 0 10px;
    }

    .criteria-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 8px;
    }

    .criteria-item {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 10px 12px;
      border-radius: var(--radius-control);
      border: 1px solid var(--card-border);
      background: var(--bg-subtle);

      strong {
        font-size: 14px;
        display: block;
      }

      p {
        margin: 2px 0 0;
        font-size: 13px;
        color: var(--ink-soft);
      }

      .criteria-icon {
        width: 24px;
        height: 24px;
        border-radius: 6px;
        display: grid;
        place-items: center;
        font-weight: 700;
        font-size: 13px;
        flex-shrink: 0;
        background: var(--pastel-pink);
        color: var(--pastel-pink-ink);
      }

      &.is-pass .criteria-icon {
        background: var(--pastel-green);
        color: var(--pastel-green-ink);
      }
    }

    .val-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;

      @media (max-width: 560px) {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .val-box {
      padding: 12px;
      border-radius: var(--radius-control);
      border: 1px solid var(--card-border);
      background: var(--bg-subtle);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .val-label {
      font-size: 12px;
      color: var(--ink-soft);
    }

    .radar-section {
      display: grid;
      justify-items: center;
    }

    .radar-svg {
      width: 240px;
      height: auto;
    }

    .radar-ring {
      fill: none;
      stroke: var(--card-border);
      stroke-width: 1.2;
    }

    .radar-shape {
      fill: var(--pastel-cyan-ink);
      fill-opacity: 0.25;
      stroke: var(--accent-deep);
      stroke-width: 2;
    }

    .radar-label {
      fill: var(--ink-soft);
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 500;
    }

    .modal-note {
      margin: 12px 0 0;
      padding: 8px 12px;
      border-radius: var(--radius-control);
      background: var(--bg-subtle);
      border: 1px solid var(--card-border);
      font-size: 13px;
      color: var(--ink-soft);
    }

    .modal-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 14px;
    }

    .price-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }

    .price-chart-wrap {
      position: relative;
      padding: 10px;
      border-radius: var(--radius-control);
      border: 1px solid var(--card-border);
      background: var(--bg-subtle);
    }

    .price-svg {
      width: 100%;
      height: auto;
      display: block;
    }

    .price-area {
      fill: var(--pastel-cyan-ink);
      fill-opacity: 0.16;
    }

    .price-line {
      fill: none;
      stroke: var(--accent-deep);
      stroke-width: 2.2;
      stroke-linejoin: round;
      stroke-linecap: round;
    }

    .price-dot {
      fill: var(--accent-deep);
      opacity: 0;
      cursor: pointer;

      &:hover {
        opacity: 1;
      }
    }

    .price-tooltip {
      margin-top: 6px;
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: var(--ink-soft);
    }
  `,
})
export class StockModalComponent implements OnChanges {
  private readonly screener = inject(ScreenerService, { optional: true });
  readonly portfolio = inject(PortfolioService, { optional: true });
  private readonly router = inject(Router, { optional: true });

  @Input() stock: StockMetrics | null = null;
  @Input() inWatchlist = false;
  @Input() inCompare = false;
  @Output() closed = new EventEmitter<void>();
  @Output() toggleWatchlist = new EventEmitter<string>();
  @Output() toggleCompare = new EventEmitter<string>();
  @ViewChild('dialogEl') dialogRef?: ElementRef<HTMLDialogElement>;

  readonly historyPoints = signal<PricePoint[]>([]);
  readonly hoveredPoint = signal<{ date: string; close: number; x: number; y: number } | null>(null);

  ngOnChanges(): void {
    const dlg = this.dialogRef?.nativeElement;
    if (this.stock) {
      const fallback = this.stock.price_history ?? [];
      this.historyPoints.set(fallback);
      this.hoveredPoint.set(null);
      if (this.screener) {
        this.screener.getStockHistory(this.stock.ticker, fallback).subscribe((pts) => {
          this.historyPoints.set(pts);
        });
      }
      if (dlg && !dlg.open) dlg.showModal();
    } else {
      this.historyPoints.set([]);
      if (dlg && dlg.open) dlg.close();
    }
  }

  cleanCode(ticker: string): string {
    return normalizeBursaCode(ticker);
  }

  inBuyPlan(ticker: string): boolean {
    return this.portfolio?.hasTarget(ticker) ?? false;
  }

  toggleBuyPlan(s: StockMetrics): void {
    if (!this.portfolio) return;
    if (this.portfolio.hasTarget(s.ticker)) {
      this.portfolio.removeBuyTarget(s.ticker);
    } else {
      this.portfolio.addBuyTarget({
        code: s.ticker,
        name: s.name || this.cleanCode(s.ticker),
        refPrice: s.price ?? 1,
        plannedLots: defaultLotsForPrice(s.price),
        refYieldPct: s.dividend_yield !== null ? Number((s.dividend_yield * 100).toFixed(2)) : 0,
        sector: s.sector ?? 'Other',
        notes: `${s.stars}★ Cold Eye Screener pick`,
      });
    }
  }

  onRecordToPortfolio(ev: {
    code: string;
    name: string;
    price: number;
    lots: number;
    accountType: BrokerAccountType;
    brokerage: number;
    clearingFee: number;
    stampDuty: number;
  }): void {
    if (this.portfolio) {
      this.portfolio.setPendingDraft({
        ...ev,
        yieldPct:
          this.stock?.dividend_yield !== null && this.stock?.dividend_yield !== undefined
            ? Number((this.stock.dividend_yield * 100).toFixed(2))
            : null,
      });
    }
    this.close();
    if (this.router) {
      void this.router.navigate(['/portfolio']).catch(() => {});
    }
  }

  cleanPerSource(s: StockMetrics): string | null {
    const src = s.per_source;
    if (!src) return null;
    if (src.includes('Yahoo trailingPE') && src.includes(';')) {
      return 'FY Basic EPS (sanity fallback)';
    }
    return src;
  }

  cleanPayoutSource(s: StockMetrics): string | null {
    const src = s.payout_source;
    if (!src) return null;
    if (src.includes('vs Cash') && src.includes(';')) {
      return 'Reconciled TTM DPS/EPS';
    }
    return src;
  }

  impliedPayoutPct(s: StockMetrics): number | null {
    if (s.dividend_yield === null || s.per === null || s.per <= 0) return null;
    return s.dividend_yield * s.per * 100;
  }

  justifiedPB(s: StockMetrics): number | null {
    if (s.roe === null || s.roe <= 0) return null;
    // Standard Gordon growth justified P/B assuming CoE = 8.5%, conservative long-run growth g = 3.0%
    const g = 0.03;
    const r = 0.085;
    return Math.max(0, (s.roe - g) / (r - g));
  }

  priceStats(): {
    high: number;
    low: number;
    drawdownPct: number;
    rangePosPct: number;
    return1yPct: number | null;
    linePoints: string;
    areaPoints: string;
    dots: { date: string; close: number; x: number; y: number }[];
  } | null {
    const pts = this.historyPoints();
    if (pts.length < 2) return null;
    const closes = pts.map((p) => p.close);
    const high = Math.max(...closes);
    const low = Math.min(...closes);
    const span = high - low || 1;
    const current = this.stock?.price ?? closes[closes.length - 1];
    const drawdownPct = high > 0 ? ((current - high) / high) * 100 : 0;
    const rangePosPct = Math.max(0, Math.min(100, ((current - low) / span) * 100));
    const firstClose = closes[0];
    const return1yPct = firstClose > 0 ? ((current - firstClose) / firstClose) * 100 : null;

    const w = 520;
    const h = 105;
    const padX = 10;
    const padY = 12;

    const dots = pts.map((p, idx) => {
      const x = padX + (idx / (pts.length - 1)) * w;
      const y = padY + (1 - (p.close - low) / span) * h;
      return { date: p.date, close: p.close, x, y };
    });

    const linePoints = dots.map((d) => `${d.x.toFixed(1)},${d.y.toFixed(1)}`).join(' ');
    const areaPoints = `${padX},${padY + h} ${linePoints} ${padX + w},${padY + h}`;
    return { high, low, drawdownPct, rangePosPct, return1yPct, linePoints, areaPoints, dots };
  }

  close(): void {
    const dlg = this.dialogRef?.nativeElement;
    if (dlg?.open) dlg.close();
    this.closed.emit();
  }

  onNativeClose(): void {
    if (this.stock) {
      this.closed.emit();
    }
  }

  onCancel(event: Event): void {
    handleDialogCancel(event, () => this.close());
  }

  onBackdropClick(event: MouseEvent): void {
    handleDialogBackdropClick(this.dialogRef?.nativeElement, event, () => this.close());
  }

  radarPoints(s: StockMetrics): string {
    const cx = 130;
    const cy = 115;
    const maxR = 85;
    const minR = 24;
    const flags = [
      Boolean(s.star1_management),
      Boolean(s.star2_growth),
      Boolean(s.star3_stability),
      Boolean(s.star4_financial_strength),
      Boolean(s.star5_scale),
    ];
    return flags
      .map((pass, idx) => {
        const angle = (-Math.PI / 2) + (idx * 2 * Math.PI) / 5;
        const r = pass ? maxR : minR;
        const x = cx + r * Math.cos(angle);
        const y = cy + r * Math.sin(angle);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }

  fairValue(
    s: StockMetrics,
  ): {
    eps: number;
    per10: number;
    per15: number;
    premium10: number;
    discount15: number;
    stressedPer: number;
    buy5: number | null;
    buy6: number | null;
    grahamNumber: number | null;
    ntaCeiling: number | null;
  } | null {
    if (s.price === null || s.per === null || s.per <= 0) return null;
    const eps = s.price / s.per;
    const per10 = eps * 10;
    const per15 = eps * 15;
    const premium10 = ((s.price - per10) / per10) * 100;
    const discount15 = ((per15 - s.price) / per15) * 100;
    const stressedPer = s.per / 0.8;
    const dps = s.dividend_yield !== null && s.dividend_yield > 0 ? s.price * s.dividend_yield : null;
    const buy5 = dps !== null ? dps / 0.05 : null;
    const buy6 = dps !== null ? dps / 0.06 : null;
    const nta = s.nta_per_share ?? null;
    const grahamNumber = nta !== null && nta > 0 && eps > 0 ? Math.sqrt(22.5 * eps * nta) : null;
    const ntaCeiling = nta !== null ? nta * 2.5 : null;
    return {
      eps,
      per10,
      per15,
      premium10,
      discount15,
      stressedPer,
      buy5,
      buy6,
      grahamNumber,
      ntaCeiling,
    };
  }

  marginalRoe(s: StockMetrics): string | null {
    return marginalNoteForRoe(s);
  }

  marginalYield(s: StockMetrics): string | null {
    return marginalNoteForYield(s);
  }

  marginalPayout(s: StockMetrics): string | null {
    return marginalNoteForPayout(s);
  }

  marginalPer(s: StockMetrics): string | null {
    return marginalNoteForPer(s);
  }

  marginalPNta(s: StockMetrics): string | null {
    return marginalNoteForPNta(s);
  }

  marginalDe(s: StockMetrics): string | null {
    return marginalNoteForDe(s);
  }

  valuationLabel(s: StockMetrics): string {
    const st = valuationStatusOf(s);
    if (st === 'insufficient') return 'INSUFFICIENT DATA';
    return st === 'pass' ? 'PASS' : 'FAIL';
  }

  renderStars(n: number): string {
    return renderStars(n);
  }

  formatPct(v: number | null | undefined): string {
    return formatPct(v);
  }

  formatMoney(v: number | null | undefined): string {
    return formatCompactMoney(v);
  }
}
