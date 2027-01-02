import gatesJson from '../../../../../config/gates.json';

export interface ApprovedGateConfig {
  readonly pillars: {
    readonly roeMin: number;
    readonly revCagrMin: number;
    readonly epsCagrMin: number;
    readonly profitableYearsMin: number;
    readonly deMax: number;
    readonly mcapMinRM: number;
  };
  readonly valuation: {
    readonly perMax: number;
    readonly yieldMin: number;
    readonly yieldMax: number;
    readonly payoutMin: number;
    readonly payoutMax: number;
    readonly pntaMax: number;
  };
}

export const APPROVED_GATES: ApprovedGateConfig = gatesJson;
