import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ScreenerService } from '../../core/services/screener.service';
import { formatMytDateTime } from '../../core/utils/formatters.util';

export interface AppReleaseEntry {
  version: string;
  date: string;
  title: string;
  items: string[];
}

export const APP_RELEASES: AppReleaseEntry[] = [
  {
    version: 'v0.3.0 · 2027-01-02',
    date: '2027-01-02',
    title: 'Trust Polish, Event Clustering, Bursa Filings, Dividend Calendar & Storage Migration',
    items: [
      'News Consolidator: clustered same-event articles into expandable multi-source threads, disambiguated sister entities (IOI Properties != IOI Corp, Public Financial Holdings != Public Bank, rejected third-party broker notes, tagged multi-stock roundups), added Bursa Filings & Ex-Dividend Entitlements filter, >90d archive toggle, newest-story dates per stock, Eduspec 0-story note, HTTPS URLs, and fixed "STORYS" -> "STORIES" copy.',
      'Unified MYT snapshot timestamps across Screener, Portfolio, News, and Changelog with >3 trading-day staleness warning.',
      'Calculator & Scorecards: formatted 2dp input values ("6.60", "4.50") to eliminate float noise and extended symmetric "~" marginal indicators into every modal criterion & valuation box alongside soft Dividend Streak >=5y status.',
      'Portfolio & Changelog: added v1->v2 localStorage migration clearing unedited legacy RM 4,000 seed values, Estimated Dividend Calendar (1295, 1066, 1155), buy-plan 1dp rounding footnote, FBM KLCI (^KLSE) track-record benchmark, Screener loading skeleton, and 390px mobile header polish.',
    ],
  },
  {
    version: 'v0.2.0 · 2027-01-02',
    date: '2027-01-02',
    title: 'Portfolio Display Cleanup, Stock News Consolidator & Data Review Process',
    items: [
      'Portfolio page (display-only): removed the three Grab investing rules cards (只用 Grab 净收入买入 / Setup Cost 回本后才出手 / 三手银行后转非银行股); all data, gates, buy order plan, and other sections unchanged.',
      'Added /news (Stock News Consolidator) uniting Yahoo Finance + Google News MY RSS + official Bursa/KLSE links across Portfolio Holdings, Plan Buy Targets, and Watchlist.',
      'Enforced canonical config/gates.json + SHA-256 gates.lock.json across Python ColdEyeConfig and Angular APPROVED_GATES, backed by audited config/overrides.json and immutable data/raw/ + data/audit/ reports.',
      'Wired Rules 1–10 mechanical audit + CI --check-code-integrity gate + 29-stock second-source verification template and shared CSS cleanup (<4.00 kB per component).',
    ],
  },
  {
    version: '2027-01-02 · UI & Engine Review',
    date: '2027-01-02',
    title: 'Dedicated Changelog Route, Portfolio Funding Defaults & Code Review Fixes',
    items: [
      'Introduced /changelog page linked cleanly from the footer and screener toolbar, with Universe Policy, Snapshot History, and Winner Track Record.',
      'Portfolio page: defaulted Capital and Cash to RM 0.00 / Not set (removing invented RM 4,000 and RM 1,271 seed assumptions) and added RM 2,729 buy-plan weights (Public Bank 34.2%, RHB 27.4%, Maybank 38.3%, summing to 100%).',
      'Preserved 2027-01-01 Track Record baselines and prior changelog history across scheduled weekly export_snapshot.py runs.',
      'Fixed 5106.KL fallback name (Axis REIT), deduplicated snapshot fetches, cleared stale auto-relaxed banner on live re-screen, and aligned heading/landmark accessibility.',
    ],
  },
  {
    version: 'v20270102-0820',
    date: '2027-01-02',
    title: 'Methodology Hardening, Audit Disclosure & Bank Lens',
    items: [
      'Documented the deliberate 52-stock validated core policy (replacing the temporary unfiltered 986-ticker experiment with unit/split noise).',
      'Added symmetric (~) marginal boundary indicators across pass and near-fail thresholds plus soft 5–10pp Payout basis notes (≈).',
      'Moved rejected raw Yahoo fallback details inside collapsible <details> audit disclosure panels and added Bank Justified P/B + Trading-Day Freshness Guard.',
    ],
  },
  {
    version: 'v20270102-0456',
    date: '2027-01-02',
    title: 'Portfolio Tracker & M+ Global Cost Calculator',
    items: [
      'Added Grab-funded Bursa Portfolio Record page with weighted-average cost cycles, FIFO-free partial exits, dividend tracking, and JSON backup import/export.',
      'Built M+ Global Buy Cost & Dividend Breakeven calculator inside every stock scorecard and Portfolio page (fixed 2-decimal yield step validation).',
      'Added uninterrupted Dividend Streak, 5Y DPS CAGR, and tightened Payout vs Yield×PER consistency check to 10pp.',
    ],
  },
  {
    version: 'v20270101-1607',
    date: '2027-01-01',
    title: 'Financials Exemption, Data Reconciliation & 1Y Charts',
    items: [
      'Exempted Financial Services and REITs from FCF > 0 (deposits/loan timing distortion) with Operating Revenue fallback and ex-deposit D/E.',
      'Reconciled Hong Leong Bank (5819.KL) payoutRatio and Alliance Bank (2488.KL) PER sanity fallback + 10.00% ROE display precision boundary.',
      'Expanded Bursa Malaysia universe to 52 large/mid caps with 1-year weekly price trend charts, Stressed PER (-20% EPS), and P/NTA column.',
    ],
  },
];

@Component({
  selector: 'app-changelog',
  standalone: true,
  imports: [RouterLink],
  template: `
    <main class="container page">
      <section class="hero">
        <div class="hero__copy">
          <a routerLink="/screener" class="back-link mono-label">← Back to Screener 返回筛选</a>
          <h1 class="hero__title">Changelog &amp; Track Record 版本日志</h1>
          <p class="hero__sub">
            <span class="tech-tag tabular">
              Snapshot: {{ screener.snapshotVersion() ? 'v' + screener.snapshotVersion() : 'Offline fallback' }}
            </span>
            <span class="tech-tag">{{ screener.snapshotSourceName() }}</span>
            @if (screener.snapshotUpdated(); as updated) {
              <span class="tech-tag tabular">Updated {{ formatMyt(updated) }}</span>
            }
          </p>
        </div>
      </section>

      <section class="arch-card policy-card" aria-labelledby="policy-heading">
        <h2 id="policy-heading" class="section-heading">Universe Policy 选股范围说明</h2>
        <p class="policy-text">
          {{
            screener.universePolicy() ||
              'Validated 52-stock Bursa Malaysia large & mid-cap core (deliberate replacement for the temporary ~986-stock unfiltered test run whose unverified rows had unit/split noise).'
          }}
        </p>
      </section>

      <section class="arch-card" aria-labelledby="app-releases-heading">
        <h2 id="app-releases-heading" class="section-heading">Application &amp; Methodology Releases 应用与规则更新</h2>
        <ol class="release-list">
          @for (rel of appReleases; track rel.version) {
            <li class="release-item">
              <div class="release-head">
                <strong class="release-ver tabular">{{ rel.version }}</strong>
                <span class="release-title">{{ rel.title }}</span>
              </div>
              <ul class="release-bullets">
                @for (item of rel.items; track item) {
                  <li>{{ item }}</li>
                }
              </ul>
            </li>
          }
        </ol>
      </section>

      <section class="arch-card" aria-labelledby="snapshot-history-heading">
        <h2 id="snapshot-history-heading" class="section-heading">Snapshot Data Revisions 快照数据记录</h2>
        @if (screener.snapshotChangelog().length > 0) {
          <ol class="release-list">
            @for (entry of screener.snapshotChangelog(); track entry.version) {
              <li class="release-item">
                <div class="release-head">
                  <strong class="release-ver tabular">v{{ entry.version }}</strong>
                  <time class="mono-label tabular">{{ entry.date }}</time>
                </div>
                <p class="snapshot-summary">{{ entry.summary }}</p>
              </li>
            }
          </ol>
        } @else {
          <p class="muted-note">No snapshot revision entries loaded.</p>
        }
      </section>

      <section class="arch-card table-card" aria-labelledby="track-caption">
        <div class="table-toolbar">
          <div>
            <h2 id="track-caption" class="table-toolbar__title">Winner Track Record 入选追踪 (Baseline 2027-01-01)</h2>
            <p class="muted-note">Price return from 2027-01-01 baseline to latest snapshot reference (excludes dividends received; total return including dividends is higher).</p>
          </div>
        </div>

        @if (screener.klciBenchmark(); as bench) {
          <div class="benchmark-strip tabular">
            <div>
              <strong>Benchmark 基准: {{ bench.name }} ({{ bench.symbol }})</strong>
              <span class="mono-label"> · Baseline {{ bench.baseline_date }}: {{ bench.baseline_close.toFixed(2) }}</span>
            </div>
            <div>
              Current ({{ bench.current_date }}): <strong>{{ bench.current_close.toFixed(2) }}</strong>
              <span
                class="badge badge--sm"
                [class.badge--green]="bench.return_pct > 0"
                [class.badge--orange]="bench.return_pct < 0"
                [class.badge--cyan]="bench.return_pct === 0"
              >
                {{ bench.return_pct >= 0 ? '+' : '' }}{{ bench.return_pct.toFixed(2) }}%
              </span>
            </div>
          </div>
        }

        @if (screener.trackRecord().length > 0) {
          <div tabindex="0" role="region" aria-labelledby="track-caption" class="table-wrapper--cards">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">Ticker</th>
                  <th scope="col">Company</th>
                  <th scope="col" class="num">Stars</th>
                  <th scope="col">Baseline Date</th>
                  <th scope="col" class="num">Baseline (RM)</th>
                  <th scope="col" class="num">Current Ref (RM)</th>
                  <th scope="col" class="num">Price Return</th>
                  <th scope="col" class="num">Yield</th>
                  <th scope="col" class="num">PER</th>
                </tr>
              </thead>
              <tbody>
                @for (tr of screener.trackRecord(); track tr.ticker) {
                  <tr>
                    <th scope="row" class="ticker-cell tabular">
                      <a [routerLink]="['/screener']" [queryParams]="{ stock: tr.ticker }" class="ticker-link">
                        {{ tr.ticker }}
                      </a>
                    </th>
                    <td data-label="Company">{{ tr.name || tr.ticker }}</td>
                    <td class="num tabular" data-label="Stars">{{ tr.stars !== null ? tr.stars + '★' : '—' }}</td>
                    <td class="tabular" data-label="Baseline Date">{{ tr.baseline_date }}</td>
                    <td class="num tabular" data-label="Baseline">
                      {{ tr.baseline_price !== null ? 'RM ' + tr.baseline_price.toFixed(2) : '—' }}
                    </td>
                    <td class="num tabular" data-label="Current Ref">
                      {{ tr.current_price !== null ? 'RM ' + tr.current_price.toFixed(2) : '—' }}
                    </td>
                    <td
                      class="num tabular"
                      data-label="Price Return"
                      [class.ret-pos]="(returnPct(tr.baseline_price, tr.current_price) ?? 0) > 0"
                      [class.ret-neg]="(returnPct(tr.baseline_price, tr.current_price) ?? 0) < 0"
                    >
                      @if (returnPct(tr.baseline_price, tr.current_price); as ret) {
                        {{ ret >= 0 ? '+' : '' }}{{ ret.toFixed(1) }}%
                      } @else {
                        —
                      }
                    </td>
                    <td class="num tabular" data-label="Yield">
                      {{ tr.dividend_yield !== null ? (tr.dividend_yield * 100).toFixed(2) + '%' : '—' }}
                    </td>
                    <td class="num tabular" data-label="PER">
                      {{ tr.per !== null ? tr.per.toFixed(1) + 'x' : '—' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <div class="empty-note">Track record unavailable in current view.</div>
        }
      </section>
    </main>
  `,
  styles: `
    .back-link {
      display: inline-block;
      margin-bottom: 8px;
      color: var(--accent-deep);
      text-decoration: none;
      padding: 4px 0;

      &:hover {
        text-decoration: underline;
      }
    }

    .benchmark-strip {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
      border-bottom: 1px solid var(--card-border);
      background: var(--bg-subtle);
      font-size: 13px;
    }

    .section-heading {
      margin: 0 0 12px;
      font-size: 16px;
      font-weight: 700;
    }

    .policy-text,
    .snapshot-summary,
    .muted-note {
      margin: 0;
      font-size: 14px;
      color: var(--ink-soft);
      line-height: 1.6;
    }

    .release-list {
      margin: 0;
      padding-inline-start: 20px;
      display: grid;
      gap: 16px;
    }

    .release-item {
      display: grid;
      gap: 6px;
    }

    .release-head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 10px;
    }

    .release-ver {
      color: var(--accent-deep);
      font-size: 14px;
    }

    .release-title {
      font-weight: 600;
      font-size: 14px;
    }

    .release-bullets {
      margin: 0;
      padding-inline-start: 18px;
      display: grid;
      gap: 4px;
      font-size: 13.5px;
      color: var(--ink-soft);
    }

    .data-table {
      min-inline-size: 720px;
    }

    .ticker-link {
      color: var(--accent-deep);
      font-weight: 700;
      text-decoration: none;

      &:hover {
        text-decoration: underline;
      }
    }

    .ret-pos {
      color: var(--pastel-green-ink);
      font-weight: 600;
    }

    .ret-neg {
      color: var(--pastel-pink-ink);
      font-weight: 600;
    }

    .empty-note {
      padding: 24px 20px;
      color: var(--ink-soft);
      font-size: 13.5px;
    }
  `,
})
export class ChangelogComponent implements OnInit {
  readonly screener = inject(ScreenerService);
  readonly appReleases = APP_RELEASES;

  ngOnInit(): void {
    this.screener.ensureSnapshotLoaded().subscribe();
  }

  returnPct(baseline: number | null, current: number | null): number | null {
    if (baseline === null || current === null || baseline <= 0) return null;
    return ((current - baseline) / baseline) * 100;
  }

  formatMyt(iso: string): string {
    return formatMytDateTime(iso);
  }
}
