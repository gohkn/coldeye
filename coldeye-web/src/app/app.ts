import { Component, OnInit, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ScreenerService } from './core/services/screener.service';
import { ThemeService } from './core/services/theme.service';
import { NavbarComponent } from './shared/components/navbar/navbar.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, NavbarComponent],
  template: `
    <a class="skip-link" href="#main-content">Skip to main content 跳至正文</a>
    <app-navbar />
    <div id="main-content" tabindex="-1" style="outline: none;">
      <router-outlet />
    </div>
    <footer class="site-footer">
      <div class="container footer-inner">
        <span>Cold Eye Screener (冷眼五星级股票筛选器) · Educational use only, not investment advice.</span>
        <div class="footer-meta">
          <a
            routerLink="/changelog"
            routerLinkActive="is-active"
            ariaCurrentWhenActive="page"
            class="footer-link mono-label"
          >
            Changelog · 更新日志@if (screener.snapshotVersion(); as ver) { (v{{ ver }})}
          </a>
          <span class="mono-label">不亏本 — Don't lose capital</span>
        </div>
      </div>
    </footer>
  `,
  styles: `
    .site-footer {
      border-top: 1px solid var(--card-border);
      padding-block: 20px;
      font-size: 13px;
      color: var(--ink-soft);
    }

    .footer-inner {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }

    .footer-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px;
    }

    .footer-link {
      display: inline-flex;
      align-items: center;
      min-block-size: 24px;
      padding: 2px 6px;
      color: var(--accent-deep);
      text-decoration: underline;
      border-radius: var(--radius-tag);

      &:hover,
      &.is-active {
        color: var(--ink);
        background: var(--bg-subtle);
      }
    }

    @media (max-width: 860px) {
      .site-footer {
        padding-bottom: 92px;
      }
    }
  `,
})
export class App implements OnInit {
  private readonly theme = inject(ThemeService);
  readonly screener = inject(ScreenerService);

  ngOnInit(): void {
    void this.theme.theme();
    this.screener.checkHealth().subscribe();
    this.screener.ensureSnapshotLoaded().subscribe();
  }
}
