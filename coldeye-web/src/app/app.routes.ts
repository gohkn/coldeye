import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'screener', pathMatch: 'full' },
  {
    path: 'screener',
    loadComponent: () =>
      import('./features/screener/screener.component').then((m) => m.ScreenerComponent),
    title: 'Cold Eye Screener — KLSE Five-Star Stocks',
  },
  {
    path: 'portfolio',
    loadComponent: () =>
      import('./features/portfolio/portfolio.component').then((m) => m.PortfolioComponent),
    title: 'Cold Eye Portfolio Record — Bursa Malaysia',
  },
  {
    path: 'news',
    loadComponent: () =>
      import('./features/news/news.component').then((m) => m.NewsComponent),
    title: 'Stock News Consolidator — Cold Eye Screener',
  },
  {
    path: 'framework',
    loadComponent: () =>
      import('./features/framework/framework.component').then((m) => m.FrameworkComponent),
    title: 'Cold Eye Framework & Quotes',
  },
  {
    path: 'changelog',
    loadComponent: () =>
      import('./features/changelog/changelog.component').then((m) => m.ChangelogComponent),
    title: 'Changelog & Track Record — Cold Eye Screener',
  },
  { path: '**', redirectTo: 'screener' },
];

