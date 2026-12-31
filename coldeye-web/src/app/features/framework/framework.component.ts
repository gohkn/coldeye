import { Component, OnInit, inject, signal } from '@angular/core';
import { ColdEyeQuote } from '../../core/models/screener.models';
import { ScreenerService } from '../../core/services/screener.service';

@Component({
  selector: 'app-framework',
  standalone: true,
  template: `
    <main class="container page">
      <header class="page-head">
        <span class="mono-label">《三十年股票投资心得》 · Cold Eye Knowledge Base</span>
        <h1 class="page-title">Five-Star Stocks Framework</h1>
        <p class="page-lead">
          “价值是本，价格是末” — Value is the root, price is the branch. Quantitative rules translated
          from Cold Eye's long-term Bursa Malaysia investing philosophy.
        </p>
      </header>

      <section class="stars-grid" aria-label="Five-Star Criteria">
        <article class="arch-card star-card">
          <span class="badge badge--cyan">Star 1 · 卓越管理</span>
          <h2>Excellent Management</h2>
          <p>Same industry, different outcomes — leadership honesty and execution determine long-term compounding.</p>
          <div class="tech-tag">Proxy: ROE ≥ 10%</div>
        </article>

        <article class="arch-card star-card">
          <span class="badge badge--green">Star 2 · 成长业务</span>
          <h2>Growing Business</h2>
          <p>Avoid stagnant companies. Seek businesses with consistent multi-year top-line and bottom-line expansion.</p>
          <div class="tech-tag">Rev CAGR ≥ 3% · EPS CAGR ≥ 5%</div>
        </article>

        <article class="arch-card star-card">
          <span class="badge badge--purple">Star 3 · 盈利稳定</span>
          <h2>Earnings Stability</h2>
          <p>Businesses that swing between profit and loss rarely compound into market leaders.</p>
          <div class="tech-tag">Profitable Years ≥ 4</div>
        </article>

        <article class="arch-card star-card">
          <span class="badge badge--orange">Star 4 · 财务稳健</span>
          <h2>Financial Strength</h2>
          <p>Controlled leverage and strong free cash flow allow a company to survive storms and seize opportunities.</p>
          <div class="tech-tag">D/E ≤ 1.0 · FCF &gt; 0</div>
        </article>

        <article class="arch-card star-card">
          <span class="badge badge--pink">Star 5 · 规模与需求</span>
          <h2>Enduring Demand &amp; Scale</h2>
          <p>Evergreen products serving broad markets with durable competitive moats and scale.</p>
          <div class="tech-tag">Market Cap ≥ RM 1B</div>
        </article>

        <article class="arch-card star-card">
          <span class="badge badge--cyan">Valuation · 两项准则</span>
          <h2>Valuation Discipline</h2>
          <p>Even a five-star business is risky if bought too expensive. Cold Eye pairs quality with margin of safety.</p>
          <div class="tech-tag">PER ≤ 15 · Yield 4–15% · Payout 40–80%</div>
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
    </main>
  `,
  styles: `
    .page {
      padding-block: 32px 48px;
      display: grid;
      gap: 28px;
    }

    .page-title {
      margin: 6px 0 8px;
      font-size: clamp(28px, 4vw, 42px);
      font-weight: 700;
      letter-spacing: -0.03em;
    }

    .page-lead {
      margin: 0;
      max-width: 72ch;
      color: var(--ink-soft);
    }

    .stars-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;

      @media (max-width: 900px) {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      @media (max-width: 580px) {
        grid-template-columns: 1fr;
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
        grid-template-columns: 1fr;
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
