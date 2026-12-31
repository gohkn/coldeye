import { Routes } from '@angular/router';
import { FrameworkComponent } from './features/framework/framework.component';
import { ScreenerComponent } from './features/screener/screener.component';

export const routes: Routes = [
  { path: '', redirectTo: 'screener', pathMatch: 'full' },
  { path: 'screener', component: ScreenerComponent, title: 'Cold Eye Screener — KLSE Five-Star Stocks' },
  { path: 'framework', component: FrameworkComponent, title: 'Cold Eye Framework & Quotes' },
  { path: '**', redirectTo: 'screener' },
];
