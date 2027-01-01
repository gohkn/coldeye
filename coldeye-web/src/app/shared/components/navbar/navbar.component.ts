import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { ScreenerService } from '../../../core/services/screener.service';
import { ThemeService } from '../../../core/services/theme.service';

@Component({
  selector: 'app-navbar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  template: `
    <header class="topbar">
      <div class="container topbar__inner">
        <a routerLink="/screener" class="brand" aria-label="Cold Eye Screener Home">
          <span class="brand__mark" aria-hidden="true">
            <svg width="38" height="38" viewBox="0 0 64 64" aria-hidden="true">
              <rect width="64" height="64" rx="14" fill="#0B0F17" />
              <path
                d="M32 6L52 14V31C52 44 43 53 32 58C21 53 12 44 12 31V14L32 6Z"
                fill="#111827"
                stroke="#F59E0B"
                stroke-width="2.8"
                stroke-linejoin="round"
              />
              <path
                d="M32 10L48 16.5V30.5C48 41 40.5 48.5 32 53C23.5 48.5 16 41 16 30.5V16.5L32 10Z"
                fill="#0E7490"
                fill-opacity="0.28"
                stroke="#38BDF8"
                stroke-width="1.2"
              />
              <polygon
                points="32,7 34.4,12.2 40,12.8 35.8,16.6 37,22 32,19.2 27,22 28.2,16.6 24,12.8 29.6,12.2"
                fill="#FBBF24"
                stroke="#0B0F17"
                stroke-width="1.2"
              />
              <path
                d="M17 34C21.5 26.5 26.5 23.5 32 23.5C37.5 23.5 42.5 26.5 47 34C42.5 41.5 37.5 44.5 32 44.5C26.5 44.5 21.5 41.5 17 34Z"
                fill="#E0F2FE"
                stroke="#0B0F17"
                stroke-width="2"
              />
              <circle cx="32" cy="34" r="6.8" fill="#0891B2" />
              <circle cx="32" cy="34" r="3.6" fill="#38BDF8" />
              <circle cx="30" cy="32" r="1.4" fill="#FFFFFF" />
              <path
                d="M22 41L31 33L36 36.5L48 23"
                fill="none"
                stroke="#FBBF24"
                stroke-width="3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <path d="M43 22L50 21L49 28Z" fill="#FBBF24" stroke="#0B0F17" stroke-width="0.9" />
            </svg>
          </span>
          <span class="brand__text">
            <span class="brand__title">Cold Eye <span class="brand__zh">冷眼</span></span>
            <span class="brand__sub mono-label">KLSE Five-Star Screener</span>
          </span>
        </a>

        <nav class="nav-links" aria-label="Primary navigation">
          <a
            routerLink="/screener"
            routerLinkActive="is-active"
            class="nav-link"
          >
            Screener
          </a>
          <a
            routerLink="/framework"
            routerLinkActive="is-active"
            class="nav-link"
          >
            Framework &amp; Quotes
          </a>
        </nav>

        <div class="topbar__actions">
          <span
            class="status-pill"
            [class.status-pill--live]="screener.apiConnected()"
            [title]="screener.apiConnected() ? 'Connected to Python FastAPI backend' : 'Using offline Bursa Malaysia snapshot'"
          >
            <span class="status-dot" aria-hidden="true"></span>
            <span>{{ screener.apiConnected() ? 'API Live' : 'Snapshot' }}</span>
          </span>

          <button
            type="button"
            class="theme-btn"
            (click)="themeService.toggle()"
            [attr.aria-label]="themeService.theme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'"
          >
            @if (themeService.theme() === 'dark') {
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <circle cx="12" cy="12" r="4"></circle>
                <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>
              </svg>
            } @else {
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path>
              </svg>
            }
          </button>
        </div>
      </div>
    </header>

    <nav class="mobile-dock" aria-label="Mobile navigation">
      <a routerLink="/screener" routerLinkActive="is-active" class="dock-item">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M3 3v18h18"></path>
          <path d="m19 9-5 5-4-4-3 3"></path>
        </svg>
        <span>Screener</span>
      </a>
      <a routerLink="/framework" routerLinkActive="is-active" class="dock-item">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
        </svg>
        <span>Framework</span>
      </a>
    </nav>
  `,
  styles: `
    .topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      background: var(--glass-bg);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--card-border);
    }

    .topbar__inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      height: 68px;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      text-decoration: none;
      color: var(--ink);
    }

    .brand__mark {
      display: grid;
      place-items: center;
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: var(--brand-mark-bg);
      color: var(--brand-mark-ink);
      font-weight: 700;
      font-size: 14px;
      letter-spacing: -0.02em;
    }

    .brand__text {
      display: flex;
      flex-direction: column;
      line-height: 1.15;
    }

    .brand__title {
      font-weight: 700;
      font-size: 16px;
      letter-spacing: -0.02em;
    }

    .brand__zh {
      color: var(--accent-deep);
      font-weight: 600;
    }

    .brand__sub {
      font-size: 10px;
    }

    .nav-links {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .nav-link {
      padding: 8px 14px;
      border-radius: var(--radius-control);
      font-size: 14px;
      font-weight: 500;
      color: var(--ink-soft);
      text-decoration: none;
      transition: background-color 0.15s ease, color 0.15s ease;

      &:hover {
        color: var(--ink);
        background: var(--bg-subtle);
      }

      &.is-active {
        background: var(--pastel-cyan);
        color: var(--pastel-cyan-ink);
        font-weight: 600;
      }
    }

    .topbar__actions {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 500;
      background: var(--card-muted);
      border: 1px solid var(--card-border);
      color: var(--ink-soft);
    }

    .status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--ink-mute);
    }

    .status-pill--live {
      background: var(--pastel-green);
      border-color: var(--pastel-green-border);
      color: var(--pastel-green-ink);

      .status-dot {
        background: var(--pastel-green-ink);
      }
    }

    .theme-btn {
      display: grid;
      place-items: center;
      width: 38px;
      height: 38px;
      border-radius: var(--radius-control);
      border: 1px solid var(--card-border);
      background: var(--card);
      color: var(--ink);
      cursor: pointer;
      transition: border-color 0.15s ease, background-color 0.15s ease;

      &:hover {
        border-color: var(--accent);
        background: var(--bg-subtle);
      }
    }

    .mobile-dock {
      display: none;
    }

    @media (max-width: 860px) {
      .nav-links {
        display: none;
      }

      .mobile-dock {
        position: fixed;
        bottom: 12px;
        left: 16px;
        right: 16px;
        z-index: 40;
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 8px;
        padding: 8px;
        background: var(--glass-bg);
        backdrop-filter: blur(14px);
        border: 1px solid var(--card-border);
        border-radius: 16px;
        box-shadow: var(--card-shadow-hover);
      }

      .dock-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 3px;
        padding: 8px 12px;
        border-radius: var(--radius-badge);
        text-decoration: none;
        font-size: 12px;
        font-weight: 500;
        color: var(--ink-soft);

        &.is-active {
          background: var(--pastel-cyan);
          color: var(--pastel-cyan-ink);
          font-weight: 600;
        }
      }
    }
  `,
})
export class NavbarComponent {
  readonly themeService = inject(ThemeService);
  readonly screener = inject(ScreenerService);
}
