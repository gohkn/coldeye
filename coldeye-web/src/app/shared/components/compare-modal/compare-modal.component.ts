import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild } from '@angular/core';
import { StockMetrics } from '../../../core/models/screener.models';

@Component({
  selector: 'app-compare-modal',
  standalone: true,
  template: `
    <dialog
      #dialogEl
      class="compare-dialog"
      closedby="any"
      (close)="onNativeClose()"
      (cancel)="onCancel($event)"
      (click)="onBackdropClick($event)"
      aria-labelledby="compare-modal-title"
    >
      @if (stocks.length > 0) {
        <div class="dialog-panel">
          <div class="dialog-header">
            <div>
              <span class="mono-label">Side-by-Side Comparison · 对比分析</span>
              <h1 id="compare-modal-title" class="dialog-title">
                Comparing {{ stocks.length }} Bursa Malaysia Stocks
              </h1>
            </div>
            <button type="button" class="close-btn" (click)="close()" aria-label="Close comparison">✕</button>
          </div>

          <div class="compare-wrap">
            <table class="compare-table">
              <thead>
                <tr>
                  <th scope="col">Metric</th>
                  @for (s of stocks; track s.ticker) {
                    <th scope="col">
                      <div class="col-head">
                        <span class="tabular">{{ s.ticker }}</span>
                        <span class="col-name">{{ s.name || s.ticker }}</span>
                      </div>
                    </th>
                  }
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Cold Eye Stars</th>
                  @for (s of stocks; track s.ticker) {
                    <td class="tabular"><strong>{{ s.stars }}/5 ★</strong></td>
                  }
                </tr>
                <tr>
                  <th scope="row">Valuation</th>
                  @for (s of stocks; track s.ticker) {
                    <td>
                      <span
                        class="badge"
                        [class.badge--green]="statusOf(s) === 'PASS'"
                        [class.badge--orange]="statusOf(s) === 'INSUFFICIENT'"
                        [class.badge--pink]="statusOf(s) === 'FAIL'"
                      >
                        {{ statusOf(s) }}
                      </span>
                    </td>
                  }
                </tr>
                <tr>
                  <th scope="row">Price</th>
                  @for (s of stocks; track s.ticker) {
                    <td class="tabular">{{ s.price !== null ? 'RM ' + s.price.toFixed(2) : '—' }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">PER (≤ 15x)</th>
                  @for (s of stocks; track s.ticker) {
                    <td class="tabular">{{ s.per !== null ? s.per.toFixed(2) + 'x' : '—' }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">Dividend Yield (≥ 4%)</th>
                  @for (s of stocks; track s.ticker) {
                    <td class="tabular">{{ formatPct(s.dividend_yield) }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">Payout Ratio (40–80%)</th>
                  @for (s of stocks; track s.ticker) {
                    <td class="tabular">{{ formatPct(s.payout_ratio) }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">Price / NTA (≤ 2.5x)</th>
                  @for (s of stocks; track s.ticker) {
                    <td class="tabular">
                      {{ s.price_to_nta !== null && s.price_to_nta !== undefined ? s.price_to_nta.toFixed(2) + 'x' : '—' }}
                    </td>
                  }
                </tr>
                <tr>
                  <th scope="row">ROE (≥ 10%)</th>
                  @for (s of stocks; track s.ticker) {
                    <td class="tabular">{{ formatPct(s.roe) }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">Debt / Equity (≤ 1.0)</th>
                  @for (s of stocks; track s.ticker) {
                    <td class="tabular">{{ s.debt_to_equity !== null ? s.debt_to_equity.toFixed(2) : '—' }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">Market Cap</th>
                  @for (s of stocks; track s.ticker) {
                    <td class="tabular">{{ formatMoney(s.market_cap) }}</td>
                  }
                </tr>
                <tr>
                  <th scope="row">⭐1–5 Pillars</th>
                  @for (s of stocks; track s.ticker) {
                    <td class="pillars-cell tabular">
                      {{ s.star1_management ? '✓' : '✗' }}
                      {{ s.star2_growth ? '✓' : '✗' }}
                      {{ s.star3_stability ? '✓' : '✗' }}
                      {{ s.star4_financial_strength ? '✓' : '✗' }}
                      {{ s.star5_scale ? '✓' : '✗' }}
                    </td>
                  }
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      }
    </dialog>
  `,
  styles: `
    .compare-dialog {
      border: 1px solid var(--card-border);
      border-radius: var(--radius-card);
      background: var(--card);
      color: var(--ink);
      padding: 0;
      max-width: 780px;
      width: calc(100% - 32px);
      box-shadow: 0 24px 48px rgba(0, 0, 0, 0.25);

      &::backdrop {
        background: rgba(11, 15, 23, 0.65);
        backdrop-filter: blur(4px);
      }
    }

    .dialog-panel {
      padding: 24px;
      display: grid;
      gap: 16px;
    }

    .dialog-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }

    .dialog-title {
      margin: 4px 0 0;
      font-size: 20px;
      font-weight: 700;
    }

    .close-btn {
      width: 34px;
      height: 34px;
      border-radius: var(--radius-control);
      border: 1px solid var(--card-border);
      background: var(--card-muted);
      color: var(--ink);
      cursor: pointer;
    }

    .compare-wrap {
      overflow-x: auto;
    }

    .compare-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;

      th,
      td {
        padding: 10px 12px;
        border-bottom: 1px solid var(--card-border);
        text-align: left;
      }

      thead th {
        background: var(--bg-subtle);
      }

      tbody th {
        color: var(--ink-soft);
        font-weight: 600;
        white-space: nowrap;
      }
    }

    .col-head {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .col-name {
      font-size: 11px;
      font-weight: 500;
      color: var(--ink-soft);
    }

    .pillars-cell {
      letter-spacing: 3px;
    }
  `,
})
export class CompareModalComponent implements OnChanges {
  @Input() stocks: StockMetrics[] = [];
  @Input() open = false;
  @Output() closed = new EventEmitter<void>();
  @ViewChild('dialogEl') dialogRef?: ElementRef<HTMLDialogElement>;

  ngOnChanges(): void {
    const dlg = this.dialogRef?.nativeElement;
    if (!dlg) return;
    if (this.open && this.stocks.length > 0 && !dlg.open) {
      dlg.showModal();
    } else if ((!this.open || this.stocks.length === 0) && dlg.open) {
      dlg.close();
    }
  }

  close(): void {
    const dlg = this.dialogRef?.nativeElement;
    if (dlg?.open) dlg.close();
    this.closed.emit();
  }

  onNativeClose(): void {
    if (this.open) {
      this.closed.emit();
    }
  }

  onCancel(event: Event): void {
    event.preventDefault();
    this.close();
  }

  onBackdropClick(event: MouseEvent): void {
    const dlg = this.dialogRef?.nativeElement;
    if (!dlg || event.target !== dlg) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;
    const rect = dlg.getBoundingClientRect();
    const isDialogContent =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!isDialogContent) {
      this.close();
    }
  }

  statusOf(s: StockMetrics): 'PASS' | 'FAIL' | 'INSUFFICIENT' {
    if (s.valuation_status === 'insufficient' || s.per === null || s.dividend_yield === null || s.payout_ratio === null) {
      return 'INSUFFICIENT';
    }
    return s.valuation_status === 'pass' || s.valuation_pass ? 'PASS' : 'FAIL';
  }

  formatPct(v: number | null | undefined): string {
    return v !== null && v !== undefined ? `${(v * 100).toFixed(2)}%` : '—';
  }

  formatMoney(v: number | null | undefined): string {
    if (v === null || v === undefined) return '—';
    if (v >= 1e9) return `RM ${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `RM ${(v / 1e6).toFixed(0)}M`;
    return `RM ${v.toLocaleString()}`;
  }
}
