/**
 * Quarterly & Year-to-Date Payroll Tax Requirements aggregation,
 * accountant CSV export, and printable PDF HTML packet generator.
 *
 * Pure module (no DB imports) so it can be unit-tested directly and
 * reused across storage, API routes, CSV exports, and PDF rendering.
 *
 * All monetary amounts are integer cents.
 */

import type {
  PayrollTaxAgencyBucket,
  PayrollTaxRemittance,
  PayrollTaxRemittanceDeposit,
  PayrollTaxRemittanceStatus,
} from "@shared/schema";

export type TaxJurisdictionGroup = 'federal' | 'state';

export interface TaxAgencyMeta {
  bucket: PayrollTaxAgencyBucket;
  jurisdiction: TaxJurisdictionGroup;
  agencyName: string;
  shortName: string;
  formReference: string;
  portalUrl: string;
  portalLabel: string;
}

export const TAX_AGENCY_ORDER: readonly PayrollTaxAgencyBucket[] = [
  'irs-941',
  'irs-futa',
  'wa-esd',
  'state-other',
] as const;

export const TAX_AGENCY_META: Record<PayrollTaxAgencyBucket, TaxAgencyMeta> = {
  'irs-941': {
    bucket: 'irs-941',
    jurisdiction: 'federal',
    agencyName: 'IRS — Federal 941 (FIT, SS & Medicare)',
    shortName: 'IRS 941',
    formReference: 'Form 941',
    portalUrl: 'https://www.eftps.gov',
    portalLabel: 'EFTPS (eftps.gov)',
  },
  'irs-futa': {
    bucket: 'irs-futa',
    jurisdiction: 'federal',
    agencyName: 'IRS — Federal Unemployment (FUTA)',
    shortName: 'IRS FUTA',
    formReference: 'Form 940',
    portalUrl: 'https://www.eftps.gov',
    portalLabel: 'EFTPS (eftps.gov)',
  },
  'wa-esd': {
    bucket: 'wa-esd',
    jurisdiction: 'state',
    agencyName: 'WA ESD — PFML, WA Cares & SUTA',
    shortName: 'WA ESD',
    formReference: 'WA ESD Quarterly Report',
    portalUrl: 'https://esd.wa.gov/employer-taxes',
    portalLabel: 'ESD Employer Portal (esd.wa.gov)',
  },
  'state-other': {
    bucket: 'state-other',
    jurisdiction: 'state',
    agencyName: 'Other State & Local Tax Agencies',
    shortName: 'Other State',
    formReference: 'State Withholding / SUTA',
    portalUrl: '',
    portalLabel: 'State revenue department portal',
  },
};

export interface RawFinalizedRunItem {
  runId: string;
  payDate: string; // YYYY-MM-DD
  periodStart: string;
  periodEnd: string;
  runType: string; // 'regular' | 'bonus' | 'reversal'
  employeeId: string;
  employeeType: string; // 'w2' | '1099'
  grossCents: number;
  breakdown: any;
}

export interface TaxLineDetail {
  label: string;
  employeeCents: number;
  employerCents: number;
  totalCents: number;
}

export interface TaxRemittanceDepositSummary {
  id: string;
  remittanceId: string;
  amountCents: number;
  paymentDate: string;
  confirmationReference: string | null;
  notes: string | null;
  recordedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaxRemittanceSummary {
  id: string;
  taxYear: number;
  quarter: number;
  agencyBucket: PayrollTaxAgencyBucket;
  status: PayrollTaxRemittanceStatus;
  amountPaidCents: number;
  paymentDate: string | null;
  confirmationReference: string | null;
  notes: string | null;
  recordedBy: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  updatedAt: string;
}

export interface AgencyRequirementRow {
  quarter: number;
  agencyBucket: PayrollTaxAgencyBucket;
  jurisdiction: TaxJurisdictionGroup;
  agencyName: string;
  shortName: string;
  formReference: string;
  portalUrl: string;
  portalLabel: string;
  employeeCents: number;
  employerCents: number;
  totalReservedCents: number;
  remittance: TaxRemittanceSummary | null;
  deposits: TaxRemittanceDepositSummary[];
  status: PayrollTaxRemittanceStatus;
  amountPaidCents: number;
  balanceCents: number; // totalReservedCents - amountPaidCents
  lines: TaxLineDetail[];
}

export interface PayDateBreakdownRow {
  runId: string;
  payDate: string;
  quarter: number;
  periodStart: string;
  periodEnd: string;
  runType: string;
  employeeCount: number;
  grossWagesCents: number;
  federal941EmployeeCents: number;
  federal941EmployerCents: number;
  federal941TotalCents: number;
  federalFutaCents: number;
  stateWaEsdEmployeeCents: number;
  stateWaEsdEmployerCents: number;
  stateWaEsdTotalCents: number;
  stateOtherEmployeeCents: number;
  stateOtherEmployerCents: number;
  stateOtherTotalCents: number;
  totalFederalCents: number;
  totalStateCents: number;
  totalTaxCents: number;
}

export interface JurisdictionReconciliationSummary {
  employeeCents: number;
  employerCents: number;
  reservedCents: number;
  paidCents: number;
  verifiedCents: number;
  balanceCents: number;
}

export interface TaxRequirementsReport {
  year: number;
  quarter: number | null;
  periodLabel: string;
  window: { startDate: string; endDate: string };
  ytdSummary: {
    federal: JurisdictionReconciliationSummary;
    state: JurisdictionReconciliationSummary;
    combined: JurisdictionReconciliationSummary;
    remittanceCounts: {
      total: number;
      unpaid: number;
      partiallyPaid: number;
      paid: number;
      verified: number;
    };
  };
  periodSummary: {
    federal: JurisdictionReconciliationSummary;
    state: JurisdictionReconciliationSummary;
    combined: JurisdictionReconciliationSummary;
  };
  agencyRows: AgencyRequirementRow[];
  payDateRows: PayDateBreakdownRow[];
}

/** Match Additional Medicare regardless of apostrophe or full spelling. */
export function isAdditionalMedicareLabel(label: string): boolean {
  const l = label.toLowerCase();
  return l.includes('medicare') && (l.includes('add') || l.includes('additional'));
}

/** Classify a payroll breakdown tax line label into its remittance agency bucket. */
export function classifyTaxBucket(label: string): PayrollTaxAgencyBucket {
  const l = label.toLowerCase().trim();
  if (l === 'futa' || l.startsWith('futa ')) return 'irs-futa';
  if (
    l.includes('federal income tax') ||
    l.includes('social security') ||
    l === 'medicare' ||
    isAdditionalMedicareLabel(l) ||
    l.includes('employer ss') ||
    l.includes('employer medicare')
  ) {
    return 'irs-941';
  }
  if (
    l.includes('washington') ||
    l.includes('us-wa') ||
    /\bwa\b/.test(l) ||
    l.includes('pfml') ||
    l.includes('paid family') ||
    l.includes('cares')
  ) {
    return 'wa-esd';
  }
  return 'state-other';
}

export interface ExtractedTaxLine {
  label: string;
  side: 'employee' | 'employer';
  bucket: PayrollTaxAgencyBucket;
  amountCents: number; // positive for regular/bonus, negative for reversal
}

/**
 * Extract signed tax lines from a payroll run item breakdown.
 * Reversal runs store the original breakdown under `breakdown.original`
 * and unwind liabilities with a negative sign.
 */
export function extractTaxBreakdownLines(breakdown: any, runType?: string): ExtractedTaxLine[] {
  const isReversal = runType === 'reversal' || Boolean(breakdown?.reversalOf);
  const rawLines: Array<{ category?: string; label?: string; amountCents?: number }> =
    isReversal && Array.isArray(breakdown?.original?.lines)
      ? breakdown.original.lines
      : Array.isArray(breakdown?.lines)
        ? breakdown.lines
        : [];
  const sign = isReversal ? -1 : 1;

  const out: ExtractedTaxLine[] = [];
  for (const line of rawLines) {
    if (line.category !== 'employee_tax' && line.category !== 'employer_tax') continue;
    const label = String(line.label ?? '').trim();
    if (!label) continue;
    const cents = Math.abs(Number(line.amountCents ?? 0)) * sign;
    if (cents === 0) continue;
    out.push({
      label,
      side: line.category === 'employee_tax' ? 'employee' : 'employer',
      bucket: classifyTaxBucket(label),
      amountCents: cents,
    });
  }
  return out;
}

export function quarterOfDate(dateStr: string): number {
  const month = Number(String(dateStr).slice(5, 7));
  if (!Number.isFinite(month) || month < 1 || month > 12) return 1;
  return Math.floor((month - 1) / 3) + 1;
}

export function quarterDateWindow(year: number, quarter: number | null): {
  startDate: string;
  endDate: string;
  periodLabel: string;
} {
  if (quarter == null) {
    return {
      startDate: `${year}-01-01`,
      endDate: `${year}-12-31`,
      periodLabel: `${year} Full Year (YTD)`,
    };
  }
  const months = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
  return {
    startDate: `${year}-${String(startMonth).padStart(2, '0')}-01`,
    endDate: `${year}-${String(endMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    periodLabel: `${year} Q${quarter} (${months[quarter - 1]})`,
  };
}

function emptyJurisdictionSummary(): JurisdictionReconciliationSummary {
  return {
    employeeCents: 0,
    employerCents: 0,
    reservedCents: 0,
    paidCents: 0,
    verifiedCents: 0,
    balanceCents: 0,
  };
}

function summarizeRows(rows: AgencyRequirementRow[]) {
  const federal = emptyJurisdictionSummary();
  const state = emptyJurisdictionSummary();
  for (const r of rows) {
    const target = r.jurisdiction === 'federal' ? federal : state;
    target.employeeCents += r.employeeCents;
    target.employerCents += r.employerCents;
    target.reservedCents += r.totalReservedCents;
    target.paidCents += r.amountPaidCents;
    if (r.status === 'verified') {
      target.verifiedCents += r.amountPaidCents;
    }
    target.balanceCents += r.balanceCents;
  }
  const combined: JurisdictionReconciliationSummary = {
    employeeCents: federal.employeeCents + state.employeeCents,
    employerCents: federal.employerCents + state.employerCents,
    reservedCents: federal.reservedCents + state.reservedCents,
    paidCents: federal.paidCents + state.paidCents,
    verifiedCents: federal.verifiedCents + state.verifiedCents,
    balanceCents: federal.balanceCents + state.balanceCents,
  };
  return { federal, state, combined };
}

/**
 * Canonical status derivation for a quarterly agency remittance bucket.
 * - No deposits / $0 paid -> 'unpaid'
 * - Positive deposits below reserved liability -> 'partially_paid'
 * - Cumulative deposits >= reserved liability (or $0 reserved with positive deposit):
 *   stays 'verified' if explicitly verified, otherwise 'paid'.
 */
export function deriveRemittanceStatus(params: {
  totalReservedCents: number;
  amountPaidCents: number;
  storedStatus?: PayrollTaxRemittanceStatus | null;
}): PayrollTaxRemittanceStatus {
  const { totalReservedCents, amountPaidCents, storedStatus } = params;
  if (amountPaidCents <= 0) return 'unpaid';
  if (totalReservedCents > 0 && amountPaidCents < totalReservedCents) {
    return 'partially_paid';
  }
  return storedStatus === 'verified' ? 'verified' : 'paid';
}

function toDepositSummary(d: PayrollTaxRemittanceDeposit): TaxRemittanceDepositSummary {
  return {
    id: d.id,
    remittanceId: d.remittanceId,
    amountCents: d.amountCents,
    paymentDate: d.paymentDate,
    confirmationReference: d.confirmationReference ?? null,
    notes: d.notes ?? null,
    recordedBy: d.recordedBy ?? null,
    createdAt: d.createdAt ? new Date(d.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: d.updatedAt ? new Date(d.updatedAt).toISOString() : new Date().toISOString(),
  };
}

function toRemittanceSummary(r: PayrollTaxRemittance): TaxRemittanceSummary {
  return {
    id: r.id,
    taxYear: r.taxYear,
    quarter: r.quarter,
    agencyBucket: r.agencyBucket as PayrollTaxAgencyBucket,
    status: r.status as PayrollTaxRemittanceStatus,
    amountPaidCents: r.amountPaidCents,
    paymentDate: r.paymentDate ?? null,
    confirmationReference: r.confirmationReference ?? null,
    notes: r.notes ?? null,
    recordedBy: r.recordedBy ?? null,
    verifiedBy: r.verifiedBy ?? null,
    verifiedAt: r.verifiedAt ? new Date(r.verifiedAt).toISOString() : null,
    updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : new Date().toISOString(),
  };
}

/**
 * Aggregate finalized run items for a calendar year together with recorded
 * tax remittances (and their individual deposit entries) into a quarterly or
 * full-year reconciliation report.
 */
export function buildTaxRequirementsReport(params: {
  year: number;
  quarter: number | null;
  runItems: RawFinalizedRunItem[];
  remittances: PayrollTaxRemittance[];
  deposits?: PayrollTaxRemittanceDeposit[];
}): TaxRequirementsReport {
  const { year, quarter, runItems, remittances, deposits = [] } = params;
  const { startDate, endDate, periodLabel } = quarterDateWindow(year, quarter);

  // Group deposits by remittanceId, sorted chronologically
  const depositsByRemitId = new Map<string, TaxRemittanceDepositSummary[]>();
  for (const d of deposits) {
    const summary = toDepositSummary(d);
    const list = depositsByRemitId.get(d.remittanceId) ?? [];
    list.push(summary);
    depositsByRemitId.set(d.remittanceId, list);
  }
  for (const list of Array.from(depositsByRemitId.values())) {
    list.sort((a, b) =>
      a.paymentDate.localeCompare(b.paymentDate) ||
      a.createdAt.localeCompare(b.createdAt) ||
      a.id.localeCompare(b.id),
    );
  }

  // Map remittances by "Q:<bucket>"
  const remitMap = new Map<string, TaxRemittanceSummary>();
  for (const r of remittances) {
    if (r.taxYear !== year) continue;
    remitMap.set(`${r.quarter}:${r.agencyBucket}`, toRemittanceSummary(r));
  }

  // Per-(quarter, agencyBucket) accumulator across the full year
  type BucketAcc = {
    quarter: number;
    bucket: PayrollTaxAgencyBucket;
    employeeCents: number;
    employerCents: number;
    lines: Map<string, { employeeCents: number; employerCents: number }>;
  };
  const bucketMap = new Map<string, BucketAcc>();

  const ensureBucket = (q: number, bucket: PayrollTaxAgencyBucket): BucketAcc => {
    const key = `${q}:${bucket}`;
    let acc = bucketMap.get(key);
    if (!acc) {
      acc = { quarter: q, bucket, employeeCents: 0, employerCents: 0, lines: new Map() };
      bucketMap.set(key, acc);
    }
    return acc;
  };

  // Per-run pay-date accumulator (only for the selected period)
  type RunAcc = {
    runId: string;
    payDate: string;
    quarter: number;
    periodStart: string;
    periodEnd: string;
    runType: string;
    employeeIds: Set<string>;
    grossWagesCents: number;
    federal941EmployeeCents: number;
    federal941EmployerCents: number;
    federalFutaCents: number;
    stateWaEsdEmployeeCents: number;
    stateWaEsdEmployerCents: number;
    stateOtherEmployeeCents: number;
    stateOtherEmployerCents: number;
  };
  const runMap = new Map<string, RunAcc>();

  for (const item of runItems) {
    // Only W-2 items carry payroll tax withholdings & employer payroll taxes.
    if (item.employeeType !== 'w2') continue;
    const itemQuarter = quarterOfDate(item.payDate);
    const taxLines = extractTaxBreakdownLines(item.breakdown, item.runType);

    for (const tl of taxLines) {
      const acc = ensureBucket(itemQuarter, tl.bucket);
      if (tl.side === 'employee') acc.employeeCents += tl.amountCents;
      else acc.employerCents += tl.amountCents;
      const lineAcc = acc.lines.get(tl.label) ?? { employeeCents: 0, employerCents: 0 };
      if (tl.side === 'employee') lineAcc.employeeCents += tl.amountCents;
      else lineAcc.employerCents += tl.amountCents;
      acc.lines.set(tl.label, lineAcc);
    }

    if (quarter === null || itemQuarter === quarter) {
      let racc = runMap.get(item.runId);
      if (!racc) {
        racc = {
          runId: item.runId,
          payDate: item.payDate,
          quarter: itemQuarter,
          periodStart: item.periodStart,
          periodEnd: item.periodEnd,
          runType: item.runType,
          employeeIds: new Set(),
          grossWagesCents: 0,
          federal941EmployeeCents: 0,
          federal941EmployerCents: 0,
          federalFutaCents: 0,
          stateWaEsdEmployeeCents: 0,
          stateWaEsdEmployerCents: 0,
          stateOtherEmployeeCents: 0,
          stateOtherEmployerCents: 0,
        };
        runMap.set(item.runId, racc);
      }
      racc.employeeIds.add(item.employeeId);
      racc.grossWagesCents += item.grossCents;
      for (const tl of taxLines) {
        if (tl.bucket === 'irs-941') {
          if (tl.side === 'employee') racc.federal941EmployeeCents += tl.amountCents;
          else racc.federal941EmployerCents += tl.amountCents;
        } else if (tl.bucket === 'irs-futa') {
          racc.federalFutaCents += tl.amountCents;
        } else if (tl.bucket === 'wa-esd') {
          if (tl.side === 'employee') racc.stateWaEsdEmployeeCents += tl.amountCents;
          else racc.stateWaEsdEmployerCents += tl.amountCents;
        } else {
          if (tl.side === 'employee') racc.stateOtherEmployeeCents += tl.amountCents;
          else racc.stateOtherEmployerCents += tl.amountCents;
        }
      }
    }
  }

  // Ensure any recorded remittance also appears even if its quarter has $0 payroll runs
  for (const r of Array.from(remitMap.values())) {
    ensureBucket(r.quarter, r.agencyBucket);
  }

  // Build all YTD agency rows
  const allYtdRows: AgencyRequirementRow[] = Array.from(bucketMap.values())
    .map(acc => {
      const meta = TAX_AGENCY_META[acc.bucket] ?? TAX_AGENCY_META['state-other'];
      const totalReservedCents = acc.employeeCents + acc.employerCents;
      const rawRemittance = remitMap.get(`${acc.quarter}:${acc.bucket}`) ?? null;
      const rowDeposits = rawRemittance ? (depositsByRemitId.get(rawRemittance.id) ?? []) : [];
      const amountPaidCents = rowDeposits.length > 0
        ? rowDeposits.reduce((sum, d) => sum + d.amountCents, 0)
        : (rawRemittance?.amountPaidCents ?? 0);
      const status = deriveRemittanceStatus({
        totalReservedCents,
        amountPaidCents,
        storedStatus: rawRemittance?.status ?? null,
      });
      const latestDeposit = rowDeposits.length > 0 ? rowDeposits[rowDeposits.length - 1] : null;
      const remittance: TaxRemittanceSummary | null = rawRemittance
        ? {
            ...rawRemittance,
            status,
            amountPaidCents,
            paymentDate: latestDeposit?.paymentDate ?? rawRemittance.paymentDate,
            confirmationReference: latestDeposit?.confirmationReference ?? rawRemittance.confirmationReference,
          }
        : null;
      const balanceCents = totalReservedCents - amountPaidCents;
      const lines: TaxLineDetail[] = Array.from(acc.lines.entries())
        .map(([label, v]) => ({
          label,
          employeeCents: v.employeeCents,
          employerCents: v.employerCents,
          totalCents: v.employeeCents + v.employerCents,
        }))
        .filter(l => l.totalCents !== 0 || l.employeeCents !== 0 || l.employerCents !== 0)
        .sort((a, b) => Math.abs(b.totalCents) - Math.abs(a.totalCents));

      return {
        quarter: acc.quarter,
        agencyBucket: acc.bucket,
        jurisdiction: meta.jurisdiction,
        agencyName: meta.agencyName,
        shortName: meta.shortName,
        formReference: meta.formReference,
        portalUrl: meta.portalUrl,
        portalLabel: meta.portalLabel,
        employeeCents: acc.employeeCents,
        employerCents: acc.employerCents,
        totalReservedCents,
        remittance,
        deposits: rowDeposits,
        status,
        amountPaidCents,
        balanceCents,
        lines,
      };
    })
    .filter(r => r.totalReservedCents !== 0 || r.remittance !== null)
    .sort((a, b) => {
      if (a.quarter !== b.quarter) return a.quarter - b.quarter;
      return TAX_AGENCY_ORDER.indexOf(a.agencyBucket) - TAX_AGENCY_ORDER.indexOf(b.agencyBucket);
    });

  const periodAgencyRows = quarter === null
    ? allYtdRows
    : allYtdRows.filter(r => r.quarter === quarter);

  const payDateRows: PayDateBreakdownRow[] = Array.from(runMap.values())
    .map(r => {
      const federal941TotalCents = r.federal941EmployeeCents + r.federal941EmployerCents;
      const stateWaEsdTotalCents = r.stateWaEsdEmployeeCents + r.stateWaEsdEmployerCents;
      const stateOtherTotalCents = r.stateOtherEmployeeCents + r.stateOtherEmployerCents;
      const totalFederalCents = federal941TotalCents + r.federalFutaCents;
      const totalStateCents = stateWaEsdTotalCents + stateOtherTotalCents;
      return {
        runId: r.runId,
        payDate: r.payDate,
        quarter: r.quarter,
        periodStart: r.periodStart,
        periodEnd: r.periodEnd,
        runType: r.runType,
        employeeCount: r.employeeIds.size,
        grossWagesCents: r.grossWagesCents,
        federal941EmployeeCents: r.federal941EmployeeCents,
        federal941EmployerCents: r.federal941EmployerCents,
        federal941TotalCents,
        federalFutaCents: r.federalFutaCents,
        stateWaEsdEmployeeCents: r.stateWaEsdEmployeeCents,
        stateWaEsdEmployerCents: r.stateWaEsdEmployerCents,
        stateWaEsdTotalCents,
        stateOtherEmployeeCents: r.stateOtherEmployeeCents,
        stateOtherEmployerCents: r.stateOtherEmployerCents,
        stateOtherTotalCents,
        totalFederalCents,
        totalStateCents,
        totalTaxCents: totalFederalCents + totalStateCents,
      };
    })
    .sort((a, b) => a.payDate.localeCompare(b.payDate) || a.runId.localeCompare(b.runId));

  const ytdTotals = summarizeRows(allYtdRows);
  const periodTotals = summarizeRows(periodAgencyRows);

  const remittanceCounts = {
    total: allYtdRows.length,
    unpaid: allYtdRows.filter(r => r.status === 'unpaid').length,
    partiallyPaid: allYtdRows.filter(r => r.status === 'partially_paid').length,
    paid: allYtdRows.filter(r => r.status === 'paid').length,
    verified: allYtdRows.filter(r => r.status === 'verified').length,
  };

  return {
    year,
    quarter,
    periodLabel,
    window: { startDate, endDate },
    ytdSummary: {
      ...ytdTotals,
      remittanceCounts,
    },
    periodSummary: periodTotals,
    agencyRows: periodAgencyRows,
    payDateRows,
  };
}

// ---- Formatting & escaping helpers ----

const usd = (cents: number) => (cents / 100).toFixed(2);

const usdFmt = (cents: number) => {
  const neg = cents < 0;
  const abs = Math.abs(cents) / 100;
  const str = abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return neg ? `-$${str}` : `$${str}`;
};

// Neutralize CSV formula injection on text cells (Excel / Google Sheets).
const csvText = (v: any) => {
  let s = v == null ? '' : String(v);
  if (s.length > 0 && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Numeric USD cells stay parseable as numbers in Excel/Sheets (never formula-prefixed).
const csvNum = (cents: number) => usd(cents);

const htmlEsc = (v: any) => {
  const s = v == null ? '' : String(v);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const statusLabel = (s: PayrollTaxRemittanceStatus) =>
  s === 'verified'
    ? 'Verified'
    : s === 'paid'
      ? 'Paid'
      : s === 'partially_paid'
        ? 'Partially Paid'
        : 'Unpaid';

/**
 * Render the quarterly or full-year Federal & State tax requirements as a
 * spreadsheet-safe CSV for Excel / Google Sheets accountant cross-check.
 */
export function renderTaxRequirementsCsv(
  report: TaxRequirementsReport,
  opts: { tenantName: string; generatedAt?: string },
): string {
  const generated = opts.generatedAt ?? new Date().toISOString().slice(0, 10);
  const rows: string[] = [];

  rows.push([csvText('Employer'), csvText(opts.tenantName)].join(','));
  rows.push([csvText('Report'), csvText('Payroll Tax Requirements & Remittance Reconciliation')].join(','));
  rows.push([csvText('Period'), csvText(report.periodLabel)].join(','));
  rows.push([csvText('Date Window'), csvText(`${report.window.startDate} to ${report.window.endDate}`)].join(','));
  rows.push([csvText('Generated'), csvText(generated)].join(','));
  rows.push('');

  // Section 1: Period Reconciliation Summary
  rows.push(csvText('SECTION 1 — PERIOD RECONCILIATION SUMMARY'));
  rows.push([
    'Jurisdiction',
    'Employee Withheld ($)',
    'Employer Portion ($)',
    'Total Reserved ($)',
    'Amount Paid ($)',
    'Verified Paid ($)',
    'Balance / Variance ($)',
  ].map(csvText).join(','));

  const addSummaryRow = (label: string, s: JurisdictionReconciliationSummary) => {
    rows.push([
      csvText(label),
      csvNum(s.employeeCents),
      csvNum(s.employerCents),
      csvNum(s.reservedCents),
      csvNum(s.paidCents),
      csvNum(s.verifiedCents),
      csvNum(s.balanceCents),
    ].join(','));
  };
  addSummaryRow('Federal (IRS 941 + FUTA)', report.periodSummary.federal);
  addSummaryRow('State (WA ESD + Other State)', report.periodSummary.state);
  addSummaryRow('Total Combined', report.periodSummary.combined);
  rows.push('');

  // Section 2: Agency Requirements & Payment Confirmations
  rows.push(csvText('SECTION 2 — AGENCY REQUIREMENTS & PAYMENT CONFIRMATIONS'));
  rows.push([
    'Quarter',
    'Jurisdiction',
    'Agency',
    'Form',
    'Employee Withheld ($)',
    'Employer Portion ($)',
    'Total Reserved ($)',
    'Status',
    'Amount Paid ($)',
    'Balance / Variance ($)',
    'Payment Date',
    'Confirmation Reference',
    'Notes',
  ].map(csvText).join(','));

  for (const r of report.agencyRows) {
    const refs = r.deposits.length > 0
      ? r.deposits.map(d => d.confirmationReference).filter(Boolean).join('; ')
      : (r.remittance?.confirmationReference ?? '');
    const dateLabel = r.deposits.length > 1
      ? `${r.deposits.length} deposits (latest ${r.deposits[r.deposits.length - 1].paymentDate})`
      : (r.deposits[0]?.paymentDate ?? r.remittance?.paymentDate ?? '');
    rows.push([
      csvText(`Q${r.quarter}`),
      csvText(r.jurisdiction === 'federal' ? 'Federal' : 'State'),
      csvText(r.agencyName),
      csvText(r.formReference),
      csvNum(r.employeeCents),
      csvNum(r.employerCents),
      csvNum(r.totalReservedCents),
      csvText(statusLabel(r.status)),
      csvNum(r.amountPaidCents),
      csvNum(r.balanceCents),
      csvText(dateLabel),
      csvText(refs),
      csvText(r.remittance?.notes ?? ''),
    ].join(','));
  }
  rows.push('');

  // Section 2B: Individual Tax Deposit Ledger (when deposits are logged)
  const hasAnyDeposits = report.agencyRows.some(r => r.deposits.length > 0);
  if (hasAnyDeposits) {
    rows.push(csvText('SECTION 2B — INDIVIDUAL TAX DEPOSIT LEDGER'));
    rows.push([
      'Quarter',
      'Agency',
      'Deposit Date',
      'Amount ($)',
      'Confirmation Reference',
      'Notes',
    ].map(csvText).join(','));
    for (const r of report.agencyRows) {
      for (const d of r.deposits) {
        rows.push([
          csvText(`Q${r.quarter}`),
          csvText(r.shortName),
          csvText(d.paymentDate),
          csvNum(d.amountCents),
          csvText(d.confirmationReference ?? ''),
          csvText(d.notes ?? ''),
        ].join(','));
      }
    }
    rows.push('');
  }

  // Section 3: Tax Line Item Detail
  rows.push(csvText('SECTION 3 — TAX LINE ITEM DETAIL BY AGENCY'));
  rows.push([
    'Quarter',
    'Agency',
    'Tax Line',
    'Employee Withheld ($)',
    'Employer Portion ($)',
    'Total ($)',
  ].map(csvText).join(','));

  for (const r of report.agencyRows) {
    for (const l of r.lines) {
      rows.push([
        csvText(`Q${r.quarter}`),
        csvText(r.shortName),
        csvText(l.label),
        csvNum(l.employeeCents),
        csvNum(l.employerCents),
        csvNum(l.totalCents),
      ].join(','));
    }
  }
  rows.push('');

  // Section 4: Pay-Date Breakdown
  rows.push(csvText('SECTION 4 — PAY-DATE BREAKDOWN (FINALIZED RUNS)'));
  rows.push([
    'Pay Date',
    'Quarter',
    'Period Start',
    'Period End',
    'Run Type',
    'W-2 Employees',
    'Gross Wages ($)',
    'IRS 941 Employee ($)',
    'IRS 941 Employer ($)',
    'IRS 941 Total ($)',
    'IRS FUTA ($)',
    'WA ESD Employee ($)',
    'WA ESD Employer ($)',
    'WA ESD Total ($)',
    'Other State Employee ($)',
    'Other State Employer ($)',
    'Other State Total ($)',
    'Total Federal ($)',
    'Total State ($)',
    'Total Taxes ($)',
  ].map(csvText).join(','));

  for (const p of report.payDateRows) {
    rows.push([
      csvText(p.payDate),
      csvText(`Q${p.quarter}`),
      csvText(p.periodStart),
      csvText(p.periodEnd),
      csvText(p.runType),
      String(p.employeeCount),
      csvNum(p.grossWagesCents),
      csvNum(p.federal941EmployeeCents),
      csvNum(p.federal941EmployerCents),
      csvNum(p.federal941TotalCents),
      csvNum(p.federalFutaCents),
      csvNum(p.stateWaEsdEmployeeCents),
      csvNum(p.stateWaEsdEmployerCents),
      csvNum(p.stateWaEsdTotalCents),
      csvNum(p.stateOtherEmployeeCents),
      csvNum(p.stateOtherEmployerCents),
      csvNum(p.stateOtherTotalCents),
      csvNum(p.totalFederalCents),
      csvNum(p.totalStateCents),
      csvNum(p.totalTaxCents),
    ].join(','));
  }

  return rows.join('\n');
}

/**
 * Render a printable HTML accountant cross-check packet for PDF conversion.
 */
export function renderTaxRequirementsHtml(
  report: TaxRequirementsReport,
  opts: { tenantName: string; ein?: string; generatedAt?: string },
): string {
  const generated = opts.generatedAt ?? new Date().toISOString().slice(0, 10);
  const safeTenant = htmlEsc(opts.tenantName);
  const safeEin = opts.ein ? htmlEsc(opts.ein) : '';

  const badgeHtml = (s: PayrollTaxRemittanceStatus) => {
    const cls = s === 'verified'
      ? 'badge-verified'
      : s === 'paid'
        ? 'badge-paid'
        : s === 'partially_paid'
          ? 'badge-partial'
          : 'badge-unpaid';
    return `<span class="badge ${cls}">${statusLabel(s)}</span>`;
  };

  const renderPaymentRefCell = (r: AgencyRequirementRow) => {
    if (r.deposits.length > 0) {
      const items = r.deposits.map(d =>
        `<div class="sub"><strong>${htmlEsc(d.paymentDate)}</strong> &middot; ${usdFmt(d.amountCents)}${d.confirmationReference ? ` &middot; Ref: ${htmlEsc(d.confirmationReference)}` : ''}${d.notes ? ` (${htmlEsc(d.notes)})` : ''}</div>`,
      ).join('');
      const notesHtml = r.remittance?.notes
        ? `<div class="sub">${htmlEsc(r.remittance.notes)}</div>`
        : '';
      return `${r.deposits.length > 1 ? `<div><strong>${r.deposits.length} deposits</strong></div>` : ''}${items}${notesHtml}`;
    }
    return `
      ${r.remittance?.paymentDate ? htmlEsc(r.remittance.paymentDate) : '—'}
      ${r.remittance?.confirmationReference ? `<div class="sub">Ref: ${htmlEsc(r.remittance.confirmationReference)}</div>` : ''}
      ${r.remittance?.notes ? `<div class="sub">${htmlEsc(r.remittance.notes)}</div>` : ''}
    `;
  };

  const agencyRowsHtml = report.agencyRows.length === 0
    ? `<tr><td colspan="10" style="text-align:center;color:#666;padding:14px;">No finalized payroll tax liabilities recorded for this period.</td></tr>`
    : report.agencyRows.map(r => `
      <tr>
        <td>Q${r.quarter}</td>
        <td><strong>${htmlEsc(r.shortName)}</strong><div class="sub">${htmlEsc(r.formReference)}</div></td>
        <td>${r.jurisdiction === 'federal' ? 'Federal' : 'State'}</td>
        <td class="num">${usdFmt(r.employeeCents)}</td>
        <td class="num">${usdFmt(r.employerCents)}</td>
        <td class="num"><strong>${usdFmt(r.totalReservedCents)}</strong></td>
        <td>${badgeHtml(r.status)}</td>
        <td class="num">${usdFmt(r.amountPaidCents)}</td>
        <td class="num ${r.balanceCents > 0 ? 'warn' : r.balanceCents < 0 ? 'over' : ''}">${usdFmt(r.balanceCents)}</td>
        <td>${renderPaymentRefCell(r)}</td>
      </tr>
    `).join('');

  const lineItemsHtml = report.agencyRows.flatMap(r =>
    r.lines.map(l => `
      <tr>
        <td>Q${r.quarter}</td>
        <td>${htmlEsc(r.shortName)}</td>
        <td>${htmlEsc(l.label)}</td>
        <td class="num">${usdFmt(l.employeeCents)}</td>
        <td class="num">${usdFmt(l.employerCents)}</td>
        <td class="num">${usdFmt(l.totalCents)}</td>
      </tr>
    `),
  ).join('');

  const payDateHtml = report.payDateRows.length === 0
    ? `<tr><td colspan="10" style="text-align:center;color:#666;padding:12px;">No finalized payroll runs in this period.</td></tr>`
    : report.payDateRows.map(p => `
      <tr>
        <td>${htmlEsc(p.payDate)}</td>
        <td>Q${p.quarter}</td>
        <td>${htmlEsc(p.periodStart)} – ${htmlEsc(p.periodEnd)}</td>
        <td>${htmlEsc(p.runType)}</td>
        <td class="num">${p.employeeCount}</td>
        <td class="num">${usdFmt(p.grossWagesCents)}</td>
        <td class="num">${usdFmt(p.federal941TotalCents)}</td>
        <td class="num">${usdFmt(p.federalFutaCents)}</td>
        <td class="num">${usdFmt(p.totalStateCents)}</td>
        <td class="num"><strong>${usdFmt(p.totalTaxCents)}</strong></td>
      </tr>
    `).join('');

  const ps = report.periodSummary;
  const ys = report.ytdSummary;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Payroll Tax Requirements — ${htmlEsc(report.periodLabel)} — ${safeTenant}</title>
<style>
  @page { size: letter; margin: 0.45in; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 9.5pt; color: #111827; line-height: 1.35; }
  h1 { font-size: 15pt; margin: 0 0 3px; color: #0f172a; }
  h2 { font-size: 11pt; margin: 18px 0 6px; color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; }
  .meta { color: #475569; font-size: 8.5pt; margin-bottom: 14px; }
  .cards { display: flex; gap: 10px; margin-bottom: 14px; }
  .card { flex: 1; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
  .card-title { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; margin-bottom: 4px; font-weight: 600; }
  .card-main { font-size: 13pt; font-weight: 700; font-variant-numeric: tabular-nums; color: #0f172a; }
  .card-sub { font-size: 8pt; color: #475569; margin-top: 2px; font-variant-numeric: tabular-nums; }
  table { border-collapse: collapse; width: 100%; margin-top: 6px; font-size: 8.5pt; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 6px; vertical-align: top; }
  th { background: #f1f5f9; text-align: left; font-weight: 600; color: #1e293b; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tr.totals td { font-weight: 600; background: #f8fafc; }
  .sub { font-size: 7.5pt; color: #64748b; margin-top: 1px; }
  .warn { color: #b45309; font-weight: 600; }
  .over { color: #1d4ed8; font-weight: 600; }
  .badge { display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 7.5pt; font-weight: 600; }
  .badge-verified { background: #dcfce7; color: #166534; }
  .badge-paid { background: #dbeafe; color: #1e40af; }
  .badge-partial { background: #ffedd5; color: #9a3412; }
  .badge-unpaid { background: #fef3c7; color: #92400e; }
  .footer { margin-top: 18px; font-size: 8pt; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 8px; }
</style>
</head>
<body>
  <h1>Payroll Tax Requirements &amp; Remittance Reconciliation</h1>
  <div class="meta">
    <strong>${safeTenant}</strong>${safeEin ? ` &middot; EIN ${safeEin}` : ''}
    &middot; Period: <strong>${htmlEsc(report.periodLabel)}</strong> (${htmlEsc(report.window.startDate)} to ${htmlEsc(report.window.endDate)})
    &middot; Generated: ${htmlEsc(generated)}
  </div>

  <div class="cards">
    <div class="card">
      <div class="card-title">Federal Taxes (${htmlEsc(report.quarter ? `Q${report.quarter}` : 'YTD')})</div>
      <div class="card-main">${usdFmt(ps.federal.reservedCents)}</div>
      <div class="card-sub">Paid: ${usdFmt(ps.federal.paidCents)} &middot; Bal: ${usdFmt(ps.federal.balanceCents)}</div>
    </div>
    <div class="card">
      <div class="card-title">State Taxes (${htmlEsc(report.quarter ? `Q${report.quarter}` : 'YTD')})</div>
      <div class="card-main">${usdFmt(ps.state.reservedCents)}</div>
      <div class="card-sub">Paid: ${usdFmt(ps.state.paidCents)} &middot; Bal: ${usdFmt(ps.state.balanceCents)}</div>
    </div>
    <div class="card">
      <div class="card-title">Combined Period Total</div>
      <div class="card-main">${usdFmt(ps.combined.reservedCents)}</div>
      <div class="card-sub">EE: ${usdFmt(ps.combined.employeeCents)} &middot; ER: ${usdFmt(ps.combined.employerCents)}</div>
    </div>
    <div class="card">
      <div class="card-title">${report.year} Full-Year YTD Balance</div>
      <div class="card-main">${usdFmt(ys.combined.balanceCents)}</div>
      <div class="card-sub">Reserved: ${usdFmt(ys.combined.reservedCents)} &middot; Paid: ${usdFmt(ys.combined.paidCents)}</div>
    </div>
  </div>

  <h2>1. Agency Tax Requirements &amp; Payment Confirmations</h2>
  <table>
    <thead>
      <tr>
        <th>Qtr</th>
        <th>Agency</th>
        <th>Scope</th>
        <th class="num">Employee</th>
        <th class="num">Employer</th>
        <th class="num">Reserved</th>
        <th>Status</th>
        <th class="num">Paid</th>
        <th class="num">Balance</th>
        <th>Payment / Reference</th>
      </tr>
    </thead>
    <tbody>
      ${agencyRowsHtml}
      <tr class="totals">
        <td colspan="3">Period Total</td>
        <td class="num">${usdFmt(ps.combined.employeeCents)}</td>
        <td class="num">${usdFmt(ps.combined.employerCents)}</td>
        <td class="num">${usdFmt(ps.combined.reservedCents)}</td>
        <td></td>
        <td class="num">${usdFmt(ps.combined.paidCents)}</td>
        <td class="num">${usdFmt(ps.combined.balanceCents)}</td>
        <td></td>
      </tr>
    </tbody>
  </table>

  ${lineItemsHtml ? `
  <h2>2. Tax Line Item Breakdown</h2>
  <table>
    <thead>
      <tr>
        <th>Qtr</th>
        <th>Agency</th>
        <th>Tax Line</th>
        <th class="num">Employee Withheld</th>
        <th class="num">Employer Portion</th>
        <th class="num">Total</th>
      </tr>
    </thead>
    <tbody>
      ${lineItemsHtml}
    </tbody>
  </table>
  ` : ''}

  <h2>${lineItemsHtml ? '3' : '2'}. Pay-Date Breakdown (Finalized Payroll Runs)</h2>
  <table>
    <thead>
      <tr>
        <th>Pay Date</th>
        <th>Qtr</th>
        <th>Pay Period</th>
        <th>Type</th>
        <th class="num">W-2s</th>
        <th class="num">Gross Wages</th>
        <th class="num">IRS 941</th>
        <th class="num">FUTA</th>
        <th class="num">State</th>
        <th class="num">Total Tax</th>
      </tr>
    </thead>
    <tbody>
      ${payDateHtml}
    </tbody>
  </table>

  <div class="footer">
    Accountant cross-check packet generated from finalized payroll runs. Reconcile reserved totals against EFTPS, WA ESD, and state revenue confirmation receipts before filing quarterly returns.
  </div>
</body>
</html>`;
}

// ============================================================================
// Quarterly Tax Filing Due-Date Reminders (Pure Helpers)
// ============================================================================

export type TaxReminderStage = '14d' | '7d' | '3d';

export interface PriorQuarterTarget {
  taxYear: number;
  quarter: number;
  dueDate: string; // YYYY-MM-DD (Apr 30, Jul 31, Oct 31, or Jan 31)
  daysUntilDue: number;
  stage: TaxReminderStage | null; // null when outside the 0..14 day reminder window
}

export interface UnpaidTaxObligationsSummary {
  year: number;
  quarter: number;
  periodLabel: string;
  unpaidRows: AgencyRequirementRow[];
  federalUnpaidBalanceCents: number;
  stateUnpaidBalanceCents: number;
  totalUnpaidBalanceCents: number;
  finalizedRunCount: number;
}

/**
 * Standard US quarterly payroll tax filing & deposit due date:
 * last day of the month following each quarter end
 * (Q1 → Apr 30, Q2 → Jul 31, Q3 → Oct 31, Q4 → Jan 31 of next year).
 */
export function getQuarterlyDueDate(taxYear: number, quarter: number): string {
  if (!Number.isInteger(quarter) || quarter < 1 || quarter > 4) {
    throw new Error(`Invalid quarter: ${quarter}`);
  }
  switch (quarter) {
    case 1: return `${taxYear}-04-30`;
    case 2: return `${taxYear}-07-31`;
    case 3: return `${taxYear}-10-31`;
    case 4: return `${taxYear + 1}-01-31`;
    default: throw new Error(`Invalid quarter: ${quarter}`);
  }
}

function parseUtcDateMs(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) throw new Error(`Invalid YYYY-MM-DD date: ${dateStr}`);
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/**
 * Map days remaining until a quarterly due date to a deduplication stage:
 *   - 8..14 days remaining → '14d' (2-week notice)
 *   - 4..7 days remaining  → '7d'  (1-week notice)
 *   - 0..3 days remaining  → '3d'  (final / due-today notice)
 *   - < 0 or > 14 days     → null  (outside scheduled reminder window)
 */
export function getReminderStageForDaysUntilDue(daysUntilDue: number): TaxReminderStage | null {
  if (daysUntilDue < 0 || daysUntilDue > 14) return null;
  if (daysUntilDue <= 3) return '3d';
  if (daysUntilDue <= 7) return '7d';
  return '14d';
}

/**
 * Determine the most recently completed calendar quarter as of `asOfDate` (YYYY-MM-DD),
 * its statutory due date, days remaining, and scheduled reminder stage.
 */
export function getPriorCompletedQuarter(asOfDate: string): PriorQuarterTarget {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOfDate.trim());
  if (!match) throw new Error(`Invalid YYYY-MM-DD date: ${asOfDate}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const currentQuarter = Math.floor((month - 1) / 3) + 1;
  const taxYear = currentQuarter === 1 ? year - 1 : year;
  const quarter = currentQuarter === 1 ? 4 : currentQuarter - 1;
  const dueDate = getQuarterlyDueDate(taxYear, quarter);
  const daysUntilDue = Math.round((parseUtcDateMs(dueDate) - parseUtcDateMs(asOfDate)) / 86_400_000);
  return {
    taxYear,
    quarter,
    dueDate,
    daysUntilDue,
    stage: getReminderStageForDaysUntilDue(daysUntilDue),
  };
}

/**
 * Given a single-quarter TaxRequirementsReport, return a summary of agencies
 * that are still Unpaid with a positive remaining balance, or null if the
 * tenant has no finalized payroll runs in that quarter or nothing left unpaid.
 */
export function extractUnpaidTaxObligations(
  report: TaxRequirementsReport,
): UnpaidTaxObligationsSummary | null {
  if (report.quarter == null) {
    throw new Error('extractUnpaidTaxObligations requires a single-quarter report');
  }
  if (report.payDateRows.length === 0) return null;

  const unpaidRows = report.agencyRows.filter(
    r => r.quarter === report.quarter && (r.status === 'unpaid' || r.status === 'partially_paid') && r.balanceCents > 0,
  );
  if (unpaidRows.length === 0) return null;

  let federalUnpaidBalanceCents = 0;
  let stateUnpaidBalanceCents = 0;
  for (const row of unpaidRows) {
    if (row.jurisdiction === 'federal') {
      federalUnpaidBalanceCents += row.balanceCents;
    } else {
      stateUnpaidBalanceCents += row.balanceCents;
    }
  }

  return {
    year: report.year,
    quarter: report.quarter,
    periodLabel: report.periodLabel,
    unpaidRows,
    federalUnpaidBalanceCents,
    stateUnpaidBalanceCents,
    totalUnpaidBalanceCents: federalUnpaidBalanceCents + stateUnpaidBalanceCents,
    finalizedRunCount: report.payDateRows.length,
  };
}

function formatDueDateHuman(dateStr: string): string {
  const ms = parseUtcDateMs(dateStr);
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Render subject, HTML body, and plain-text summary for a quarterly payroll
 * tax due-date reminder email sent to payroll admins.
 */
export function renderTaxDueReminderEmail(params: {
  tenantName: string;
  recipientName: string;
  summary: UnpaidTaxObligationsSummary;
  dueDate: string;
  daysUntilDue: number;
  taxFormsUrl: string;
}): { subject: string; html: string; textSummary: string } {
  const { tenantName, recipientName, summary, dueDate, daysUntilDue, taxFormsUrl } = params;
  const dueDateLabel = formatDueDateHuman(dueDate);
  const periodShort = `${summary.year} Q${summary.quarter}`;

  let urgencyBanner: string;
  let subject: string;
  let accentColor = '#d97706'; // amber-600
  if (daysUntilDue < 0) {
    const overdueDays = Math.abs(daysUntilDue);
    urgencyBanner = `Past due by ${overdueDays} day${overdueDays === 1 ? '' : 's'} (due ${dueDateLabel})`;
    subject = `Past-Due Payroll Tax Reminder: ${periodShort} Unpaid Balances (Due ${dueDateLabel}) — ${tenantName}`;
    accentColor = '#dc2626'; // red-600
  } else if (daysUntilDue === 0) {
    urgencyBanner = `Due today (${dueDateLabel})`;
    subject = `Action Required Today: ${periodShort} Payroll Tax Filing Due (${dueDateLabel}) — ${tenantName}`;
    accentColor = '#dc2626';
  } else if (daysUntilDue <= 3) {
    urgencyBanner = `Due in ${daysUntilDue} day${daysUntilDue === 1 ? '' : 's'} (${dueDateLabel})`;
    subject = `Final Payroll Tax Reminder: ${periodShort} Unpaid Balances Due in ${daysUntilDue} Day${daysUntilDue === 1 ? '' : 's'} — ${tenantName}`;
    accentColor = '#dc2626';
  } else {
    urgencyBanner = `Due in ${daysUntilDue} days (${dueDateLabel})`;
    subject = `Payroll Tax Reminder: ${periodShort} Unpaid Balances Due ${dueDateLabel} — ${tenantName}`;
  }

  const agencyRowsHtml = summary.unpaidRows
    .map(r => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;">
          <strong>${htmlEsc(r.shortName)}</strong>
          <div style="font-size:12px;color:#6b7280;">${htmlEsc(r.formReference)}</div>
        </td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;">${r.jurisdiction === 'federal' ? 'Federal' : 'State'}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;font-variant-numeric:tabular-nums;">${usdFmt(r.totalReservedCents)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;font-variant-numeric:tabular-nums;">${usdFmt(r.amountPaidCents)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;color:#b45309;font-variant-numeric:tabular-nums;">${usdFmt(r.balanceCents)}</td>
      </tr>
    `)
    .join('');

  const textSummary =
    `${periodShort} payroll taxes due ${dueDateLabel}: ` +
    `Federal remaining ${usdFmt(summary.federalUnpaidBalanceCents)}, ` +
    `State remaining ${usdFmt(summary.stateUnpaidBalanceCents)} ` +
    `(Total ${usdFmt(summary.totalUnpaidBalanceCents)} across ${summary.unpaidRows.length} unpaid agency obligation${summary.unpaidRows.length === 1 ? '' : 's'}).`;

  const html = `<!DOCTYPE html>
<html>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;line-height:1.55;color:#111827;max-width:640px;margin:0 auto;padding:24px;">
  <h2 style="color:${accentColor};margin:0 0 8px;">Quarterly Payroll Tax Due-Date Reminder</h2>
  <p style="margin:0 0 16px;color:#4b5563;font-size:14px;">
    <strong>${htmlEsc(tenantName)}</strong> &middot; ${htmlEsc(summary.periodLabel)} &middot; <strong style="color:${accentColor};">${htmlEsc(urgencyBanner)}</strong>
  </p>

  <p>Hi ${htmlEsc(recipientName)},</p>
  <p>
    You have finalized payroll runs for <strong>${htmlEsc(summary.periodLabel)}</strong> with quarterly agency tax obligations still marked <strong>Unpaid</strong>.
    Please confirm deposits and filings with your accountant before <strong>${htmlEsc(dueDateLabel)}</strong> to avoid late penalties, then record confirmation references in Constellation.
  </p>

  <div style="background:#fffbeb;border-left:4px solid ${accentColor};padding:14px 16px;margin:18px 0;border-radius:4px;">
    <div style="margin-bottom:4px;"><strong>Federal Remaining Balance (IRS 941 / FUTA):</strong> ${usdFmt(summary.federalUnpaidBalanceCents)}</div>
    <div style="margin-bottom:4px;"><strong>State Remaining Balance (WA ESD / State):</strong> ${usdFmt(summary.stateUnpaidBalanceCents)}</div>
    <div style="padding-top:6px;margin-top:6px;border-top:1px solid #fde68a;"><strong>Total Unpaid Balance:</strong> ${usdFmt(summary.totalUnpaidBalanceCents)}</div>
  </div>

  <table style="width:100%;border-collapse:collapse;font-size:13px;margin:16px 0;">
    <thead>
      <tr style="background:#f3f4f6;text-align:left;">
        <th style="padding:8px 10px;border-bottom:2px solid #d1d5db;">Agency</th>
        <th style="padding:8px 10px;border-bottom:2px solid #d1d5db;">Jurisdiction</th>
        <th style="padding:8px 10px;border-bottom:2px solid #d1d5db;text-align:right;">Reserved</th>
        <th style="padding:8px 10px;border-bottom:2px solid #d1d5db;text-align:right;">Paid</th>
        <th style="padding:8px 10px;border-bottom:2px solid #d1d5db;text-align:right;">Remaining</th>
      </tr>
    </thead>
    <tbody>
      ${agencyRowsHtml}
    </tbody>
  </table>

  <p style="margin:22px 0;">
    <a href="${htmlEsc(taxFormsUrl)}" style="display:inline-block;background-color:#7C3AED;color:#ffffff;padding:12px 22px;text-decoration:none;border-radius:6px;font-weight:600;">
      Open Tax Forms &amp; Remittances
    </a>
  </p>

  <p style="color:#6b7280;font-size:12px;margin-top:24px;">
    Once an agency payment is marked Paid or Verified on the Tax Forms page, it will automatically be excluded from future reminders for ${htmlEsc(periodShort)}.
  </p>
  <p style="margin-top:16px;">Thank you,<br>Constellation Payroll</p>
</body>
</html>`;

  return { subject, html, textSummary };
}
