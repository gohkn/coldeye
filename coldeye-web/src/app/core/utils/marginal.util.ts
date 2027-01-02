import { APPROVED_GATES } from '../config/approved-gates';
import { StockMetrics } from '../models/screener.models';

export function marginalNoteForRoe(
  s: StockMetrics,
  minRoePct: number = APPROVED_GATES.pillars.roeMin,
): string | null {
  if (s.roe === null) return null;
  const pct = Number((s.roe * 100).toFixed(2));
  const diff = Number((pct - minRoePct).toFixed(2));
  if (Math.abs(diff) > 0.5) return null;
  return diff >= 0
    ? `Marginal pass (+${diff.toFixed(2)}pp vs ${minRoePct}% bar)`
    : `Marginal near-fail (${diff.toFixed(2)}pp vs ${minRoePct}% bar)`;
}

export function marginalNoteForYield(
  s: StockMetrics,
  minYieldPct: number = APPROVED_GATES.valuation.yieldMin,
): string | null {
  if (s.dividend_yield === null) return null;
  const pct = Number((s.dividend_yield * 100).toFixed(2));
  const diff = Number((pct - minYieldPct).toFixed(2));
  if (Math.abs(diff) > 0.5) return null;
  return diff >= 0
    ? `Marginal pass (+${diff.toFixed(2)}pp vs ${minYieldPct}% bar)`
    : `Marginal near-fail (${diff.toFixed(2)}pp vs ${minYieldPct}% bar)`;
}

export function marginalNoteForPayout(
  s: StockMetrics,
  minPayoutPct: number = APPROVED_GATES.valuation.payoutMin,
  maxPayoutPct: number = APPROVED_GATES.valuation.payoutMax,
): string | null {
  if (s.payout_ratio === null) return null;
  const pct = Number((s.payout_ratio * 100).toFixed(2));
  const diffLow = Number((pct - minPayoutPct).toFixed(2));
  if (Math.abs(diffLow) <= 4.0) {
    return diffLow >= 0
      ? `Marginal pass (+${diffLow.toFixed(2)}pp above ${minPayoutPct}% floor)`
      : `Marginal near-fail (${diffLow.toFixed(2)}pp below ${minPayoutPct}% floor)`;
  }
  const diffHigh = Number((maxPayoutPct - pct).toFixed(2));
  if (Math.abs(diffHigh) <= 4.0) {
    return diffHigh >= 0
      ? `Marginal pass (${diffHigh.toFixed(2)}pp below ${maxPayoutPct}% cap)`
      : `Marginal near-fail (+${Math.abs(diffHigh).toFixed(2)}pp above ${maxPayoutPct}% cap)`;
  }
  return null;
}

export function marginalNoteForPer(
  s: StockMetrics,
  maxPer: number = APPROVED_GATES.valuation.perMax,
): string | null {
  if (s.per === null || s.per <= 0) return null;
  const val = Number(s.per.toFixed(2));
  const diff = Number((maxPer - val).toFixed(2));
  if (Math.abs(diff) > 1.0) return null;
  return diff >= 0
    ? `Marginal pass (${diff.toFixed(2)}x below ${maxPer}x cap)`
    : `Marginal near-fail (+${Math.abs(diff).toFixed(2)}x above ${maxPer}x cap)`;
}

export function marginalNoteForPNta(
  s: StockMetrics,
  maxPNta: number = APPROVED_GATES.valuation.pntaMax,
): string | null {
  if (s.price_to_nta === null || s.price_to_nta === undefined) return null;
  const val = Number(s.price_to_nta.toFixed(2));
  const diff = Number((maxPNta - val).toFixed(2));
  if (Math.abs(diff) > 0.25) return null;
  return diff >= 0
    ? `Marginal pass (${diff.toFixed(2)}x below ${maxPNta}x cap)`
    : `Marginal near-fail (+${Math.abs(diff).toFixed(2)}x above ${maxPNta}x cap)`;
}

export function marginalNoteForDe(
  s: StockMetrics,
  maxDe: number = APPROVED_GATES.pillars.deMax,
): string | null {
  if (s.debt_to_equity === null) return null;
  const val = Number(s.debt_to_equity.toFixed(2));
  const diff = Number((maxDe - val).toFixed(2));
  if (Math.abs(diff) > 0.1) return null;
  return diff >= 0
    ? `Marginal pass (${diff.toFixed(2)} below ${maxDe} cap)`
    : `Marginal near-fail (+${Math.abs(diff).toFixed(2)} above ${maxDe} cap)`;
}
