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
            <img
              src="coldeye-icon.jpg"
              alt=""
              width="38"
              height="38"
              class="brand__img"
            />
          </span>
          <span class="brand__text">
            <span class="brand__title">Cold Eye <span class="brand__zh">冷眼</span></span>
            <span class="brand__sub mono-label">KLSE Five-Star Screener</span>
          </span>
        </a>

        <nav class="nav-links" aria-label="Primary">
          <a
            routerLink="/screener"
            routerLinkActive="is-active"
            ariaCurrentWhenActive="page"
            class="nav-link"
          >
            Screener
          </a>
          <a
            routerLink="/portfolio"
            routerLinkActive="is-active"
            ariaCurrentWhenActive="page"
            class="nav-link"
          >
            Portfolio 持仓
          </a>
          <a
            routerLink="/news"
            routerLinkActive="is-active"
            ariaCurrentWhenActive="page"
            class="nav-link"
          >
            News 资讯
          </a>
          <a
            routerLink="/framework"
            routerLinkActive="is-active"
            ariaCurrentWhenActive="page"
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

    <nav class="mobile-dock" aria-label="Mobile">
      <a routerLink="/screener" routerLinkActive="is-active" ariaCurrentWhenActive="page" class="dock-item">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M3 3v18h18"></path>
          <path d="m19 9-5 5-4-4-3 3"></path>
        </svg>
        <span>Screener</span>
      </a>
      <a routerLink="/portfolio" routerLinkActive="is-active" ariaCurrentWhenActive="page" class="dock-item">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <rect x="3" y="6" width="18" height="14" rx="2"></rect>
          <path d="M16 10h2m-11-4V4a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2"></path>
        </svg>
        <span>Portfolio</span>
      </a>
      <a routerLink="/news" routerLinkActive="is-active" ariaCurrentWhenActive="page" class="dock-item">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"></path>
          <path d="M18 14h-8"></path>
          <path d="M15 18h-5"></path>
          <path d="M10 6h8v4h-8V6Z"></path>
        </svg>
        <span>News</span>
      </a>
      <a routerLink="/framework" routerLinkActive="is-active" ariaCurrentWhenActive="page" class="dock-item">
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
      overflow: hidden;
      border: 1px solid var(--card-border);
      background: #0f172a;
      box-shadow: var(--card-shadow);
    }

    .brand__img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      image-rendering: pixelated;
      display: block;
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
      position: relative;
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
        font-weight: 700;
        box-shadow: inset 0 -2.5px 0 var(--accent-deep);
      }
    }

    .topbar__actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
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
      max-width: 170px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .status-dot {
      width: 7px;
      height: 7px;
      flex-shrink: 0;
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
      flex-shrink: 0;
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
        bottom: 10px;
        left: 10px;
        right: 10px;
        z-index: 40;
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 4px;
        padding: 6px;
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
        justify-content: center;
        min-height: 44px;
        gap: 2px;
        padding: 6px 4px;
        border-radius: var(--radius-badge);
        text-decoration: none;
        font-size: 11.5px;
        font-weight: 500;
        color: var(--ink-soft);
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;

        &.is-active {
          background: var(--pastel-cyan);
          color: var(--pastel-cyan-ink);
          font-weight: 700;
          box-shadow: inset 0 -2.5px 0 var(--accent-deep);
        }
      }
    }

    @media (max-width: 480px) {
      .brand__sub {
        display: none;
      }

      .brand__title {
        font-size: 14.5px;
      }

      .status-pill {
        max-width: 115px;
        padding: 4px 8px;
        font-size: 10.5px;
      }
    }
  `,
})
export class NavbarComponent {
  readonly themeService = inject(ThemeService);
  readonly screener = inject(ScreenerService);
}
