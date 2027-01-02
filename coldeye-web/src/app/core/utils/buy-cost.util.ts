export type BrokerAccountType = 'cash_upfront' | 'collateralised' | 'offline';

export interface BuyCostInput {
  price: number | null | undefined;
  lots: number | null | undefined;
  accountType: BrokerAccountType;
  dividendYieldPct?: number | null;
}

export type FeeVerdictLevel = 'high' | 'acceptable' | 'low' | 'empty';

export interface BuyCostBreakdown {
  valid: boolean;
  shares: number;
  contractValue: number;
  brokerageRate: number;
  minimumFeeApplied: boolean;
  brokerage: number;
  clearingFee: number;
  stampDuty: number;
  totalFees: number;
  totalCost: number;
  feePct: number;
  breakEvenPrice: number;
  breakEvenInclSell: number;
  roundTripFees: number;
  annualDividend: number | null;
  feesVsDividendPct: number | null;
  netYear1Dividend: number | null;
  netYear1YieldPct: number | null;
  feePaybackYears: number | null;
  feePaybackMonths: number | null;
  roundTripPaybackYears: number | null;
  costPaybackYears: number | null;
  verdictLevel: FeeVerdictLevel;
  verdictText: string;
}

export const MPLUS_FEE_AS_OF = 'Dec 2026 (verified Jan 2027)';

export const ACCOUNT_OPTIONS: {
  id: BrokerAccountType;
  label: string;
  shortDesc: string;
}[] = [
  {
    id: 'cash_upfront',
    label: 'Cash Upfront (Online · 最省)',
    shortDesc: '0.08% ≤ RM50k, 0.05% > RM50k · min RM8',
  },
  {
    id: 'collateralised',
    label: 'Collateralised / T+7',
    shortDesc: '0.30% · min RM10 (Flexi 0.08% may apply within cash)',
  },
  {
    id: 'offline',
    label: 'Offline (Remisier-Assisted · 高费警示)',
    shortDesc: '0.60% ≤ RM100k, 0.30% > RM100k · min RM40',
  },
];

function computeLegFees(
  contractValue: number,
  accountType: BrokerAccountType,
): { brokerageRate: number; minimumFeeApplied: boolean; brokerage: number; clearingFee: number; stampDuty: number; totalFees: number } {
  let brokerageRate = 0.0008;
  let minFee = 8;

  if (accountType === 'cash_upfront') {
    brokerageRate = contractValue > 50_000 ? 0.0005 : 0.0008;
    minFee = 8;
  } else if (accountType === 'collateralised') {
    brokerageRate = 0.003;
    minFee = 10;
  } else {
    brokerageRate = contractValue > 100_000 ? 0.003 : 0.006;
    minFee = 40;
  }

  const pctBrokerage = contractValue * brokerageRate;
  const brokerage = Math.max(minFee, pctBrokerage);
  const minimumFeeApplied = minFee > pctBrokerage;
  const clearingFee = Math.min(1000, contractValue * 0.0003);
  const stampDuty = Math.min(1000, Math.ceil(contractValue / 1000));
  const totalFees = brokerage + clearingFee + stampDuty;

  return { brokerageRate, minimumFeeApplied, brokerage, clearingFee, stampDuty, totalFees };
}

/** Pick integer lots >= 1 so contract value (lots * 100 * price) is closest to RM1,000. */
export function defaultLotsForPrice(price: number | null | undefined): number {
  if (price === null || price === undefined || !Number.isFinite(price) || price <= 0) {
    return 1;
  }
  return Math.max(1, Math.round(1000 / (price * 100)));
}

export function calculateBuyCost(input: BuyCostInput): BuyCostBreakdown {
  const rawPrice = input.price;
  const rawLots = input.lots;
  const price =
    rawPrice !== null && rawPrice !== undefined && Number.isFinite(rawPrice) && rawPrice > 0
      ? rawPrice
      : 0;
  const lots =
    rawLots !== null && rawLots !== undefined && Number.isFinite(rawLots) && rawLots > 0
      ? Math.floor(rawLots)
      : 0;

  if (price <= 0 || lots <= 0) {
    return {
      valid: false,
      shares: 0,
      contractValue: 0,
      brokerageRate: 0,
      minimumFeeApplied: false,
      brokerage: 0,
      clearingFee: 0,
      stampDuty: 0,
      totalFees: 0,
      totalCost: 0,
      feePct: 0,
      breakEvenPrice: 0,
      breakEvenInclSell: 0,
      roundTripFees: 0,
      annualDividend: null,
      feesVsDividendPct: null,
      netYear1Dividend: null,
      netYear1YieldPct: null,
      feePaybackYears: null,
      feePaybackMonths: null,
      roundTripPaybackYears: null,
      costPaybackYears: null,
      verdictLevel: 'empty',
      verdictText: 'Enter valid price and lots (≥ 1) to estimate buy cost.',
    };
  }

  const shares = lots * 100;
  const contractValue = price * shares;

  const { brokerageRate, minimumFeeApplied, brokerage, clearingFee, stampDuty, totalFees } =
    computeLegFees(contractValue, input.accountType);

  const totalCost = contractValue + totalFees;
  const feePct = (totalFees / contractValue) * 100;
  const breakEvenPrice = totalCost / shares;

  // Estimate sell-side fees at approximate round-trip contract value so Net Sell Proceeds == Total Cost
  const approxSellValue = totalCost + totalFees;
  const sellFees = computeLegFees(approxSellValue, input.accountType).totalFees;
  const breakEvenInclSell = (totalCost + sellFees) / shares;
  const roundTripFees = totalFees + sellFees;

  const rawYield = input.dividendYieldPct;
  const hasYield =
    rawYield !== null && rawYield !== undefined && Number.isFinite(rawYield) && rawYield > 0;
  const annualDividend = hasYield ? contractValue * (rawYield / 100) : null;
  const feesVsDividendPct =
    annualDividend !== null && annualDividend > 0 ? (totalFees / annualDividend) * 100 : null;
  const netYear1Dividend = annualDividend !== null ? annualDividend - totalFees : null;
  const netYear1YieldPct =
    netYear1Dividend !== null && totalCost > 0 ? (netYear1Dividend / totalCost) * 100 : null;
  const feePaybackYears =
    annualDividend !== null && annualDividend > 0 ? totalFees / annualDividend : null;
  const feePaybackMonths = feePaybackYears !== null ? feePaybackYears * 12 : null;
  const roundTripPaybackYears =
    annualDividend !== null && annualDividend > 0 ? roundTripFees / annualDividend : null;
  const costPaybackYears =
    annualDividend !== null && annualDividend > 0 ? totalCost / annualDividend : null;

  let verdictLevel: FeeVerdictLevel;
  let verdictText: string;

  if (feePct >= 1.5) {
    verdictLevel = 'high';
    verdictText =
      input.accountType === 'offline'
        ? 'Offline RM40 minimum creates severe fee drag — switch to Online Cash Upfront & consider more lots.'
        : 'Fee drag is high — consider more lots in one trade';
  } else if (feePct >= 1.0) {
    verdictLevel = 'acceptable';
    verdictText =
      input.accountType === 'offline'
        ? 'Offline remisier fee drag is acceptable here, though Online Cash Upfront is cheaper.'
        : 'Fee drag is acceptable';
  } else {
    verdictLevel = 'low';
    verdictText = 'Fee drag is low';
  }

  return {
    valid: true,
    shares,
    contractValue,
    brokerageRate,
    minimumFeeApplied,
    brokerage,
    clearingFee,
    stampDuty,
    totalFees,
    totalCost,
    feePct,
    breakEvenPrice,
    breakEvenInclSell,
    roundTripFees,
    annualDividend,
    feesVsDividendPct,
    netYear1Dividend,
    netYear1YieldPct,
    feePaybackYears,
    feePaybackMonths,
    roundTripPaybackYears,
    costPaybackYears,
    verdictLevel,
    verdictText,
  };
}
