import { StockMetrics } from '../models/screener.models';

export function round2(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

export function formatDecimal2dp(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  return round2(v).toFixed(2);
}

export function formatRm(v: number | null | undefined, decimals = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  return `${sign}RM ${abs.toLocaleString('en-MY', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatCompactMoney(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}RM ${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}RM ${(abs / 1e6).toFixed(0)}M`;
  return `${sign}RM ${abs.toLocaleString()}`;
}

export function formatPct(v: number | null | undefined, decimalFraction = true): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const pct = decimalFraction ? v * 100 : v;
  return `${pct.toFixed(2)}%`;
}

export function renderStars(n: number): string {
  const clamped = Math.max(0, Math.min(5, Math.round(n)));
  return '★'.repeat(clamped) + '☆'.repeat(5 - clamped);
}

export function formatMytDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kuala_Lumpur',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
    return `${formatted.replace(',', '')} MYT`;
  } catch {
    return String(iso).slice(0, 16);
  }
}

export function formatMyDate(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return new Intl.DateTimeFormat('en-MY', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      timeZone: 'Asia/Kuala_Lumpur',
    }).format(d);
  } catch {
    return String(iso);
  }
}

export function daysSinceIso(iso: string | null | undefined, nowMs = Date.now()): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.floor((nowMs - d.getTime()) / 86_400_000));
}

export function formatRelativeAge(iso: string | null | undefined, nowMs = Date.now()): string {
  const days = daysSinceIso(iso, nowMs);
  if (days === null) return '';
  if (days === 0) return 'Today';
  if (days === 1) return '1d ago';
  if (days < 14) return `${days}d ago`;
  if (days < 60) return `${Math.floor(days / 7)}w ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

export function tradingDaysAge(iso: string | null | undefined, now = new Date()): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const startUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const endUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (endUtc <= startUtc) return 0;
  let count = 0;
  for (let t = startUtc + 86_400_000; t <= endUtc; t += 86_400_000) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) count += 1;
  }
  return count;
}

export function valuationStatusOf(s: StockMetrics): 'pass' | 'fail' | 'insufficient' {
  if (s.valuation_status) return s.valuation_status;
  if (s.per === null || s.dividend_yield === null || s.payout_ratio === null) {
    return 'insufficient';
  }
  return s.valuation_pass ? 'pass' : 'fail';
}

export function upgradeHttpsUrl(url: string | null | undefined): string {
  const clean = String(url ?? '').trim();
  if (clean.toLowerCase().startsWith('http://')) {
    return `https://${clean.slice(7)}`;
  }
  return clean;
}

export function toCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const s = Array.isArray(val) ? val.join('; ') : String(val);
  return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
}

export function downloadTextFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
