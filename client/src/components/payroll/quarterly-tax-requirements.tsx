import { Fragment, useState } from "react";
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
  Download, FileSpreadsheet, FileText, CheckCircle2, Clock, AlertTriangle,
  ChevronDown, ChevronRight, Landmark, ShieldCheck, Pencil, Trash2, Loader2,
} from "lucide-react";

type TaxAgencyBucket = 'irs-941' | 'irs-futa' | 'wa-esd' | 'state-other';
type TaxRemittanceStatus = 'unpaid' | 'paid' | 'verified';

interface TaxLineDetail {
  label: string;
  employeeCents: number;
  employerCents: number;
  totalCents: number;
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

export function QuarterlyTaxRequirements({ year, onYearChange, years, initialQuarter = 'all' }: Props) {
  const { toast } = useToast();
  const [quarterFilter, setQuarterFilter] = useState<string>(initialQuarter);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [exporting, setExporting] = useState<'csv' | 'pdf' | null>(null);

  // Payment confirmation dialog state
  const [editingRow, setEditingRow] = useState<AgencyRequirementRow | null>(null);
  const [formStatus, setFormStatus] = useState<TaxRemittanceStatus>('paid');
  const [formAmountDollars, setFormAmountDollars] = useState<string>('');
  const [formPaymentDate, setFormPaymentDate] = useState<string>('');
  const [formReference, setFormReference] = useState<string>('');
  const [formNotes, setFormNotes] = useState<string>('');

  const queryUrl = `/api/payroll/tax-requirements?year=${year}&quarter=${quarterFilter}`;
  const { data: report, isLoading, error } = useQuery<TaxRequirementsReport>({
    queryKey: [queryUrl],
  });

  const invalidateTaxRequirements = () => {
    queryClient.invalidateQueries({
      predicate: (q) => typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('/api/payroll/tax-requirements'),
    });
  };

  const saveRemittance = useMutation({
    mutationFn: async () => {
      if (!editingRow) throw new Error('No agency selected');
      const parsedDollars = parseFloat(formAmountDollars || '0');
      if (!Number.isFinite(parsedDollars) || parsedDollars < 0) {
        throw new Error('Amount paid must be a valid non-negative dollar amount');
      }
      const amountPaidCents = Math.round(parsedDollars * 100);
      return apiRequest('/api/payroll/tax-remittances', {
        method: 'POST',
        body: JSON.stringify({
          taxYear: Number(year),
          quarter: editingRow.quarter,
          agencyBucket: editingRow.agencyBucket,
          status: formStatus,
          amountPaidCents,
          paymentDate: formPaymentDate.trim() || null,
          confirmationReference: formReference.trim() || null,
          notes: formNotes.trim() || null,
        }),
      });
    },
    onSuccess: () => {
      invalidateTaxRequirements();
      toast({
        title: 'Payment confirmation saved',
        description: editingRow ? `Updated Q${editingRow.quarter} ${editingRow.shortName} remittance status.` : undefined,
      });
      setEditingRow(null);
    },
    onError: (err: any) => {
      toast({
        title: 'Could not save payment confirmation',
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
      toast({ title: 'Payment confirmation cleared' });
      setEditingRow(null);
    },
    onError: (err: any) => {
      toast({
        title: 'Could not clear payment confirmation',
        description: err?.message || 'Unexpected error',
        variant: 'destructive',
      });
    },
  });

  const openPaymentDialog = (row: AgencyRequirementRow) => {
    setEditingRow(row);
    const existing = row.remittance;
    if (existing) {
      setFormStatus(existing.status);
      setFormAmountDollars((existing.amountPaidCents / 100).toFixed(2));
      setFormPaymentDate(existing.paymentDate ?? '');
      setFormReference(existing.confirmationReference ?? '');
      setFormNotes(existing.notes ?? '');
    } else {
      // Pre-fill sensible defaults when logging a brand-new payment confirmation
      setFormStatus('paid');
      setFormAmountDollars((Math.max(0, row.totalReservedCents) / 100).toFixed(2));
      setFormPaymentDate(new Date().toISOString().slice(0, 10));
      setFormReference('');
      setFormNotes('');
    }
  };

  const handleStatusChange = (next: TaxRemittanceStatus) => {
    setFormStatus(next);
    if (!editingRow) return;
    const currentAmount = parseFloat(formAmountDollars || '0');
    if (next === 'unpaid') {
      setFormAmountDollars('0.00');
      setFormPaymentDate('');
    } else if ((next === 'paid' || next === 'verified') && (!Number.isFinite(currentAmount) || currentAmount === 0)) {
      setFormAmountDollars((Math.max(0, editingRow.totalReservedCents) / 100).toFixed(2));
      if (!formPaymentDate) {
        setFormPaymentDate(new Date().toISOString().slice(0, 10));
      }
    }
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
                  {ytd.remittanceCounts.verified} verified · {ytd.remittanceCounts.paid} paid · {ytd.remittanceCounts.unpaid} unpaid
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
                      return (
                        <Fragment key={rowKey}>
                          <tr className="hover:bg-muted/30" data-testid={`row-agency-${row.quarter}-${row.agencyBucket}`}>
                            <td className="py-2.5 px-3 font-medium">Q{row.quarter}</td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-start gap-1.5">
                                {row.lines.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => setExpandedKey(isExpanded ? null : rowKey)}
                                    className="mt-0.5 text-muted-foreground hover:text-foreground"
                                    aria-label={`Toggle tax line detail for Q${row.quarter} ${row.shortName}`}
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
                                  {row.remittance?.confirmationReference && (
                                    <div className="text-xs text-muted-foreground">
                                      Ref: <span className="font-mono">{row.remittance.confirmationReference}</span>
                                      {row.remittance.paymentDate ? ` · ${fmtDate(row.remittance.paymentDate)}` : ''}
                                    </div>
                                  )}
                                  {!row.remittance?.confirmationReference && row.remittance?.paymentDate && (
                                    <div className="text-xs text-muted-foreground">
                                      Paid on {fmtDate(row.remittance.paymentDate)}
                                    </div>
                                  )}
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
                                variant={row.remittance ? 'ghost' : 'outline'}
                                size="sm"
                                onClick={() => openPaymentDialog(row)}
                                data-testid={`btn-remit-${row.quarter}-${row.agencyBucket}`}
                              >
                                <Pencil className="h-3.5 w-3.5 mr-1" />
                                {row.remittance ? 'Edit' : 'Confirm'}
                              </Button>
                            </td>
                          </tr>
                          {isExpanded && row.lines.length > 0 && (
                            <tr className="bg-muted/20">
                              <td colSpan={9} className="px-6 py-3">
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
                                {row.remittance?.notes && (
                                  <div className="mt-2 pt-2 border-t text-xs text-muted-foreground">
                                    <strong>Accountant / payment notes:</strong> {row.remittance.notes}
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

      {/* Payment Confirmation Dialog */}
      <Dialog open={editingRow !== null} onOpenChange={(open) => { if (!open) setEditingRow(null); }}>
        <DialogContent className="sm:max-w-lg" data-testid="dialog-tax-remittance">
          <DialogHeader>
            <DialogTitle>
              {editingRow ? `Q${editingRow.quarter} ${year} — ${editingRow.shortName}` : 'Payment Confirmation'}
            </DialogTitle>
            <DialogDescription>
              {editingRow
                ? `Reserved liability: ${fmtMoney(editingRow.totalReservedCents)} (${editingRow.formReference}). Record payment details from EFTPS, WA ESD, or your accountant.`
                : ''}
            </DialogDescription>
          </DialogHeader>

          {editingRow && (
            <div className="space-y-4 py-1">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="remit-status">Payment Status</Label>
                  <Select value={formStatus} onValueChange={(v) => handleStatusChange(v as TaxRemittanceStatus)}>
                    <SelectTrigger id="remit-status" data-testid="select-remit-status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unpaid">Unpaid</SelectItem>
                      <SelectItem value="paid">Paid (submitted)</SelectItem>
                      <SelectItem value="verified">Verified (reconciled)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="remit-amount">Amount Paid ($)</Label>
                    {editingRow.totalReservedCents > 0 && (
                      <button
                        type="button"
                        className="text-[11px] text-primary underline underline-offset-2"
                        onClick={() => setFormAmountDollars((editingRow.totalReservedCents / 100).toFixed(2))}
                      >
                        Match reserved
                      </button>
                    )}
                  </div>
                  <Input
                    id="remit-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    value={formAmountDollars}
                    onChange={(e) => setFormAmountDollars(e.target.value)}
                    data-testid="input-remit-amount"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="remit-date">Payment Date</Label>
                  <Input
                    id="remit-date"
                    type="date"
                    value={formPaymentDate}
                    onChange={(e) => setFormPaymentDate(e.target.value)}
                    data-testid="input-remit-date"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="remit-ref">Confirmation / EFTPS Ref #</Label>
                  <Input
                    id="remit-ref"
                    placeholder="e.g. EFTPS-2026-0415-8821"
                    value={formReference}
                    onChange={(e) => setFormReference(e.target.value)}
                    data-testid="input-remit-ref"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="remit-notes">Accountant / Payer Notes</Label>
                <Textarea
                  id="remit-notes"
                  rows={3}
                  placeholder="Optional notes (e.g. paid by CPA via EFTPS, verified against bank debit)..."
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  data-testid="input-remit-notes"
                />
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
                  disabled={deleteRemittance.isPending || saveRemittance.isPending}
                  onClick={() => deleteRemittance.mutate(editingRow.remittance!.id)}
                  data-testid="btn-remit-delete"
                >
                  <Trash2 className="h-4 w-4 mr-1" />
                  Clear
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setEditingRow(null)}>
                Cancel
              </Button>
              <Button
                disabled={saveRemittance.isPending || deleteRemittance.isPending}
                onClick={() => saveRemittance.mutate()}
                data-testid="btn-remit-save"
              >
                {saveRemittance.isPending && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                Save Confirmation
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
