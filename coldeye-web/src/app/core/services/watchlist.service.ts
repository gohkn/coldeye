import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'coldeye-watchlist';

@Injectable({ providedIn: 'root' })
export class WatchlistService {
  readonly tickers = signal<string[]>(this.load());

  has(ticker: string): boolean {
    return this.tickers().includes(ticker);
  }

  toggle(ticker: string): void {
    const cur = this.tickers();
    const next = cur.includes(ticker) ? cur.filter((t) => t !== ticker) : [...cur, ticker];
    this.tickers.set(next);
    this.save(next);
  }

  private load(): string[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  private save(list: string[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage errors
    }
  }
}
