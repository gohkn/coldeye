import { Component, EventEmitter, Input, Output, computed, signal } from '@angular/core';
import { StockMetrics } from '../../core/models/screener.models';

interface ScatterPoint {
  stock: StockMetrics;
  cx: number;
  cy: number;
  color: string;
  radius: number;
  clipped: boolean;
}

interface BarItem {
  label: string;
  count: number;
  winners: number;
  pct: number;
  color: string;
  starValue?: number;
}

@Component({
  selector: 'app-screener-charts',
  standalone: true,
  template: `
    <section class="charts-section" aria-label="Visual Screener Insights">
      <div class="charts-header">
        <div>
          <span class="mono-label">Visual Analytics · 图表洞察</span>
          <h2 class="charts-title">Cold Eye Value Map &amp; Breakdown</h2>
        </div>
        <button
          type="button"
          class="link-btn"
          (click)="collapsed.set(!collapsed())"
          [attr.aria-expanded]="!collapsed()"
        >
          {{ collapsed() ? 'Show Charts' : 'Hide Charts' }}
        </button>
      </div>

      @if (!collapsed()) {
        <div class="charts-grid">
          <!-- 1. Valuation vs Yield Quadrant Scatter Plot -->
          <article class="arch-card chart-card chart-card--wide">
            <div class="chart-head">
              <div>
                <h3>PER vs. Dividend Yield Quadrant</h3>
                <p class="chart-sub">
                  Shaded zone = Cold Eye Buy Zone (PER ≤ {{ maxPer }}x &amp; Yield ≥ {{ minYieldPct }}%). Click any dot to inspect.
                </p>
              </div>
              <div class="legend" aria-label="Chart legend">
                <span class="legend-item"><i class="dot dot--win"></i>4–5★ Pass</span>
                <span class="legend-item"><i class="dot dot--near"></i>4–5★ Expensive/Low Yield</span>
                <span class="legend-item"><i class="dot dot--low"></i>&lt;4★</span>
              </div>
            </div>

            <div class="scatter-wrap">
              <svg
                viewBox="0 0 640 280"
                class="scatter-svg"
                role="img"
                aria-label="Scatter plot of Price-to-Earnings Ratio versus Dividend Yield"
              >
                <!-- Grid lines -->
                @for (tick of xTicks(); track tick.val) {
                  <line [attr.x1]="tick.x" y1="20" [attr.x2]="tick.x" y2="236" class="grid-line" />
                  <text [attr.x]="tick.x" y="256" text-anchor="middle" class="axis-label">
                    {{ tick.val === 30 ? '30+x' : tick.val + 'x' }}
                  </text>
                }
                @for (tick of yTicks(); track tick.val) {
                  <line x1="54" [attr.y1]="tick.y" x2="620" [attr.y2]="tick.y" class="grid-line" />
                  <text x="46" [attr.y]="tick.y + 4" text-anchor="end" class="axis-label">{{ tick.val }}%</text>
                }

                <!-- Cold Eye Sweet Spot Zone -->
                <rect
                  x="54"
                  y="20"
                  [attr.width]="sweetSpotWidth()"
                  [attr.height]="sweetSpotHeight()"
                  class="sweet-spot"
                />
                <text x="62" y="36" class="zone-label">COLD EYE BUY ZONE</text>

                <!-- Threshold lines -->
                <line
                  [attr.x1]="perLineX()"
                  y1="20"
                  [attr.x2]="perLineX()"
                  y2="236"
                  class="threshold-line"
                />
                <line
                  x1="54"
                  [attr.y1]="yieldLineY()"
                  x2="620"
                  [attr.y2]="yieldLineY()"
                  class="threshold-line"
                />

                <!-- Axes -->
                <line x1="54" y1="236" x2="620" y2="236" class="axis-line" />
                <line x1="54" y1="20" x2="54" y2="236" class="axis-line" />
                <text x="337" y="274" text-anchor="middle" class="axis-title">PER (Price-to-Earnings Ratio)</text>

                <!-- Stock points -->
                @for (pt of scatterPoints(); track pt.stock.ticker) {
                  <g
                    class="point-group"
                    tabindex="0"
                    role="button"
                    [attr.aria-label]="pt.stock.ticker + ' PER ' + (pt.stock.per ?? 'N/A') + ' Yield ' + formatPct(pt.stock.dividend_yield)"
                    (mouseenter)="hovered.set(pt)"
                    (mouseleave)="hovered.set(null)"
                    (focus)="hovered.set(pt)"
                    (blur)="hovered.set(null)"
                    (click)="selectStock.emit(pt.stock)"
                    (keydown.enter)="selectStock.emit(pt.stock)"
                  >
                    @if (pt.clipped) {
                      <circle
                        [attr.cx]="pt.cx"
                        [attr.cy]="pt.cy"
                        [attr.r]="pt.radius + 3.5"
                        class="clipped-ring"
                      />
                    }
                    <circle
                      [attr.cx]="pt.cx"
                      [attr.cy]="pt.cy"
                      [attr.r]="hovered()?.stock?.ticker === pt.stock.ticker ? pt.radius + 3 : pt.radius"
                      [attr.fill]="pt.color"
                      class="scatter-dot"
                    />
                    @if (pt.stock.stars >= 4 && pt.stock.valuation_pass) {
                      <text [attr.x]="pt.cx" [attr.y]="pt.cy - 10" text-anchor="middle" class="dot-label">
                        {{ pt.stock.ticker.replace('.KL', '') }}
                      </text>
                    }
                  </g>
                }
              </svg>

              @if (hovered(); as h) {
                <div class="scatter-tooltip">
                  <strong>{{ h.stock.ticker }}</strong> · {{ h.stock.name || h.stock.ticker }}
                  @if (h.clipped) {
                    <span class="badge badge--orange">Clamped to axis edge</span>
                  }
                  <div class="tooltip-metrics tabular">
                    <span>{{ h.stock.stars }}★</span>
                    <span>PER: {{ h.stock.per !== null ? h.stock.per.toFixed(1) + 'x' : '—' }}</span>
                    <span>Yield: {{ formatPct(h.stock.dividend_yield) }}</span>
                    <span>ROE: {{ formatPct(h.stock.roe) }}</span>
                  </div>
                </div>
              }
            </div>
          </article>

          <!-- 2. Five-Star Rating Distribution -->
          <article class="arch-card chart-card">
            <h3>Star Rating Distribution</h3>
            <p class="chart-sub">Count of screened stocks by Cold Eye star tier. Click a bar to filter.</p>
            <div class="bars-list">
              @for (item of starDistribution(); track item.label) {
                <button
                  type="button"
                  class="bar-row bar-btn"
                  (click)="filterStar.emit(item.starValue ?? 0)"
                  [attr.aria-label]="'Filter table to ' + item.label"
                >
                  <div class="bar-meta">
                    <span class="bar-label">{{ item.label }}</span>
                    <span class="bar-val tabular">{{ item.count }} ({{ item.pct.toFixed(0) }}%)</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill" [style.width.%]="item.pct" [style.background]="item.color"></div>
                  </div>
                </button>
              }
            </div>
          </article>

          <!-- 3. Five-Star Pillar Pass Rates -->
          <article class="arch-card chart-card">
            <h3>Five-Star Pillar Pass Rates</h3>
            <p class="chart-sub">Share of universe passing each Cold Eye criterion.</p>
            <div class="bars-list">
              @for (p of pillarPassRates(); track p.label) {
                <div class="bar-row">
                  <div class="bar-meta">
                    <span class="bar-label">{{ p.label }}</span>
                    <span class="bar-val tabular">{{ p.count }}/{{ stocksSignal().length }} ({{ p.pct.toFixed(0) }}%)</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill" [style.width.%]="p.pct" [style.background]="p.color"></div>
                  </div>
                </div>
              }
            </div>
            <p class="chart-note">Scale ≥ RM 1B &amp; 4y Stability clear >90% of large caps; ⭐1 Mgmt (ROE) &amp; ⭐2 Growth differentiate leaders.</p>
          </article>

          <!-- 4. Sector Breakdown -->
          <article class="arch-card chart-card chart-card--wide">
            <h3>Sector Coverage &amp; Winners</h3>
            <p class="chart-sub">Total screened stocks vs. 4–5★ Valuation Winners per sector. Click a sector to filter.</p>
            <div class="sector-bars">
              @for (sec of sectorBreakdown(); track sec.label) {
                <button
                  type="button"
                  class="bar-row bar-btn"
                  (click)="filterSector.emit(sec.label)"
                  [attr.aria-label]="'Filter table to ' + sec.label + ' sector'"
                >
                  <div class="bar-meta">
                    <span class="bar-label">{{ sec.label }}</span>
                    <span class="bar-val tabular">{{ sec.winners }} winners / {{ sec.count }} total</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill bar-fill--muted" [style.width.%]="sec.pct"></div>
                    <div
                      class="bar-fill bar-fill--overlay"
                      [style.width.%]="sec.count ? (sec.winners / maxSectorCount()) * 100 : 0"
                    ></div>
                  </div>
                </button>
              }
            </div>
          </article>
        </div>
      }
    </section>
  `,
  styles: `
    .charts-section {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      min-width: 0;
      gap: 14px;
    }

    .charts-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
    }

    .charts-title {
      margin: 4px 0 0;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }

    .charts-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;

      @media (max-width: 820px) {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .chart-card {
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;

      h3 {
        margin: 0;
        font-size: 16px;
        font-weight: 700;
      }

      &--wide {
        grid-column: 1 / -1;
      }
    }

    .chart-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 10px;
    }

    .chart-sub {
      margin: 2px 0 0;
      font-size: 13px;
      color: var(--ink-soft);
    }

    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      font-size: 12px;
      color: var(--ink-soft);
    }

    .legend-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      display: inline-block;

      &--win {
        background: #15803d;
      }
      &--near {
        background: #d97706;
      }
      &--low {
        background: #64748b;
      }
    }

    .scatter-wrap {
      position: relative;
    }

    .scatter-svg {
      width: 100%;
      height: auto;
      display: block;
    }

    .grid-line {
      stroke: var(--card-border);
      stroke-width: 1;
    }

    .axis-line {
      stroke: var(--ink-mute);
      stroke-width: 1.2;
    }

    .axis-label,
    .axis-title {
      fill: var(--ink-mute);
      font-family: var(--font-mono);
      font-size: 11px;
    }

    .sweet-spot {
      fill: var(--pastel-green);
      fill-opacity: 0.55;
    }

    .zone-label {
      fill: var(--pastel-green-ink);
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.08em;
    }

    .threshold-line {
      stroke: var(--accent);
      stroke-width: 1.5;
      stroke-dasharray: 4 4;
    }

    .point-group {
      cursor: pointer;

      &:focus-visible circle.scatter-dot {
        stroke: var(--accent);
        stroke-width: 3;
      }
    }

    .clipped-ring {
      fill: none;
      stroke: var(--pastel-orange-ink);
      stroke-width: 1.4;
      stroke-dasharray: 2 2;
    }

    .scatter-dot {
      stroke: var(--card);
      stroke-width: 2;
      transition: r 0.15s ease;
    }

    .dot-label {
      fill: var(--ink);
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 600;
      pointer-events: none;
    }

    .scatter-tooltip {
      margin-top: 8px;
      padding: 10px 12px;
      border-radius: var(--radius-control);
      border: 1px solid var(--card-border);
      background: var(--bg-subtle);
      font-size: 13px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 10px;
    }

    .tooltip-metrics {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      color: var(--ink-soft);
    }

    .bars-list,
    .sector-bars {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      min-width: 0;
      gap: 10px;
    }

    .sector-bars {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px 24px;

      @media (max-width: 680px) {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .bar-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      min-width: 0;
      gap: 5px;
    }

    .bar-btn {
      width: 100%;
      padding: 6px 8px;
      margin: 0;
      border: 1px solid transparent;
      border-radius: var(--radius-control);
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background-color 0.15s ease, border-color 0.15s ease;

      &:hover {
        background: var(--bg-subtle);
        border-color: var(--card-border);
      }
    }

    .bar-meta {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      font-size: 13px;
    }

    .bar-label {
      font-weight: 500;
    }

    .bar-val {
      color: var(--ink-soft);
      font-size: 12px;
    }

    .bar-track {
      position: relative;
      height: 10px;
      border-radius: 999px;
      background: var(--bg-subtle);
      overflow: hidden;
    }

    .bar-fill {
      height: 100%;
      border-radius: 999px;
      transition: width 0.25s ease;

      &--muted {
        background: var(--tag-border);
      }
      &--overlay {
        position: absolute;
        inset-block: 0;
        inset-inline-start: 0;
        background: var(--accent-deep);
      }
    }
  `,
})
export class ScreenerChartsComponent {
  readonly stocksSignal = signal<StockMetrics[]>([]);
  @Input() set stocks(val: StockMetrics[]) {
    this.stocksSignal.set(val ?? []);
  }
  @Input() maxPer = 15;
  @Input() minYieldPct = 4;
  @Output() selectStock = new EventEmitter<StockMetrics>();
  @Output() filterStar = new EventEmitter<number>();
  @Output() filterSector = new EventEmitter<string>();

  readonly collapsed = signal<boolean>(false);
  readonly hovered = signal<ScatterPoint | null>(null);

  private readonly chartMinX = 0;
  private readonly chartMaxX = 30;
  private readonly chartMinY = 0;
  private readonly chartMaxY = 10;

  private mapX(per: number): number {
    const clamped = Math.max(this.chartMinX, Math.min(this.chartMaxX, per));
    return 54 + ((clamped - this.chartMinX) / (this.chartMaxX - this.chartMinX)) * (620 - 54);
  }

  private mapY(yieldPct: number): number {
    const clamped = Math.max(this.chartMinY, Math.min(this.chartMaxY, yieldPct));
    return 236 - ((clamped - this.chartMinY) / (this.chartMaxY - this.chartMinY)) * (236 - 20);
  }

  readonly xTicks = computed(() =>
    [0, 5, 10, 15, 20, 25, 30].map((val) => ({ val, x: this.mapX(val) })),
  );

  readonly yTicks = computed(() =>
    [0, 2, 4, 6, 8, 10].map((val) => ({ val, y: this.mapY(val) })),
  );

  readonly perLineX = computed(() => this.mapX(this.maxPer));
  readonly yieldLineY = computed(() => this.mapY(this.minYieldPct));
  readonly sweetSpotWidth = computed(() => Math.max(0, this.perLineX() - 54));
  readonly sweetSpotHeight = computed(() => Math.max(0, this.yieldLineY() - 20));

  readonly scatterPoints = computed<ScatterPoint[]>(() =>
    this.stocksSignal()
      .filter((s) => s.per !== null && s.dividend_yield !== null)
      .map((stock) => {
        const perVal = stock.per ?? 0;
        const yPct = (stock.dividend_yield ?? 0) * 100;
        const isWin = stock.stars >= 4 && stock.valuation_pass;
        const isNear = stock.stars >= 4 && !stock.valuation_pass;
        const clipped = perVal > this.chartMaxX || yPct > this.chartMaxY || perVal < this.chartMinX;
        return {
          stock,
          cx: this.mapX(perVal),
          cy: this.mapY(yPct),
          color: isWin ? '#15803d' : isNear ? '#d97706' : '#64748b',
          radius: isWin ? 7 : 5.5,
          clipped,
        };
      }),
  );

  readonly starDistribution = computed<BarItem[]>(() => {
    const all = this.stocksSignal();
    const total = all.length || 1;
    const tiers = [
      { label: '5 Stars (★★★★★)', starValue: 5, count: all.filter((s) => s.stars === 5).length, color: '#15803d' },
      { label: '4 Stars (★★★★☆)', starValue: 4, count: all.filter((s) => s.stars === 4).length, color: '#0891b2' },
      { label: '3 Stars (★★★☆☆)', starValue: 3, count: all.filter((s) => s.stars === 3).length, color: '#d97706' },
      { label: '0–2 Stars', starValue: 0, count: all.filter((s) => s.stars <= 2).length, color: '#64748b' },
    ];
    return tiers.map((t) => ({ ...t, winners: t.count, pct: (t.count / total) * 100 }));
  });

  readonly pillarPassRates = computed<BarItem[]>(() => {
    const all = this.stocksSignal();
    const total = all.length || 1;
    const pillars = [
      { label: '⭐1 Management (ROE)', count: all.filter((s) => s.star1_management).length, color: '#0891b2' },
      { label: '⭐2 Growth (Rev & EPS)', count: all.filter((s) => s.star2_growth).length, color: '#15803d' },
      { label: '⭐3 Stability (≥4y)', count: all.filter((s) => s.star3_stability).length, color: '#6d28d9' },
      { label: '⭐4 Fin. Strength', count: all.filter((s) => s.star4_financial_strength).length, color: '#c2410c' },
      { label: '⭐5 Scale (≥RM 1B)', count: all.filter((s) => s.star5_scale).length, color: '#be123c' },
    ];
    return pillars.map((p) => ({ ...p, winners: p.count, pct: (p.count / total) * 100 }));
  });

  readonly sectorBreakdown = computed<BarItem[]>(() => {
    const map = new Map<string, { count: number; winners: number }>();
    for (const s of this.stocksSignal()) {
      const sec = s.sector || 'Other';
      const cur = map.get(sec) ?? { count: 0, winners: 0 };
      cur.count += 1;
      if (s.stars >= 4 && s.valuation_pass) cur.winners += 1;
      map.set(sec, cur);
    }
    const maxCount = Math.max(1, ...Array.from(map.values()).map((v) => v.count));
    return Array.from(map.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .map(([label, v]) => ({
        label,
        count: v.count,
        winners: v.winners,
        pct: (v.count / maxCount) * 100,
        color: '#0e7490',
      }));
  });

  readonly maxSectorCount = computed(() =>
    Math.max(1, ...this.sectorBreakdown().map((s) => s.count)),
  );

  formatPct(v: number | null | undefined): string {
    return v !== null && v !== undefined ? `${(v * 100).toFixed(2)}%` : '—';
  }
}
