import { Fragment, useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { downloadAuthenticatedFile } from "@/lib/authenticated-download";
import { useToast } from "@/hooks/use-toast";
import { fmtMoney, fmtDate } from "@/lib/payroll-format";
import {
  FileSpreadsheet, FileText, CheckCircle2, Clock, AlertTriangle, CircleDot,
  ChevronDown, ChevronRight, Landmark, ShieldCheck, Pencil, Trash2, Loader2, Plus, X,
} from "lucide-react";

type TaxAgencyBucket = 'irs-941' | 'irs-futa' | 'wa-esd' | 'state-other';
type TaxRemittanceStatus = 'unpaid' | 'partially_paid' | 'paid' | 'verified';

interface TaxLineDetail {
  label: string;
  employeeCents: number;
  employerCents: number;
  totalCents: number;
}

interface TaxRemittanceDepositSummary {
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

interface TaxRemittanceSummary {
  id: string;
  taxYear: number;
  quarter: number;
  agencyBucket: TaxAgencyBucket;
  status: TaxRemittanceStatus;
  amountPaidCents: number;
  paymentDate: string | null;
  confirmationReference: string | null;
  notes: string | null;
  recordedBy: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  updatedAt: string;
}

interface AgencyRequirementRow {
  quarter: number;
  agencyBucket: TaxAgencyBucket;
  jurisdiction: 'federal' | 'state';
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
  status: TaxRemittanceStatus;
  amountPaidCents: number;
  balanceCents: number;
  lines: TaxLineDetail[];
}

interface PayDateBreakdownRow {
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

interface JurisdictionReconciliationSummary {
  employeeCents: number;
  employerCents: number;
  reservedCents: number;
  paidCents: number;
  verifiedCents: number;
  balanceCents: number;
}

interface TaxRequirementsReport {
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

interface Props {
  year: string;
  onYearChange: (year: string) => void;
  years: number[];
  initialQuarter?: string;
  quarter?: string;
  onQuarterChange?: (quarter: string) => void;
}

const PERIOD_OPTIONS = [
  { value: 'all', label: 'Full Year' },
  { value: '1', label: 'Q1' },
  { value: '2', label: 'Q2' },
  { value: '3', label: 'Q3' },
  { value: '4', label: 'Q4' },
] as const;

function StatusBadge({ status }: { status: TaxRemittanceStatus }) {
  if (status === 'verified') {
    return (
      <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 gap-1">
        <ShieldCheck className="h-3 w-3" />
        Verified
      </Badge>
    );
  }
  if (status === 'paid') {
    return (
      <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-300 border-blue-200 dark:border-blue-800 gap-1">
        <CheckCircle2 className="h-3 w-3" />
        Paid
      </Badge>
    );
  }
  if (status === 'partially_paid') {
    return (
      <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-300 border-amber-200 dark:border-amber-800 gap-1">
        <CircleDot className="h-3 w-3" />
        Partially Paid
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-700 gap-1">
      <Clock className="h-3 w-3" />
      Unpaid
    </Badge>
  );
}

function BalanceCell({ cents }: { cents: number }) {
  if (cents === 0) {
    return <span className="text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">{fmtMoney(0)}</span>;
  }
  if (cents > 0) {
    return <span className="text-amber-700 dark:text-amber-400 font-semibold tabular-nums">{fmtMoney(cents)}</span>;
  }
  return <span className="text-blue-700 dark:text-blue-400 font-semibold tabular-nums">{fmtMoney(cents)}</span>;
}

export function QuarterlyTaxRequirements({
  year,
  onYearChange,
  years,
  initialQuarter = 'all',
  quarter: controlledQuarter,
  onQuarterChange,
}: Props) {
  const { toast } = useToast();
  const [localQuarter, setLocalQuarter] = useState<string>(initialQuarter);
  const quarterFilter = controlledQuarter ?? localQuarter;
  const setQuarterFilter = (next: string) => {
    setLocalQuarter(next);
    onQuarterChange?.(next);
  };
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);

  // Deposits & reconciliation dialog state
  const [editingTarget, setEditingTarget] = useState<{ quarter: number; agencyBucket: TaxAgencyBucket } | null>(null);
  const [editingDepositId, setEditingDepositId] = useState<string | null>(null);
  const [depositAmountDollars, setDepositAmountDollars] = useState<string>('');
  const [depositDate, setDepositDate] = useState<string>('');
  const [depositRef, setDepositRef] = useState<string>('');
  const [depositNotes, setDepositNotes] = useState<string>('');
  const [quarterNotes, setQuarterNotes] = useState<string>('');

  const queryUrl = `/api/payroll/tax-requirements?year=${year}&quarter=${quarterFilter}`;
  const { data: report, isLoading, error } = useQuery<TaxRequirementsReport>({
    queryKey: [queryUrl],
  });

  const editingRow = editingTarget
    ? (report?.agencyRows.find(
        r => r.quarter === editingTarget.quarter && r.agencyBucket === editingTarget.agencyBucket,
      ) ?? null)
    : null;

  useEffect(() => {
    if (!editingRow) return;
    setQuarterNotes(editingRow.remittance?.notes ?? '');
  }, [editingRow?.quarter, editingRow?.agencyBucket, editingRow?.remittance?.notes]);

  const invalidateTaxRequirements = () => {
    queryClient.invalidateQueries({
      predicate: (q) =>
        typeof q.queryKey[0] === 'string' &&
        (q.queryKey[0].startsWith('/api/payroll/tax-requirements') ||
          q.queryKey[0].startsWith('/api/payroll/tax-reminders')),
    });
  };

  const resetDepositForm = (defaultRemainingCents: number) => {
    setEditingDepositId(null);
    setDepositAmountDollars(defaultRemainingCents > 0 ? (defaultRemainingCents / 100).toFixed(2) : '');
    setDepositDate(new Date().toISOString().slice(0, 10));
    setDepositRef('');
    setDepositNotes('');
  };

  const saveDeposit = useMutation({
    mutationFn: async () => {
      if (!editingRow) throw new Error('No agency selected');
      const parsedDollars = parseFloat(depositAmountDollars || '0');
      if (!Number.isFinite(parsedDollars) || parsedDollars <= 0) {
        throw new Error('Deposit amount must be greater than $0.00');
      }
      if (!depositDate.trim()) {
        throw new Error('Deposit date is required');
      }
      const amountCents = Math.round(parsedDollars * 100);
      if (editingDepositId) {
        return apiRequest(`/api/payroll/tax-remittances/deposits/${editingDepositId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            amountCents,
            paymentDate: depositDate.trim(),
            confirmationReference: depositRef.trim() || null,
            notes: depositNotes.trim() || null,
          }),
        });
      }
      return apiRequest('/api/payroll/tax-remittances/deposits', {
        method: 'POST',
        body: JSON.stringify({
          taxYear: Number(year),
          quarter: editingRow.quarter,
          agencyBucket: editingRow.agencyBucket,
          amountCents,
          paymentDate: depositDate.trim(),
          confirmationReference: depositRef.trim() || null,
          notes: depositNotes.trim() || null,
        }),
      });
    },
    onSuccess: (res: any) => {
      invalidateTaxRequirements();
      const updatedPaid = res?.remittance?.amountPaidCents ?? 0;
      const nextRemaining = editingRow ? Math.max(0, editingRow.totalReservedCents - updatedPaid) : 0;
      toast({
        title: editingDepositId ? 'Deposit updated' : 'Deposit recorded',
        description: editingRow
          ? `Q${editingRow.quarter} ${editingRow.shortName} cumulative deposits updated.`
          : undefined,
      });
      resetDepositForm(nextRemaining);
    },
    onError: (err: any) => {
      toast({
        title: 'Could not save deposit',
        description: err?.message || 'Unexpected error',
        variant: 'destructive',
      });
    },
  });

  const deleteDeposit = useMutation({
    mutationFn: async (depositId: string) => {
      return apiRequest(`/api/payroll/tax-remittances/deposits/${depositId}`, { method: 'DELETE' });
    },
    onSuccess: (res: any, deletedId: string) => {
      invalidateTaxRequirements();
      if (editingDepositId === deletedId) {
        const updatedPaid = res?.remittance?.amountPaidCents ?? 0;
        const nextRemaining = editingRow ? Math.max(0, editingRow.totalReservedCents - updatedPaid) : 0;
        resetDepositForm(nextRemaining);
      }
      toast({ title: 'Deposit removed' });
    },
    onError: (err: any) => {
      toast({
        title: 'Could not remove deposit',
        description: err?.message || 'Unexpected error',
        variant: 'destructive',
      });
    },
  });

  const updateQuarterRemittance = useMutation({
    mutationFn: async (payload: { status?: TaxRemittanceStatus; notes?: string | null }) => {
      if (!editingRow) throw new Error('No agency selected');
      if (editingRow.remittance) {
        return apiRequest(`/api/payroll/tax-remittances/${editingRow.remittance.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiRequest('/api/payroll/tax-remittances', {
        method: 'POST',
        body: JSON.stringify({
          taxYear: Number(year),
          quarter: editingRow.quarter,
          agencyBucket: editingRow.agencyBucket,
          status: payload.status ?? editingRow.status,
          amountPaidCents: editingRow.amountPaidCents,
          notes: payload.notes ?? null,
        }),
      });
    },
    onSuccess: (_res, vars) => {
      invalidateTaxRequirements();
      if (vars.status === 'verified') {
        toast({ title: 'Quarter marked as verified' });
      } else if (vars.status === 'paid') {
        toast({ title: 'Verification removed' });
      } else {
        toast({ title: 'Accountant notes saved' });
      }
    },
    onError: (err: any) => {
      toast({
        title: 'Could not update remittance',
        description: err?.message || 'Unexpected error',
        variant: 'destructive',
      });
    },
  });

  const deleteRemittance = useMutation({
    mutationFn: async (remittanceId: string) => {
      return apiRequest(`/api/payroll/tax-remittances/${remittanceId}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      invalidateTaxRequirements();
      toast({ title: 'All deposits & confirmation cleared' });
      setEditingTarget(null);
      setEditingDepositId(null);
    },
    onError: (err: any) => {
      toast({
        title: 'Could not clear remittance',
        description: err?.message || 'Unexpected error',
        variant: 'destructive',
      });
    },
  });

  const openPaymentDialog = (row: AgencyRequirementRow) => {
    setEditingTarget({ quarter: row.quarter, agencyBucket: row.agencyBucket });
    setQuarterNotes(row.remittance?.notes ?? '');
    resetDepositForm(Math.max(0, row.balanceCents));
  };

  const startEditDeposit = (dep: TaxRemittanceDepositSummary) => {
    setEditingDepositId(dep.id);
    setDepositAmountDollars((dep.amountCents / 100).toFixed(2));
    setDepositDate(dep.paymentDate);
    setDepositRef(dep.confirmationReference ?? '');
    setDepositNotes(dep.notes ?? '');
  };

  const handleExport = async (format: 'csv' | 'pdf') => {
    setExporting(format);
    try {
      const quarterTag = quarterFilter === 'all' ? 'YTD' : `Q${quarterFilter}`;
      const fallback = `payroll-tax-requirements-${year}-${quarterTag}.${format}`;
      const { filename } = await downloadAuthenticatedFile(
        `/api/payroll/tax-requirements/export?year=${year}&quarter=${quarterFilter}&format=${format}`,
        fallback,
      );
      toast({ title: `Exported ${filename}` });
    } catch (err: any) {
      toast({
        title: `${format.toUpperCase()} export failed`,
        description: err?.message || 'Unable to generate tax export',
        variant: 'destructive',
      });
    } finally {
      setExporting(null);
    }
  };

  const ytd = report?.ytdSummary;
  const period = report?.periodSummary;

  return (
    <div className="space-y-4" data-testid="section-quarterly-tax-requirements">
      {/* Year-to-Date Reconciliation Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card data-testid="card-ytd-federal">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {year} Federal Taxes (YTD)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="text-2xl font-bold tabular-nums">
              {fmtMoney(ytd?.federal.reservedCents ?? 0)}
            </div>
            <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
              <span>Paid: <strong className="text-foreground">{fmtMoney(ytd?.federal.paidCents ?? 0)}</strong></span>
              <span>Balance: <BalanceCell cents={ytd?.federal.balanceCents ?? 0} /></span>
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              EE: {fmtMoney(ytd?.federal.employeeCents ?? 0)} · ER: {fmtMoney(ytd?.federal.employerCents ?? 0)}
            </div>
          </CardContent>
        </Card>

        <Card data-testid="card-ytd-state">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {year} State Taxes (YTD)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="text-2xl font-bold tabular-nums">
              {fmtMoney(ytd?.state.reservedCents ?? 0)}
            </div>
            <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
              <span>Paid: <strong className="text-foreground">{fmtMoney(ytd?.state.paidCents ?? 0)}</strong></span>
              <span>Balance: <BalanceCell cents={ytd?.state.balanceCents ?? 0} /></span>
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              EE: {fmtMoney(ytd?.state.employeeCents ?? 0)} · ER: {fmtMoney(ytd?.state.employerCents ?? 0)}
            </div>
          </CardContent>
        </Card>

        <Card data-testid="card-ytd-combined">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {year} Total Balance &amp; Verification
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="text-2xl font-bold tabular-nums">
              <BalanceCell cents={ytd?.combined.balanceCents ?? 0} />
            </div>
            <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
              <span>Reserved: <strong className="text-foreground">{fmtMoney(ytd?.combined.reservedCents ?? 0)}</strong></span>
              <span>Paid: <strong className="text-foreground">{fmtMoney(ytd?.combined.paidCents ?? 0)}</strong></span>
            </div>
            <div className="text-xs text-muted-foreground">
              {ytd && ytd.remittanceCounts.total > 0 ? (
                <span>
                  {ytd.remittanceCounts.verified} verified · {ytd.remittanceCounts.paid} paid
                  {ytd.remittanceCounts.partiallyPaid > 0 ? ` · ${ytd.remittanceCounts.partiallyPaid} partial` : ''} · {ytd.remittanceCounts.unpaid} unpaid
                </span>
              ) : (
                <span>No finalized tax obligations for {year}</span>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Quarterly & YTD Tax Requirements Card */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Landmark className="h-4 w-4" />
                Quarterly &amp; Year-to-Date Tax Requirements
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                Cross-check Federal (IRS 941 &amp; FUTA) and State (WA ESD &amp; other states) tax liabilities with your accountant and record payment confirmations.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={exporting !== null || isLoading}
                onClick={() => handleExport('csv')}
                data-testid="btn-export-tax-req-csv"
              >
                {exporting === 'csv'
                  ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                  : <FileSpreadsheet className="h-4 w-4 mr-1.5" />}
                Export CSV
              </Button>
              <Button
                size="sm"
                disabled={exporting !== null || isLoading}
                onClick={() => handleExport('pdf')}
                data-testid="btn-export-tax-req-pdf"
              >
                {exporting === 'pdf'
                  ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                  : <FileText className="h-4 w-4 mr-1.5" />}
                Export PDF Packet
              </Button>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-end gap-4 pt-3">
            <div>
              <Label className="text-xs">Tax year</Label>
              <Select value={year} onValueChange={onYearChange}>
                <SelectTrigger className="w-28 h-9" data-testid="select-tax-req-year">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map(y => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="text-xs">Period</Label>
              <div className="flex items-center rounded-md border p-0.5 bg-muted/40">
                {PERIOD_OPTIONS.map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setQuarterFilter(opt.value)}
                    data-testid={`btn-period-${opt.value}`}
                    className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors ${
                      quarterFilter === opt.value
                        ? 'bg-background text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {error && (
            <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{(error as any)?.message || 'Failed to load tax requirements.'}</span>
            </div>
          )}

          {isLoading ? (
            <div className="py-10 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading tax requirements...
            </div>
          ) : !report || report.agencyRows.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground border rounded-md bg-muted/20">
              No finalized W-2 payroll tax liabilities found for {report?.periodLabel ?? `${year}`}.
            </div>
          ) : (
            <>
              {/* Agency Requirements & Remittance Status Table */}
              <div className="overflow-x-auto border rounded-md">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground border-b">
                    <tr>
                      <th className="py-2.5 px-3 text-left font-medium w-14">Qtr</th>
                      <th className="py-2.5 px-3 text-left font-medium">Agency &amp; Scope</th>
                      <th className="py-2.5 px-3 text-right font-medium">Employee</th>
                      <th className="py-2.5 px-3 text-right font-medium">Employer</th>
                      <th className="py-2.5 px-3 text-right font-medium">Reserved</th>
                      <th className="py-2.5 px-3 text-left font-medium">Status</th>
                      <th className="py-2.5 px-3 text-right font-medium">Paid</th>
                      <th className="py-2.5 px-3 text-right font-medium">Balance</th>
                      <th className="py-2.5 px-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {report.agencyRows.map(row => {
                      const rowKey = `${row.quarter}:${row.agencyBucket}`;
                      const isExpanded = expandedKey === rowKey;
                      const canExpand = row.lines.length > 0 || row.deposits.length > 0;
                      const latestDeposit = row.deposits.length > 0 ? row.deposits[row.deposits.length - 1] : null;
                      return (
                        <Fragment key={rowKey}>
                          <tr className="hover:bg-muted/30" data-testid={`row-agency-${row.quarter}-${row.agencyBucket}`}>
                            <td className="py-2.5 px-3 font-medium">Q{row.quarter}</td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-start gap-1.5">
                                {canExpand ? (
                                  <button
                                    type="button"
                                    onClick={() => setExpandedKey(isExpanded ? null : rowKey)}
                                    className="mt-0.5 text-muted-foreground hover:text-foreground"
                                    aria-label={`Toggle tax detail for Q${row.quarter} ${row.shortName}`}
                                  >
                                    {isExpanded
                                      ? <ChevronDown className="h-4 w-4" />
                                      : <ChevronRight className="h-4 w-4" />}
                                  </button>
                                ) : (
                                  <span className="w-4" />
                                )}
                                <div>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-medium">{row.shortName}</span>
                                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                      {row.jurisdiction === 'federal' ? 'Federal' : 'State'}
                                    </Badge>
                                  </div>
                                  <div className="text-xs text-muted-foreground">{row.formReference}</div>
                                  {row.deposits.length > 1 ? (
                                    <div className="text-xs text-muted-foreground">
                                      {row.deposits.length} deposits · latest {fmtDate(latestDeposit!.paymentDate)}
                                      {latestDeposit?.confirmationReference ? ` (${latestDeposit.confirmationReference})` : ''}
                                    </div>
                                  ) : row.deposits.length === 1 ? (
                                    <div className="text-xs text-muted-foreground">
                                      {row.deposits[0].confirmationReference ? (
                                        <>
                                          Ref: <span className="font-mono">{row.deposits[0].confirmationReference}</span> · {fmtDate(row.deposits[0].paymentDate)}
                                        </>
                                      ) : (
                                        <>Paid on {fmtDate(row.deposits[0].paymentDate)}</>
                                      )}
                                    </div>
                                  ) : row.remittance?.confirmationReference ? (
                                    <div className="text-xs text-muted-foreground">
                                      Ref: <span className="font-mono">{row.remittance.confirmationReference}</span>
                                      {row.remittance.paymentDate ? ` · ${fmtDate(row.remittance.paymentDate)}` : ''}
                                    </div>
                                  ) : row.remittance?.paymentDate ? (
                                    <div className="text-xs text-muted-foreground">
                                      Paid on {fmtDate(row.remittance.paymentDate)}
                                    </div>
                                  ) : null}
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground">
                              {fmtMoney(row.employeeCents)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground">
                              {fmtMoney(row.employerCents)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                              {fmtMoney(row.totalReservedCents)}
                            </td>
                            <td className="py-2.5 px-3">
                              <StatusBadge status={row.status} />
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums">
                              {fmtMoney(row.amountPaidCents)}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <BalanceCell cents={row.balanceCents} />
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <Button
                                variant={row.deposits.length > 0 || row.remittance ? 'ghost' : 'outline'}
                                size="sm"
                                onClick={() => openPaymentDialog(row)}
                                data-testid={`btn-remit-${row.quarter}-${row.agencyBucket}`}
                              >
                                {row.deposits.length > 0 ? (
                                  <>
                                    <Pencil className="h-3.5 w-3.5 mr-1" />
                                    Deposits ({row.deposits.length})
                                  </>
                                ) : row.remittance ? (
                                  <>
                                    <Pencil className="h-3.5 w-3.5 mr-1" />
                                    Manage
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3.5 w-3.5 mr-1" />
                                    Log Deposit
                                  </>
                                )}
                              </Button>
                            </td>
                          </tr>
                          {isExpanded && canExpand && (
                            <tr className="bg-muted/20">
                              <td colSpan={9} className="px-6 py-3 space-y-4">
                                {row.lines.length > 0 && (
                                  <div>
                                    <div className="text-xs font-medium text-muted-foreground mb-1.5">
                                      Tax line breakdown — Q{row.quarter} {row.agencyName}
                                    </div>
                                    <table className="w-full text-xs">
                                      <thead>
                                        <tr className="text-muted-foreground border-b">
                                          <th className="py-1 text-left font-medium">Tax Line</th>
                                          <th className="py-1 text-right font-medium">Employee Withheld</th>
                                          <th className="py-1 text-right font-medium">Employer Portion</th>
                                          <th className="py-1 text-right font-medium">Total</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border/50">
                                        {row.lines.map(l => (
                                          <tr key={l.label}>
                                            <td className="py-1.5">{l.label}</td>
                                            <td className="py-1.5 text-right tabular-nums text-muted-foreground">{fmtMoney(l.employeeCents)}</td>
                                            <td className="py-1.5 text-right tabular-nums text-muted-foreground">{fmtMoney(l.employerCents)}</td>
                                            <td className="py-1.5 text-right tabular-nums font-medium">{fmtMoney(l.totalCents)}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                                {row.deposits.length > 0 && (
                                  <div>
                                    <div className="text-xs font-medium text-muted-foreground mb-1.5">
                                      Recorded deposits ({row.deposits.length})
                                    </div>
                                    <table className="w-full text-xs">
                                      <thead>
                                        <tr className="text-muted-foreground border-b">
                                          <th className="py-1 text-left font-medium">Deposit Date</th>
                                          <th className="py-1 text-left font-medium">EFTPS / Agency Ref</th>
                                          <th className="py-1 text-left font-medium">Notes</th>
                                          <th className="py-1 text-right font-medium">Amount</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-border/50">
                                        {row.deposits.map(d => (
                                          <tr key={d.id}>
                                            <td className="py-1.5 whitespace-nowrap">{fmtDate(d.paymentDate)}</td>
                                            <td className="py-1.5 font-mono text-muted-foreground">{d.confirmationReference || '—'}</td>
                                            <td className="py-1.5 text-muted-foreground">{d.notes || ''}</td>
                                            <td className="py-1.5 text-right tabular-nums font-medium">{fmtMoney(d.amountCents)}</td>
                                          </tr>
                                        ))}
                                        <tr className="font-semibold">
                                          <td colSpan={3} className="py-1.5">Total Deposited</td>
                                          <td className="py-1.5 text-right tabular-nums">{fmtMoney(row.amountPaidCents)}</td>
                                        </tr>
                                      </tbody>
                                    </table>
                                  </div>
                                )}
                                {row.remittance?.notes && (
                                  <div className="pt-2 border-t text-xs text-muted-foreground">
                                    <strong>Accountant / quarter notes:</strong> {row.remittance.notes}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                  {period && (
                    <tfoot className="bg-muted/40 border-t font-semibold text-sm">
                      <tr>
                        <td colSpan={2} className="py-2.5 px-3">
                          {report.periodLabel} Total
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{fmtMoney(period.combined.employeeCents)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{fmtMoney(period.combined.employerCents)}</td>
                        <td className="py-2.5 px-3 text-right tabular-nums">{fmtMoney(period.combined.reservedCents)}</td>
                        <td className="py-2.5 px-3" />
                        <td className="py-2.5 px-3 text-right tabular-nums">{fmtMoney(period.combined.paidCents)}</td>
                        <td className="py-2.5 px-3 text-right">
                          <BalanceCell cents={period.combined.balanceCents} />
                        </td>
                        <td className="py-2.5 px-3" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>

              {/* Per-Run Pay-Date Breakdown */}
              {report.payDateRows.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Pay-date breakdown (finalized payroll runs)</h3>
                  <div className="overflow-x-auto border rounded-md">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 text-muted-foreground border-b">
                        <tr>
                          <th className="py-2 px-3 text-left font-medium">Pay Date</th>
                          <th className="py-2 px-3 text-left font-medium">Qtr</th>
                          <th className="py-2 px-3 text-left font-medium">Pay Period</th>
                          <th className="py-2 px-3 text-right font-medium">W-2s</th>
                          <th className="py-2 px-3 text-right font-medium">Gross Wages</th>
                          <th className="py-2 px-3 text-right font-medium">IRS 941</th>
                          <th className="py-2 px-3 text-right font-medium">FUTA</th>
                          <th className="py-2 px-3 text-right font-medium">State</th>
                          <th className="py-2 px-3 text-right font-medium">Total Tax</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {report.payDateRows.map(p => (
                          <tr key={p.runId} className="hover:bg-muted/30">
                            <td className="py-2 px-3 font-medium whitespace-nowrap">
                              {fmtDate(p.payDate)}
                              {p.runType !== 'regular' && (
                                <Badge variant="outline" className="ml-1.5 text-[10px] px-1 py-0">
                                  {p.runType}
                                </Badge>
                              )}
                            </td>
                            <td className="py-2 px-3">Q{p.quarter}</td>
                            <td className="py-2 px-3 text-muted-foreground whitespace-nowrap">
                              {p.periodStart} – {p.periodEnd}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums">{p.employeeCount}</td>
                            <td className="py-2 px-3 text-right tabular-nums">{fmtMoney(p.grossWagesCents)}</td>
                            <td className="py-2 px-3 text-right tabular-nums">{fmtMoney(p.federal941TotalCents)}</td>
                            <td className="py-2 px-3 text-right tabular-nums">{fmtMoney(p.federalFutaCents)}</td>
                            <td className="py-2 px-3 text-right tabular-nums">{fmtMoney(p.totalStateCents)}</td>
                            <td className="py-2 px-3 text-right tabular-nums font-semibold">{fmtMoney(p.totalTaxCents)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Deposits & Reconciliation Dialog */}
      <Dialog
        open={editingRow !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditingTarget(null);
            setEditingDepositId(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="dialog-tax-remittance">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between gap-2 pr-6">
              <span>
                {editingRow ? `Q${editingRow.quarter} ${year} — ${editingRow.shortName}` : 'Tax Deposits'}
              </span>
              {editingRow && <StatusBadge status={editingRow.status} />}
            </DialogTitle>
            <DialogDescription>
              {editingRow
                ? `Log individual EFTPS or agency deposits for ${editingRow.formReference}. Cumulative deposits automatically update this quarter's balance and Form 941 Line 13.`
                : ''}
            </DialogDescription>
          </DialogHeader>

          {editingRow && (
            <div className="space-y-5 py-1">
              {/* Cumulative Reconciliation Strip */}
              <div className="grid grid-cols-3 gap-3 rounded-md border bg-muted/30 p-3 text-xs">
                <div>
                  <div className="text-muted-foreground">Reserved Liability</div>
                  <div className="text-sm font-semibold tabular-nums mt-0.5">
                    {fmtMoney(editingRow.totalReservedCents)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">
                    Cumulative Deposited ({editingRow.deposits.length})
                  </div>
                  <div className="text-sm font-semibold tabular-nums mt-0.5" data-testid="dialog-cumulative-paid">
                    {fmtMoney(editingRow.amountPaidCents)}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Remaining Balance</div>
                  <div className="text-sm mt-0.5" data-testid="dialog-remaining-balance">
                    <BalanceCell cents={editingRow.balanceCents} />
                  </div>
                </div>
              </div>

              {/* Recorded Deposits List */}
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Recorded Deposits
                </div>
                {editingRow.deposits.length === 0 ? (
                  <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
                    No individual deposits logged for this quarter yet. Add your first payment below.
                  </div>
                ) : (
                  <div className="border rounded-md overflow-hidden">
                    <table className="w-full text-xs">
                      <thead className="bg-muted/50 text-muted-foreground border-b">
                        <tr>
                          <th className="py-1.5 px-2.5 text-left font-medium">Date</th>
                          <th className="py-1.5 px-2.5 text-left font-medium">Reference</th>
                          <th className="py-1.5 px-2.5 text-left font-medium">Notes</th>
                          <th className="py-1.5 px-2.5 text-right font-medium">Amount</th>
                          <th className="py-1.5 px-2 text-right font-medium w-16">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {editingRow.deposits.map(dep => {
                          const isBeingEdited = editingDepositId === dep.id;
                          return (
                            <tr
                              key={dep.id}
                              className={isBeingEdited ? 'bg-primary/5' : undefined}
                              data-testid={`row-deposit-${dep.id}`}
                            >
                              <td className="py-1.5 px-2.5 whitespace-nowrap font-medium">
                                {fmtDate(dep.paymentDate)}
                              </td>
                              <td className="py-1.5 px-2.5 font-mono text-muted-foreground">
                                {dep.confirmationReference || '—'}
                              </td>
                              <td className="py-1.5 px-2.5 text-muted-foreground max-w-[180px] truncate" title={dep.notes || ''}>
                                {dep.notes || ''}
                              </td>
                              <td className="py-1.5 px-2.5 text-right tabular-nums font-semibold">
                                {fmtMoney(dep.amountCents)}
                              </td>
                              <td className="py-1.5 px-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => startEditDeposit(dep)}
                                  className="inline-flex p-1 text-muted-foreground hover:text-foreground"
                                  aria-label={`Edit deposit from ${dep.paymentDate}`}
                                  data-testid={`btn-edit-deposit-${dep.id}`}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={deleteDeposit.isPending}
                                  onClick={() => deleteDeposit.mutate(dep.id)}
                                  className="inline-flex p-1 text-muted-foreground hover:text-destructive"
                                  aria-label={`Delete deposit from ${dep.paymentDate}`}
                                  data-testid={`btn-delete-deposit-${dep.id}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Add / Edit Deposit Form */}
              <div className="rounded-md border p-3.5 space-y-3 bg-background">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold">
                    {editingDepositId ? 'Edit Deposit Entry' : 'Add Deposit Entry'}
                  </div>
                  {editingDepositId && (
                    <button
                      type="button"
                      onClick={() => resetDepositForm(Math.max(0, editingRow.balanceCents))}
                      className="text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
                    >
                      <X className="h-3 w-3" />
                      Cancel edit
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="deposit-date" className="text-xs">Deposit Date</Label>
                    <Input
                      id="deposit-date"
                      type="date"
                      value={depositDate}
                      onChange={(e) => setDepositDate(e.target.value)}
                      data-testid="input-deposit-date"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="deposit-amount" className="text-xs">Amount ($)</Label>
                      {editingRow.balanceCents > 0 && !editingDepositId && (
                        <button
                          type="button"
                          className="text-[11px] text-primary underline underline-offset-2"
                          onClick={() => setDepositAmountDollars((editingRow.balanceCents / 100).toFixed(2))}
                          data-testid="btn-fill-remaining"
                        >
                          Fill remaining
                        </button>
                      )}
                    </div>
                    <Input
                      id="deposit-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="0.00"
                      value={depositAmountDollars}
                      onChange={(e) => setDepositAmountDollars(e.target.value)}
                      data-testid="input-deposit-amount"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="deposit-ref" className="text-xs">EFTPS / Agency Ref #</Label>
                    <Input
                      id="deposit-ref"
                      placeholder="e.g. EFTPS-2026-0215"
                      value={depositRef}
                      onChange={(e) => setDepositRef(e.target.value)}
                      data-testid="input-deposit-ref"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                  <div className="flex-1 space-y-1">
                    <Label htmlFor="deposit-notes" className="text-xs">Deposit Notes (optional)</Label>
                    <Input
                      id="deposit-notes"
                      placeholder="e.g. January monthly EFTPS deposit"
                      value={depositNotes}
                      onChange={(e) => setDepositNotes(e.target.value)}
                      data-testid="input-deposit-notes"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={saveDeposit.isPending || deleteDeposit.isPending}
                    onClick={() => saveDeposit.mutate()}
                    data-testid="btn-deposit-save"
                  >
                    {saveDeposit.isPending ? (
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4 mr-1" />
                    )}
                    {editingDepositId ? 'Update Deposit' : 'Add Deposit'}
                  </Button>
                </div>
              </div>

              {/* Quarter Verification & Accountant Notes */}
              <div className="rounded-md border p-3.5 space-y-3 bg-muted/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold">Quarter Reconciliation &amp; Verification</div>
                    <div className="text-[11px] text-muted-foreground">
                      {editingRow.status === 'verified'
                        ? 'Reconciled and verified against bank/accountant records.'
                        : editingRow.status === 'paid'
                          ? 'Cumulative deposits cover the reserved liability. Ready to mark verified.'
                          : editingRow.status === 'partially_paid'
                            ? `Remaining balance of ${fmtMoney(editingRow.balanceCents)} must be deposited before verifying.`
                            : 'Log deposits above as payments are remitted.'}
                    </div>
                  </div>
                  {editingRow.status === 'verified' ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={updateQuarterRemittance.isPending}
                      onClick={() => updateQuarterRemittance.mutate({ status: 'paid' })}
                      data-testid="btn-remit-unverify"
                    >
                      Remove Verification
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={
                        updateQuarterRemittance.isPending ||
                        editingRow.status !== 'paid'
                      }
                      onClick={() => updateQuarterRemittance.mutate({ status: 'verified' })}
                      data-testid="btn-remit-verify"
                    >
                      <ShieldCheck className="h-4 w-4 mr-1.5" />
                      Mark Verified
                    </Button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="remit-notes" className="text-xs">Accountant / Quarter Notes</Label>
                  <div className="flex gap-2 items-start">
                    <Textarea
                      id="remit-notes"
                      rows={2}
                      placeholder="Optional quarter-level reconciliation notes (e.g. CPA reviewed Q1 EFTPS receipts)..."
                      value={quarterNotes}
                      onChange={(e) => setQuarterNotes(e.target.value)}
                      data-testid="input-remit-notes"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        updateQuarterRemittance.isPending ||
                        quarterNotes.trim() === (editingRow.remittance?.notes ?? '').trim()
                      }
                      onClick={() => updateQuarterRemittance.mutate({ notes: quarterNotes.trim() || null })}
                      data-testid="btn-remit-save-notes"
                    >
                      Save Notes
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="flex items-center justify-between sm:justify-between gap-2">
            <div>
              {editingRow?.remittance && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  disabled={deleteRemittance.isPending || saveDeposit.isPending}
                  onClick={() => deleteRemittance.mutate(editingRow.remittance!.id)}
                  data-testid="btn-remit-delete"
                >
                  <Trash2 className="h-4 w-4 mr-1" />
                  Clear All
                </Button>
              )}
            </div>
            <Button
              variant="outline"
              onClick={() => {
                setEditingTarget(null);
                setEditingDepositId(null);
              }}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
