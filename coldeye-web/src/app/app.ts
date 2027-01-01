import { Component, OnInit, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ScreenerService } from './core/services/screener.service';
import { ThemeService } from './core/services/theme.service';
import { NavbarComponent } from './shared/components/navbar/navbar.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, NavbarComponent],
  template: `
    <app-navbar />
    <router-outlet />
    <footer class="site-footer">
      <div class="container footer-inner">
        <span>Cold Eye Screener (冷眼五星级股票筛选器) · Educational use only, not investment advice.</span>
        <span class="mono-label">不亏本 — Don't lose capital</span>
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

    @media (max-width: 860px) {
      .site-footer {
        padding-bottom: 92px;
      }
    }
  `,
})
export class App implements OnInit {
  private readonly theme = inject(ThemeService);
  private readonly screener = inject(ScreenerService);

  ngOnInit(): void {
    void this.theme.theme();
    this.screener.checkHealth().subscribe();
  }
}
