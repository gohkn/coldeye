import { Component, OnInit, inject, signal } from '@angular/core';
import { ColdEyeQuote } from '../../core/models/screener.models';
import { ScreenerService } from '../../core/services/screener.service';

@Component({
  selector: 'app-framework',
  standalone: true,
  template: `
    <main class="container page">
      <header class="arch-card framework-hero">
        <div class="framework-hero__copy">
          <span class="mono-label">《三十年股票投资心得》 · Cold Eye Knowledge Base</span>
          <h1 class="page-title">Five-Star Stocks Framework</h1>
          <p class="page-lead">
            “价值是本，价格是末” — Value is the root, price is the branch. Quantitative rules translated
            from Cold Eye's long-term Bursa Malaysia investing philosophy.
          </p>

          <div class="equation-strip" aria-label="The Cold Eye Equation">
            <div class="eq-pill eq-pill--cyan">
              <span class="mono-label">反向</span>
              <strong>Contrarian</strong>
            </div>
            <span class="eq-op">+</span>
            <div class="eq-pill eq-pill--green">
              <span class="mono-label">成长</span>
              <strong>Growth</strong>
            </div>
            <span class="eq-op">+</span>
            <div class="eq-pill eq-pill--purple">
              <span class="mono-label">时间</span>
              <strong>Time</strong>
            </div>
            <span class="eq-op">=</span>
            <div class="eq-pill eq-pill--gold">
              <span class="mono-label">财富</span>
              <strong>Wealth</strong>
            </div>
          </div>
        </div>

        <div class="framework-hero__art">
          <img
            src="coldeye-icon.jpg"
            alt="Cold Eye 2D Gentleman Investor Portrait"
            class="crest-art"
            width="160"
            height="160"
          />
          <span class="mono-label">“五星级股票如根深巨树”</span>
        </div>
      </header>

      <section class="stars-grid" aria-label="Five-Star Criteria">
        <article class="arch-card star-card">
          <div class="star-card__head">
            <div class="emblem emblem--cyan" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 32 32">
                <path d="M4 22L7 10L13 15L16 7L19 15L25 10L28 22H4Z" fill="#0891B2" stroke="#0F172A" stroke-width="2" stroke-linejoin="round" />
                <rect x="5" y="23" width="22" height="4" rx="1.5" fill="#FBBF24" stroke="#0F172A" stroke-width="1.8" />
              </svg>
            </div>
            <span class="badge badge--cyan">Star 1 · 卓越管理</span>
          </div>
          <h2>Excellent Management</h2>
          <p>Same industry, different outcomes — leadership honesty and execution determine long-term compounding.</p>
          <div class="tech-tag">Proxy: ROE ≥ 10%</div>
        </article>

        <article class="arch-card star-card">
          <div class="star-card__head">
            <div class="emblem emblem--green" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 32 32">
                <rect x="5" y="18" width="5" height="9" rx="1" fill="#15803D" stroke="#0F172A" stroke-width="1.8" />
                <rect x="13" y="13" width="5" height="14" rx="1" fill="#22C55E" stroke="#0F172A" stroke-width="1.8" />
                <rect x="21" y="7" width="5" height="20" rx="1" fill="#FBBF24" stroke="#0F172A" stroke-width="1.8" />
                <path d="M5 14L13 9L19 11L27 4" fill="none" stroke="#0F172A" stroke-width="2.2" stroke-linecap="round" />
              </svg>
            </div>
            <span class="badge badge--green">Star 2 · 成长业务</span>
          </div>
          <h2>Growing Business</h2>
          <p>Avoid stagnant companies. Seek businesses with consistent multi-year top-line and bottom-line expansion.</p>
          <div class="tech-tag">Rev CAGR ≥ 3% · EPS CAGR ≥ 5%</div>
        </article>

        <article class="arch-card star-card">
          <div class="star-card__head">
            <div class="emblem emblem--purple" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 32 32">
                <path d="M16 4L26 8V16C26 22.5 21.5 27 16 29C10.5 27 6 22.5 6 16V8L16 4Z" fill="#7C3AED" stroke="#0F172A" stroke-width="2" stroke-linejoin="round" />
                <path d="M11 16L14.5 19.5L21.5 12.5" fill="none" stroke="#F8FAFC" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </div>
            <span class="badge badge--purple">Star 3 · 盈利稳定</span>
          </div>
          <h2>Earnings Stability</h2>
          <p>Businesses that swing between profit and loss rarely compound into market leaders (tested across available 4y window).</p>
          <div class="tech-tag">Profitable in ≥ 4 yrs (available data)</div>
        </article>

        <article class="arch-card star-card">
          <div class="star-card__head">
            <div class="emblem emblem--orange" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 32 32">
                <rect x="5" y="7" width="22" height="18" rx="3" fill="#EA580C" stroke="#0F172A" stroke-width="2" />
                <circle cx="16" cy="16" r="5" fill="#FBBF24" stroke="#0F172A" stroke-width="1.8" />
                <circle cx="16" cy="16" r="1.8" fill="#0F172A" />
              </svg>
            </div>
            <span class="badge badge--orange">Star 4 · 财务稳健</span>
          </div>
          <h2>Financial Strength</h2>
          <p>D/E measures Total Borrowings ÷ Equity (excluding bank customer deposits). Financials &amp; REITs are exempt from FCF &gt; 0.</p>
          <div class="tech-tag">D/E ≤ 1.0 · FCF &gt; 0 (ex-Fin/REIT)</div>
        </article>

        <article class="arch-card star-card">
          <div class="star-card__head">
            <div class="emblem emblem--pink" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 32 32">
                <circle cx="16" cy="16" r="11" fill="#E11D48" stroke="#0F172A" stroke-width="2" />
                <ellipse cx="16" cy="16" rx="5" ry="11" fill="none" stroke="#FFF1F2" stroke-width="1.6" />
                <line x1="5" y1="16" x2="27" y2="16" stroke="#FFF1F2" stroke-width="1.6" />
              </svg>
            </div>
            <span class="badge badge--pink">Star 5 · 规模与需求</span>
          </div>
          <h2>Enduring Demand &amp; Scale</h2>
          <p>Evergreen products serving broad markets with durable competitive moats and scale.</p>
          <div class="tech-tag">Market Cap ≥ RM 1B</div>
        </article>

        <article class="arch-card star-card">
          <div class="star-card__head">
            <div class="emblem emblem--cyan" aria-hidden="true">
              <svg width="28" height="28" viewBox="0 0 32 32">
                <polygon points="16,4 27,12 22,27 10,27 5,12" fill="#38BDF8" stroke="#0F172A" stroke-width="2" stroke-linejoin="round" />
                <polygon points="16,8 22,13 19,23 13,23 10,13" fill="#E0F2FE" />
              </svg>
            </div>
            <span class="badge badge--cyan">Valuation · 两项准则</span>
          </div>
          <h2>Valuation Discipline</h2>
          <p>Even a five-star business is risky if bought too expensive. Default Screener Winners qualify 4–5★ stocks passing all four valuation gates.</p>
          <div class="tech-tag">PER ≤ 15 · Yield 4–15% · Payout 40–80% · P/NTA ≤ 2.5x</div>
        </article>
      </section>

      <section class="arch-card quotes-section" aria-label="Cold Eye Quotes">
        <div class="quotes-head">
          <span class="mono-label">冷眼语录 · Cold Eye's Wisdom</span>
          <h2>Core Investing Principles</h2>
        </div>

        <div class="quotes-grid">
          @for (q of quotes(); track q.zh) {
            <blockquote class="quote-card">
              <span class="tech-tag">{{ q.tag }}</span>
              <p class="quote-zh">{{ q.zh }}</p>
              <footer class="quote-en">{{ q.en }}</footer>
            </blockquote>
          }
        </div>
      </section>

      <section class="arch-card quotes-section" aria-label="Methodology and Metric Definitions">
        <div class="quotes-head">
          <span class="mono-label">Methodology · 数据口径与核对规则</span>
          <h2>Data Sources, Reconciliation &amp; Caveats</h2>
        </div>

        <div class="quotes-grid">
          <div class="quote-card">
            <span class="tech-tag">Source &amp; Window</span>
            <p class="quote-zh">Yahoo Finance (yfinance) · Deliberate 52-Stock Validated Core</p>
            <footer class="quote-en">We keep a curated 52-stock Bursa large/mid-cap core instead of an unfiltered ~986-stock scan whose raw Yahoo rows carry unit/split noise, prioritizing higher per-stock precision and human-reviewable audits. Income statements cover ~4 fiscal years (Star 3 Stability), while cash dividend history spans up to 25+ years (Dividend Streak &amp; 5Y DPS CAGR).</footer>
          </div>

          <div class="quote-card">
            <span class="tech-tag">PER &amp; Payout Sanity</span>
            <p class="quote-zh">Cross-Checked Against FY Basic EPS &amp; Cash Dividends</p>
            <footer class="quote-en">Anomalous trailingPE (&lt; 1.5x or &gt; 100x) falls back to Price ÷ FY Basic EPS, with rejected raw figures tucked inside collapsible audit details. Payout differing 5–10pp between TTM Payout Ratio and Trailing Yield × PER surfaces a soft ≈ basis note; &gt;10pp divergence triggers a ⚠ integrity flag.</footer>
          </div>

          <div class="quote-card">
            <span class="tech-tag">Banks &amp; REITs</span>
            <p class="quote-zh">Ex-Deposit D/E, Bank Justified P/B &amp; REIT Context</p>
            <footer class="quote-en">Banks &amp; REITs are exempt from FCF &gt; 0 because deposit and loan flows dominate operating cash flow; D/E counts debt borrowings only. Banks include a Justified P/B anchor via (ROE − 3%) ÷ (8.5% − 3%), while REITs should additionally be checked on DPU, P/NAV, gearing, and WALE.</footer>
          </div>

          <div class="quote-card">
            <span class="tech-tag">Margin of Safety &amp; Boundaries</span>
            <p class="quote-zh">10x Fair · 15x Ceiling · Symmetric (~) Thresholds</p>
            <footer class="quote-en">Fair @ 10x = EPS × 10; Ceiling @ 15x = EPS × 15; Stressed PER = PER ÷ 0.8 (checks &le; 15x under -20% EPS); Graham = &radic;(22.5 × EPS × NTA). Metrics within ±0.50pp ROE/Yield, ±4pp Payout, ±1x PER, ±0.25x P/NTA, or ±0.10 D/E show a symmetric ~ marginal flag on both pass and fail sides.</footer>
          </div>
        </div>
      </section>
    </main>
  `,
  styles: `
    .page {
      padding-block: 32px 48px;
      display: grid;
      gap: 28px;
    }

    .framework-hero {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 24px;
    }

    .framework-hero__copy {
      flex: 1 1 460px;
      display: grid;
      gap: 12px;
    }

    .framework-hero__art {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }

    .crest-art {
      width: 148px;
      height: 148px;
      border-radius: 22px;
      border: 2px solid var(--card-border);
      box-shadow: var(--card-shadow-hover);
      object-fit: cover;
      image-rendering: pixelated;
    }

    .page-title {
      margin: 0;
      font-size: clamp(28px, 4vw, 42px);
      font-weight: 700;
      letter-spacing: -0.03em;
    }

    .page-lead {
      margin: 0;
      max-width: 68ch;
      color: var(--ink-soft);
    }

    .equation-strip {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-top: 4px;
    }

    .eq-pill {
      display: flex;
      flex-direction: column;
      padding: 6px 12px;
      border-radius: var(--radius-control);
      border: 1px solid var(--card-border);
      background: var(--bg-subtle);
      font-size: 13px;

      &--cyan {
        border-color: var(--pastel-cyan-border);
        background: var(--pastel-cyan);
      }
      &--green {
        border-color: var(--pastel-green-border);
        background: var(--pastel-green);
      }
      &--purple {
        border-color: var(--pastel-purple-border);
        background: var(--pastel-purple);
      }
      &--gold {
        border-color: var(--pastel-orange-border);
        background: var(--pastel-orange);
      }
    }

    .eq-op {
      font-weight: 700;
      color: var(--ink-mute);
    }

    .stars-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;

      @media (max-width: 900px) {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      @media (max-width: 580px) {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .star-card {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 10px;

      h2 {
        margin: 4px 0 0;
        font-size: 18px;
        font-weight: 700;
      }

      p {
        margin: 0;
        font-size: 14px;
        color: var(--ink-soft);
        flex: 1;
      }
    }

    .star-card__head {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .emblem {
      width: 42px;
      height: 42px;
      border-radius: 10px;
      display: grid;
      place-items: center;
      border: 1px solid var(--card-border);

      &--cyan {
        background: var(--pastel-cyan);
        border-color: var(--pastel-cyan-border);
      }
      &--green {
        background: var(--pastel-green);
        border-color: var(--pastel-green-border);
      }
      &--purple {
        background: var(--pastel-purple);
        border-color: var(--pastel-purple-border);
      }
      &--orange {
        background: var(--pastel-orange);
        border-color: var(--pastel-orange-border);
      }
      &--pink {
        background: var(--pastel-pink);
        border-color: var(--pastel-pink-border);
      }
    }

    .quotes-head h2 {
      margin: 4px 0 16px;
      font-size: 22px;
      font-weight: 700;
    }

    .quotes-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;

      @media (max-width: 720px) {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .quote-card {
      margin: 0;
      padding: 16px;
      border-radius: var(--radius-control);
      border: 1px solid var(--card-border);
      background: var(--bg-subtle);
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 8px;
    }

    .quote-zh {
      margin: 0;
      font-size: 16px;
      font-weight: 600;
      color: var(--ink);
    }

    .quote-en {
      font-size: 13px;
      color: var(--ink-soft);
    }
  `,
})
export class FrameworkComponent implements OnInit {
  private readonly screener = inject(ScreenerService);
  readonly quotes = signal<ColdEyeQuote[]>([]);

  ngOnInit(): void {
    this.screener.getQuotes().subscribe((q) => this.quotes.set(q));
  }
}
