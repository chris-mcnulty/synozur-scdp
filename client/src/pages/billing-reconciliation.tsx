import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  AlertTriangle, ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight,
  ClipboardCheck, ExternalLink, FileClock, FileText, History, RotateCcw,
  ShieldCheck, SlidersHorizontal, X,
} from "lucide-react";
import type {
  ReconciliationInventory, ReconciliationPreview,
  ReconciliationRequest, ReconciliationRow, ReconciliationTotals,
} from "@shared/billing-reconciliation";
import { selectableForAction } from "@shared/billing-reconciliation";
import { Layout } from "@/components/layout/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type ReconciliationFilters = {
  clientId?: string; projectId?: string; startDate?: string; endDate?: string;
  kind?: "milestone" | "time" | "expense";
  basis?: "fixed_fee" | "retainer" | "tm" | "capped_tm";
  state?: "open" | "reconciled" | "legacy" | "invoice_linked" | "covered" | "not_ready";
};
type InventoryWithEligibleTotal = ReconciliationInventory & { eligibleTotal?: number };
type PickOption = { id: string; name: string; reference?: string; currency?: string; paymentStatus?: string; paymentDate?: string | null; amount?: number | null; startDate?: string | null; endDate?: string | null; invoiceDate?: string | null };
type ReconciliationHistory = {
  id: string; action: string; reason: string; reference: string | null; billedDate: string | null;
  createdAt: string; actorName: string | null; invoiceId: string | null; milestoneId: string | null;
  reversedAt: string | null; reversalReason: string | null;
  allocations: { kind: string; sourceId: string; amount: number; currency: string; label: string }[];
};
const BASIS = [["fixed_fee", "Fixed fee"], ["retainer", "Retainer"], ["tm", "Time & materials"], ["capped_tm", "Capped T&M"]];
const STATES = [["open", "Open"], ["reconciled", "Reconciled"], ["legacy", "Legacy"], ["invoice_linked", "Invoice linked"], ["covered", "Covered"], ["not_ready", "Not ready"]];
const emptyFilters: ReconciliationFilters = {};
const safeLabel = (value?: string | null) => value?.replaceAll("_", " ") || "Unspecified";
const fmt = (value: number, currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(value); }
  catch { return `${currency} ${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`; }
};
const fmtDate = (value?: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`)) : "—";
const buildParams = (filters: ReconciliationFilters, extras: Record<string, string> = {}) => {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
  Object.entries(extras).forEach(([key, value]) => { if (value) params.set(key, value); });
  return params.toString();
};
const grouped = (totals: ReconciliationTotals[]) => totals || [];

function MoneyLines({ totals }: { totals: ReconciliationTotals[] }) {
  if (!totals?.length) return <span className="text-muted-foreground">No totals</span>;
  return <div className="space-y-1">{totals.map((t) => <div key={t.currency} className="text-xs tabular-nums">
    <span className="font-semibold text-foreground">{t.currency}</span> · milestones {fmt(t.milestones, t.currency)} · services {fmt(t.services, t.currency)} · expenses {fmt(t.expenses, t.currency)}
    {t.hours ? <span className="text-muted-foreground"> · {Number(t.hours).toLocaleString()} h effort</span> : null}
  </div>)}</div>;
}

function StatusBadge({ value }: { value: string }) {
  const tone = ["eligible", "approved", "open"].includes(value) ? "border-emerald-300 bg-emerald-50 text-emerald-800"
    : ["legacy", "invoice_linked", "reconciled", "covered"].includes(value) ? "border-sky-200 bg-sky-50 text-sky-800"
      : ["not_ready", "rejected", "nonbillable"].includes(value) ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-900";
  return <Badge variant="outline" className={`capitalize ${tone}`}>{safeLabel(value)}</Badge>;
}

export default function BillingReconciliation() {
  const { toast } = useToast();
  const [filters, setFilters] = useState<ReconciliationFilters>(emptyFilters);
  const [page, setPage] = useState(0);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<Record<string, Set<string>>>({});
  const [allMatching, setAllMatching] = useState<Record<string, boolean>>({});
  const [action, setAction] = useState<"invoice" | "milestone" | "external">("invoice");
  const [invoiceId, setInvoiceId] = useState("");
  const [milestoneId, setMilestoneId] = useState("");
  const [reference, setReference] = useState("");
  const [billedDate, setBilledDate] = useState("");
  const [reason, setReason] = useState("");
  const [includeExpenses, setIncludeExpenses] = useState(false);
  const [preview, setPreview] = useState<ReconciliationPreview | null>(null);
  const [reverseTarget, setReverseTarget] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);

  const inventoryKey = ["/api/billing/reconciliation", filters, page, expanded];
  const inventoryQuery = useQuery<InventoryWithEligibleTotal>({
    queryKey: inventoryKey,
    queryFn: () => apiRequest(`/api/billing/reconciliation?${buildParams(filters, { page: String(page), pageSize: "25", projectId: expanded || "" })}`),
  });
  const clientsQuery = useQuery<any[]>({ queryKey: ["/api/clients"] });
  const projectsQuery = useQuery<any[]>({ queryKey: ["/api/projects"] });
  const optionsQuery = useQuery<{ invoices: PickOption[]; milestones: PickOption[] }>({
    queryKey: ["/api/billing/reconciliation/options", expanded],
    queryFn: () => apiRequest(`/api/billing/reconciliation/options?${buildParams({}, { projectId: expanded || "" })}`),
    enabled: !!expanded,
  });
  const historyQuery = useQuery<ReconciliationHistory[]>({
    queryKey: ["/api/billing/reconciliation/history", expanded],
    queryFn: () => apiRequest(`/api/billing/reconciliation/history?${buildParams({}, { projectId: expanded || "" })}`),
    enabled: !!expanded && historyOpen,
  });

  const resetReview = () => { setSelected({}); setAllMatching({}); setPreview(null); };
  const refreshBillingData = () => {
    [
      ["/api/billing/reconciliation"],
      ["/api/billing/reconciliation/options"],
      ["/api/billing/unbilled-items"],
      ["/api/billing/project-summaries"],
      ["/api/time-entries"],
      ["/api/expenses/admin"],
      ["/api/payment-milestones/all"],
      ["/api/projects"],
    ].forEach(queryKey => queryClient.invalidateQueries({ queryKey }));
    queryClient.invalidateQueries({ queryKey: ["/api/billing/reconciliation/history", expanded] });
  };
  useEffect(() => { setPage(0); resetReview(); setExpanded(null); }, [filters]);
  useEffect(() => { setPage(0); resetReview(); setAction("invoice"); setInvoiceId(""); setMilestoneId(""); setReference(""); setReason(""); setBilledDate(""); setIncludeExpenses(false); setHistoryOpen(false); }, [expanded]);
  useEffect(() => { setSelected({}); setAllMatching({}); setPreview(null); }, [action]);
  useEffect(() => { setPreview(null); }, [action, invoiceId, milestoneId, reference, billedDate, reason, includeExpenses]);

  const projects = inventoryQuery.data?.projects || [];
  const visibleRows = inventoryQuery.data?.items || [];
  const projectRows = expanded ? visibleRows.filter(row => row.projectId === expanded) : [];
  const options = optionsQuery.data || { invoices: [], milestones: [] };
  const picked = selected[expanded || ""] || new Set<string>();
  const eligibleCount = Math.max(0, (action === "milestone" ? inventoryQuery.data?.eligibleCoverageTotal || 0 : inventoryQuery.data?.eligibleTotal || 0) -
    (includeExpenses ? 0 : action === "milestone" ? inventoryQuery.data?.eligibleCoverageExpenseTotal || 0 : inventoryQuery.data?.eligibleExpenseTotal || 0));
  const selectCount = allMatching[expanded || ""] ? eligibleCount : picked.size;
  const byKind = useMemo(() => ({
    milestone: projectRows.filter(row => row.kind === "milestone"),
    time: projectRows.filter(row => row.kind === "time"),
    expense: projectRows.filter(row => row.kind === "expense"),
  }), [projectRows]);
  const selectionPayload = (): ReconciliationRequest["selection"] => allMatching[expanded || ""]
    ? { allMatching: true }
    : { keys: Array.from(picked) };
  const invalidDateRange = !!filters.startDate && !!filters.endDate && filters.startDate > filters.endDate;
  const requestPayload = (): ReconciliationRequest => ({
    projectId: expanded || "", filters, selection: selectionPayload(), action,
    ...(action === "invoice" ? { invoiceId } : {}),
    ...(action === "milestone" ? { milestoneId } : {}),
    ...(action === "external" ? { reference: reference.trim(), billedDate } : {}),
    reason: reason.trim(), includeExpenses,
  });

  const previewMutation = useMutation({
    mutationFn: () => apiRequest("/api/billing/reconciliation/preview", { method: "POST", body: JSON.stringify(requestPayload()) }) as Promise<ReconciliationPreview>,
    onSuccess: data => setPreview(data),
    onError: error => toast({ title: "Preview could not be prepared", description: error.message, variant: "destructive" }),
  });
  const commitMutation = useMutation({
    mutationFn: () => apiRequest("/api/billing/reconciliation/commit", { method: "POST", body: JSON.stringify({ request: requestPayload(), token: preview?.token }) }),
    onSuccess: () => {
      toast({ title: "Reconciliation recorded", description: "Billing attribution and coverage flags may be updated. Effort, amounts, approvals, receipts, and recognized revenue remain unchanged." });
      resetReview();
      refreshBillingData();
    },
    onError: error => toast({ title: "Commit failed", description: error.message, variant: "destructive" }),
  });
  const reverseMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/billing/reconciliation/${id}/reverse`, { method: "POST", body: JSON.stringify({ reason: reverseReason.trim() }) }),
    onSuccess: () => {
      toast({ title: "Reconciliation reversed", description: "Reversal updates billing attribution as applicable; effort, amounts, approvals, receipts, and recognized revenue remain unchanged." });
      setReverseTarget(null); setReverseReason("");
      refreshBillingData();
    },
    onError: error => toast({ title: "Undo could not be completed", description: error.message, variant: "destructive" }),
  });

  const toggleRow = (key: string, checked: boolean) => {
    setPreview(null);
    setAllMatching(prev => ({ ...prev, [expanded || ""]: false }));
    setSelected(prev => {
      const next = new Set(prev[expanded || ""] || []);
      checked ? next.add(key) : next.delete(key);
      return { ...prev, [expanded || ""]: next };
    });
  };
  const selectable = projectRows.filter(row => selectableForAction(row, action, includeExpenses));
  const selectPage = (checked: boolean) => {
    setPreview(null);
    setAllMatching(prev => ({ ...prev, [expanded || ""]: false }));
    setSelected(prev => {
      const next = new Set(prev[expanded || ""] || []);
      selectable.forEach(row => checked ? next.add(row.key) : next.delete(row.key));
      return { ...prev, [expanded || ""]: next };
    });
  };
  const canPreview = !!expanded && selectCount > 0 && !invalidDateRange && (action !== "external" || !!billedDate) && !!reason.trim() && reason.trim().length >= 5
    && (action !== "invoice" || !!invoiceId) && (action !== "milestone" || !!milestoneId)
    && (action !== "external" || !!reference.trim());
  const setFilter = (key: keyof ReconciliationFilters, value: string) => setFilters(prev => ({ ...prev, [key]: value === "all" ? undefined : value || undefined }));
  const clientOptions: PickOption[] = (clientsQuery.data || []).map((item: any) => ({ id: String(item.id), name: item.name || item.displayName || String(item.id) }));
  const projectOptions: PickOption[] = (projectsQuery.data || []).map((item: any) => ({ id: String(item.id), name: item.name || item.projectName || String(item.id) }));
  const pageCount = Math.max(1, Math.ceil((inventoryQuery.data?.total || 0) / (inventoryQuery.data?.pageSize || 25)));

  const renderRows = (title: string, rows: ReconciliationRow[]) => <section key={title} className="space-y-2">
    <div className="flex items-center justify-between border-b border-border/70 pb-2">
      <h3 className="text-sm font-semibold tracking-wide text-foreground">{title} <span className="font-normal text-muted-foreground">({rows.length} on this page)</span></h3>
      <span className="text-xs text-muted-foreground">{title === "Time" ? "Effort shown; fixed-fee effort is not additional revenue." : ""}</span>
    </div>
    {!rows.length ? <p className="py-3 text-sm text-muted-foreground">No {title.toLowerCase()} items on this page.</p> :
      <div className="overflow-x-auto rounded-lg border border-border/70">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="bg-muted/65 text-xs uppercase tracking-wide text-muted-foreground"><tr>
            <th className="w-10 p-3"><span className="sr-only">Select</span></th><th className="p-3">Business date</th><th className="p-3">Source / item</th><th className="p-3">Basis</th><th className="p-3">Effort</th><th className="p-3">Amount</th><th className="p-3">Review facts</th><th className="p-3">Source record</th>
          </tr></thead>
          <tbody className="divide-y divide-border/60">
            {rows.map(row => <tr key={row.key} className={!row.eligible ? "bg-muted/30" : "hover:bg-accent/25"}>
              <td className="p-3 align-top"><Checkbox aria-label={`Select ${row.label}`} checked={selectableForAction(row, action, includeExpenses) && (allMatching[expanded || ""] || picked.has(row.key))} disabled={!selectableForAction(row, action, includeExpenses) || allMatching[expanded || ""]} onCheckedChange={v => toggleRow(row.key, v === true)} /></td>
              <td className="whitespace-nowrap p-3 align-top text-muted-foreground">{fmtDate(row.date)}</td>
              <td className="max-w-64 p-3 align-top"><div className="font-medium">{row.label}</div><div className="mt-1 flex flex-wrap gap-1"><Badge variant="outline" className="text-[10px]">{row.kind}</Badge><StatusBadge value={row.state} /></div></td>
              <td className="p-3 align-top"><span className="capitalize">{safeLabel(row.basis)}</span>{row.kind === "time" && ["fixed_fee", "retainer"].includes(row.basis) && <div className="mt-1 text-xs text-muted-foreground">Effort only</div>}</td>
              <td className="p-3 align-top tabular-nums">{row.hours ? `${Number(row.hours).toLocaleString()} h` : "—"}</td>
              <td className="p-3 align-top tabular-nums"><div>{fmt(row.amount, row.currency)}</div>{row.expenseAmount > 0 && <div className="text-xs text-muted-foreground">Expense {fmt(row.expenseAmount, row.currency)}</div>}</td>
              <td className="max-w-64 p-3 align-top"><div className="flex flex-wrap gap-1">{row.kind === "milestone" ? <><Badge variant="outline">Billing: {safeLabel(row.billingStatus)}</Badge><Badge variant="outline">Delivery: {safeLabel(row.approval)}</Badge></> : <StatusBadge value={row.approval} />}{!row.billable && <Badge variant="outline">Non-billable</Badge>}{row.invoiceId && <Badge variant="outline">Invoice linked</Badge>}{row.paymentStatus && <Badge variant="outline">Payment: {safeLabel(row.paymentStatus)}</Badge>}{row.paymentDate && <Badge variant="outline">Paid {fmtDate(row.paymentDate)}</Badge>}{!row.eligible && <Badge variant="outline">{row.invoiceId ? "Already linked" : "Not selectable"}</Badge>}</div>
                {row.vendorInvoiceLinked && <p className="mt-1 text-xs text-muted-foreground">Vendor/AP invoice linked; not proof of client billing.</p>}
                {row.kind === "expense" && <p className="mt-1 text-xs text-muted-foreground">Reimbursement: {row.reimbursementStatus || "not recorded"} · client-paid flag: {row.clientPaid ? "yes" : "no"}. Unchanged by reconciliation.</p>}
                {!row.eligible && <p className="mt-1 text-xs text-muted-foreground">{row.invoiceId ? "Already attributed to an invoice; no further billing action is needed here. Delivery status is separate from billing. To correct a reconciliation link, use its history and reverse it first." : "This record is covered, non-billable, or not approved for billing. Inspect its source record or reconciliation history."}</p>}</td>
              <td className="p-3 align-top"><Link href={row.invoiceId ? `/billing/batches/${encodeURIComponent(row.invoiceId)}` : `/projects/${row.projectId}`} className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"><ExternalLink className="h-3.5 w-3.5" />{row.invoiceId ? "Inspect invoice" : "Inspect project"}</Link>{row.source && <p className="mt-1 max-w-52 break-words text-xs text-muted-foreground">{row.source}</p>}</td>
            </tr>)}
          </tbody>
        </table>
      </div>}
  </section>;

  return <Layout>
    <div className="mx-auto max-w-[1500px] space-y-5 pb-10">
      <header className="relative overflow-hidden rounded-2xl border border-border/70 bg-card/85 px-5 py-6 shadow-sm md:px-8">
        <div className="absolute right-0 top-0 h-32 w-64 rounded-bl-full bg-primary/5" />
        <div className="relative flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div><div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary"><ShieldCheck className="h-4 w-4" />Financial controls / reconciliation</div>
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Billing reconciliation</h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">Review historic project effort, expenses, milestones, and billing facts. Record controlled billing attribution updates without changing underlying effort, amounts, approvals, receipts, or recognized revenue.</p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-primary/15 bg-primary/[0.04] px-3 py-2 text-xs text-muted-foreground"><ClipboardCheck className="h-4 w-4 shrink-0 text-primary" /><span>Auditable attribution · financial source facts retained</span></div>
        </div>
      </header>

      <Card className="border-border/70 bg-card/90">
        <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-base"><SlidersHorizontal className="h-4 w-4 text-primary" />Scope the review</CardTitle><CardDescription>Business dates and commercial context narrow the inventory. Changing filters clears selections and any prepared preview.</CardDescription></CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="space-y-1.5"><Label className="text-xs">Item type</Label><Select value={filters.kind || "all"} onValueChange={v => setFilter("kind", v)}><SelectTrigger aria-label="Item type"><SelectValue placeholder="All item types" /></SelectTrigger><SelectContent><SelectItem value="all">All item types</SelectItem><SelectItem value="milestone">Milestones</SelectItem><SelectItem value="time">Time entries</SelectItem><SelectItem value="expense">Expenses</SelectItem></SelectContent></Select></div>
          <div className="space-y-1.5"><Label className="text-xs">Client</Label><Select value={filters.clientId || "all"} onValueChange={v => setFilter("clientId", v)}><SelectTrigger><SelectValue placeholder="All clients" /></SelectTrigger><SelectContent><SelectItem value="all">All clients</SelectItem>{clientOptions.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label className="text-xs">Project</Label><Select value={filters.projectId || "all"} onValueChange={v => setFilter("projectId", v)}><SelectTrigger><SelectValue placeholder="All projects" /></SelectTrigger><SelectContent><SelectItem value="all">All projects</SelectItem>{projectOptions.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label className="text-xs">Business date from</Label><Input type="date" value={filters.startDate || ""} onChange={e => setFilter("startDate", e.target.value)} /></div>
          <div className="space-y-1.5"><Label className="text-xs">Business date to</Label><Input type="date" value={filters.endDate || ""} onChange={e => setFilter("endDate", e.target.value)} /></div>
          <div className="space-y-1.5"><Label className="text-xs">Billing basis</Label><Select value={filters.basis || "all"} onValueChange={v => setFilter("basis", v)}><SelectTrigger><SelectValue placeholder="All bases" /></SelectTrigger><SelectContent><SelectItem value="all">All bases</SelectItem>{BASIS.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1.5"><Label className="text-xs">Reconciliation state</Label><Select value={filters.state || "all"} onValueChange={v => setFilter("state", v)}><SelectTrigger><SelectValue placeholder="All states" /></SelectTrigger><SelectContent><SelectItem value="all">All states</SelectItem>{STATES.map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent></Select></div>
          {filters.startDate && filters.endDate && filters.startDate > filters.endDate && <p className="text-sm text-destructive sm:col-span-2 lg:col-span-6">Start date must be on or before end date.</p>}
        </CardContent>
      </Card>

      {inventoryQuery.isLoading ? <div className="space-y-3" aria-label="Loading reconciliation inventory">{[1, 2, 3].map(i => <div key={i} className="h-20 animate-pulse rounded-xl border bg-card/70" />)}</div>
        : inventoryQuery.error ? <Card className="border-destructive/30"><CardContent className="flex flex-col items-start gap-3 py-8"><AlertTriangle className="h-6 w-6 text-destructive" /><p className="font-semibold">Inventory could not be loaded</p><p className="text-sm text-muted-foreground">{(inventoryQuery.error as Error).message}</p><Button variant="outline" onClick={() => inventoryQuery.refetch()}>Retry</Button></CardContent></Card>
          : <Card className="overflow-hidden border-border/70 bg-card/90">
            <CardHeader className="border-b border-border/60 bg-muted/20 pb-4"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><CardTitle className="text-base">Matching projects <span className="ml-1 font-mono text-sm text-muted-foreground">{projects.length}</span></CardTitle><CardDescription>Project summaries reflect the full matching scope; item rows are reviewed project by project.</CardDescription></div><Badge variant="outline" className="w-fit">{inventoryQuery.data?.total || 0} rows on current page scope</Badge></div></CardHeader>
            {!projects.length ? <CardContent className="py-12 text-center"><div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-muted"><FileClock className="h-5 w-5 text-muted-foreground" /></div><p className="font-medium">No billing records match this scope</p><p className="mt-1 text-sm text-muted-foreground">Adjust the filters to review another set of projects.</p></CardContent>
              : <div className="divide-y divide-border/70">{projects.map(project => <div key={project.id}>
                <button className="flex w-full flex-col gap-3 px-4 py-4 text-left transition-colors hover:bg-accent/25 sm:flex-row sm:items-center sm:justify-between md:px-6" onClick={() => setExpanded(expanded === project.id ? null : project.id)} aria-expanded={expanded === project.id}>
                  <span className="flex min-w-0 items-start gap-3">{expanded === project.id ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}<span className="min-w-0"><span className="block truncate font-semibold">{project.name}</span><span className="mt-0.5 block text-xs text-muted-foreground">{project.clientName} · {project.count} review rows</span></span></span>
                  <span className="flex flex-wrap items-center gap-x-5 gap-y-2 pl-7 sm:pl-0"><MoneyLines totals={grouped(project.totals)} /><span className="text-xs font-medium text-primary">{expanded === project.id ? "Close review" : "Review project"}</span></span>
                </button>
                {expanded === project.id && <div className="space-y-5 border-t border-border/50 bg-muted/[0.13] p-4 md:p-6">
                  {optionsQuery.isLoading ? <div className="h-10 animate-pulse rounded bg-muted" /> : optionsQuery.error ? <div className="flex items-center justify-between rounded-lg border border-destructive/30 p-3 text-sm"><span>Invoice and milestone options failed to load.</span><Button size="sm" variant="outline" onClick={() => optionsQuery.refetch()}>Retry</Button></div> : null}
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="rounded-lg border bg-card/80 p-3"><p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Milestone value</p>{grouped(project.totals).map(t => <p key={t.currency} className="text-sm tabular-nums">{t.currency} {fmt(t.milestones, t.currency)}</p>)}</div>
                    <div className="rounded-lg border bg-card/80 p-3"><p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Time / effort and recoverable services</p>{grouped(project.totals).map(t => <p key={t.currency} className="text-sm tabular-nums">{t.currency} · {t.hours} h effort · {fmt(t.services, t.currency)} services</p>)}</div>
                    <div className="rounded-lg border bg-card/80 p-3"><p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Expense reimbursements</p>{grouped(project.totals).map(t => <p key={t.currency} className="text-sm tabular-nums">{t.currency} {fmt(t.expenses, t.currency)}</p>)}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card/80 p-3">
                    <Button size="sm" variant="outline" disabled={!selectable.length} onClick={() => selectPage(true)}>Select eligible on page ({selectable.length})</Button>
                    <Button size="sm" variant="outline" disabled={!eligibleCount} onClick={() => { setPreview(null); setAllMatching(prev => ({ ...prev, [project.id]: true })); setSelected(prev => ({ ...prev, [project.id]: new Set() })); }}>Select all eligible matching in project ({eligibleCount})</Button>
                    <Button size="sm" variant="ghost" disabled={!selectCount} onClick={() => { setPreview(null); setAllMatching(prev => ({ ...prev, [project.id]: false })); setSelected(prev => ({ ...prev, [project.id]: new Set() })); }}>Clear</Button>
                    <span className="ml-auto text-sm font-semibold">{selectCount.toLocaleString()} selected{allMatching[project.id] ? " · all matching" : ""}</span>
                  </div>
                  {allMatching[project.id] && <div className="rounded-md border border-amber-300/60 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">All eligible matching items in this project will be included, not only the rows visible below. Expense inclusion still requires explicit confirmation.</div>}
                  <div className="space-y-6">{renderRows("Milestones", byKind.milestone)}{renderRows("Time", byKind.time)}{renderRows("Expenses", byKind.expense)}</div>
                  <div className="flex flex-col justify-between gap-3 border-t border-border/60 pt-3 sm:flex-row sm:items-center">
                    <span className="text-xs text-muted-foreground">Page {(inventoryQuery.data?.page ?? page) + 1} of {pageCount} · 25 rows per page</span>
                    <div className="flex gap-2"><Button size="sm" variant="outline" disabled={page <= 0 || inventoryQuery.isFetching} onClick={() => setPage(v => v - 1)}><ArrowLeft className="mr-1 h-3.5 w-3.5" />Previous</Button><Button size="sm" variant="outline" disabled={page + 1 >= pageCount || inventoryQuery.isFetching} onClick={() => setPage(v => v + 1)}>Next<ArrowRight className="ml-1 h-3.5 w-3.5" /></Button></div>
                  </div>

                  <Card className="border-primary/20 bg-card">
                    <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-base"><ClipboardCheck className="h-4 w-4 text-primary" />Prepare an auditable record</CardTitle><CardDescription>Reconciliation can update billing attribution and coverage flags, plus milestone billing status. It does not change effort, recorded amounts, approvals, receipts, or recognized revenue.</CardDescription></CardHeader>
                    <CardContent className="space-y-4">
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="space-y-1.5"><Label className="text-xs">Record against</Label><Select value={action} onValueChange={v => setAction(v as typeof action)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="invoice">Existing invoice</SelectItem><SelectItem value="milestone">Payment milestone</SelectItem><SelectItem value="external">External billing record</SelectItem></SelectContent></Select></div>
                        {action === "invoice" && <div className="space-y-1.5"><Label className="text-xs">Invoice</Label><Select value={invoiceId} onValueChange={setInvoiceId}><SelectTrigger><SelectValue placeholder="Choose invoice" /></SelectTrigger><SelectContent>{options.invoices.map(i => <SelectItem key={i.id} value={i.id}><span className="block text-left"><span className="block">{i.reference} · {i.amount == null ? "Total not recorded" : fmt(i.amount, i.currency || "USD")} · {safeLabel(i.paymentStatus)}</span><span className="block text-xs text-muted-foreground">Period: {fmtDate(i.startDate)} – {fmtDate(i.endDate)} · Invoice date: {fmtDate(i.invoiceDate)}{i.paymentDate ? ` · paid ${fmtDate(i.paymentDate)}` : ""}</span></span></SelectItem>)}</SelectContent></Select></div>}
                        {action === "milestone" && <div className="space-y-1.5"><Label className="text-xs">Milestone</Label><Select value={milestoneId} onValueChange={setMilestoneId}><SelectTrigger><SelectValue placeholder="Choose milestone" /></SelectTrigger><SelectContent>{options.milestones.map(m => <SelectItem key={m.id} value={m.id}>{m.name} · {fmt(Number(m.amount || 0), m.currency || "USD")}</SelectItem>)}</SelectContent></Select></div>}
                        {action === "external" && <div className="space-y-1.5"><Label className="text-xs">External reference <span className="text-destructive">*</span></Label><Input value={reference} maxLength={200} placeholder="e.g. client ledger / ERP ref" onChange={e => setReference(e.target.value)} /></div>}
                        {action === "external" && <div className="space-y-1.5"><Label className="text-xs">Business billed date <span className="text-destructive">*</span></Label><Input type="date" value={billedDate} onChange={e => setBilledDate(e.target.value)} /></div>}
                      </div>
                      <div className="space-y-1.5"><Label className="text-xs">Reason for reconciliation <span className="text-destructive">*</span></Label><textarea className="min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring" value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} placeholder="Explain the source evidence and why this reconciliation is being recorded (at least 5 characters)." /></div>
                      <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-amber-300/60 bg-amber-50/60 p-3 text-sm">
                        <Checkbox checked={includeExpenses} onCheckedChange={v => {
                          const included = v === true;
                          setIncludeExpenses(included);
                          if (!included && expanded) setSelected(prev => ({ ...prev, [expanded]: new Set(Array.from(prev[expanded] || []).filter(key => !key.startsWith("expense:"))) }));
                        }} />
                        <span><span className="font-semibold">Include eligible expenses</span><span className="mt-0.5 block text-xs text-muted-foreground">Expenses are excluded unless explicitly checked. The preview will list expense allocations separately.</span></span>
                      </label>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="max-w-2xl text-xs text-muted-foreground">Fixed-fee and retainer hours are effort context only; they never create extra revenue. Amounts remain separated by currency.</p>
                        <Button onClick={() => previewMutation.mutate()} disabled={!canPreview || previewMutation.isPending || optionsQuery.isLoading}><ClipboardCheck className="mr-2 h-4 w-4" />{previewMutation.isPending ? "Preparing…" : "Preview selection"}</Button>
                      </div>
                      {previewMutation.isError && <p role="alert" className="text-sm text-destructive">{previewMutation.error.message}</p>}
                    </CardContent>
                  </Card>

                  {preview && <Card className="border-emerald-300/50 bg-emerald-50/35">
                    <CardHeader className="pb-3"><div className="flex items-start justify-between gap-3"><div><CardTitle className="flex items-center gap-2 text-base"><Check className="h-4 w-4 text-emerald-700" />Confirm reconciliation</CardTitle><CardDescription>Server-calculated preview · {preview.count} records · verify the details before writing the audit record.</CardDescription></div><Button variant="ghost" size="icon" aria-label="Discard preview" onClick={() => setPreview(null)}><X className="h-4 w-4" /></Button></div></CardHeader>
                    <CardContent className="space-y-4">
                      <MoneyLines totals={preview.totals} />
                      <div className="max-h-72 overflow-auto rounded-md border bg-background">
                        <table className="w-full min-w-[500px] text-left text-sm"><thead className="sticky top-0 bg-muted text-xs uppercase text-muted-foreground"><tr><th className="p-2.5">Item</th><th className="p-2.5">Type</th><th className="p-2.5">Amount</th><th className="p-2.5">State</th></tr></thead><tbody className="divide-y">{preview.items.map(item => <tr key={item.key}><td className="p-2.5">{item.label}</td><td className="p-2.5 capitalize">{item.kind}</td><td className="p-2.5 tabular-nums">{fmt(item.amount, item.currency)}</td><td className="p-2.5"><StatusBadge value={item.state} /></td></tr>)}</tbody></table>
                      </div>
                      {preview.invoice && <p className="text-sm">Target invoice: <strong>{preview.invoice.reference}</strong> · {safeLabel(preview.invoice.paymentStatus)}{preview.invoice.paymentDate ? ` · payment date ${fmtDate(preview.invoice.paymentDate)}` : ""}</p>}
                      <div className="flex flex-col justify-between gap-3 border-t border-emerald-900/10 pt-3 sm:flex-row sm:items-center"><p className="text-xs text-muted-foreground">Confirmation may update billing attribution/coverage flags and milestone billing status; it does not change effort, amounts, approvals, receipts, or recognized revenue.</p><div className="flex gap-2"><Button variant="outline" onClick={() => setPreview(null)}>Back to review</Button><Button onClick={() => commitMutation.mutate()} disabled={commitMutation.isPending}>{commitMutation.isPending ? "Recording…" : "Confirm and record"}</Button></div></div>
                      {commitMutation.isError && <p role="alert" className="text-sm text-destructive">{commitMutation.error.message}</p>}
                    </CardContent>
                  </Card>}

                  <Card className="border-border/70 bg-card/75">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 py-3"><div><CardTitle className="flex items-center gap-2 text-sm"><History className="h-4 w-4" />Reconciliation history</CardTitle><CardDescription className="mt-1 text-xs">Append-only audit trail with reason and actor.</CardDescription></div><Button size="sm" variant="outline" onClick={() => setHistoryOpen(v => !v)}>{historyOpen ? "Hide history" : "Load history"}</Button></CardHeader>
                    {historyOpen && <CardContent className="pt-0">{historyQuery.isLoading ? <div className="h-14 animate-pulse rounded bg-muted" /> : historyQuery.error ? <div className="flex items-center justify-between text-sm text-destructive"><span>{(historyQuery.error as Error).message}</span><Button size="sm" variant="outline" onClick={() => historyQuery.refetch()}>Retry</Button></div> : !historyQuery.data?.length ? <p className="py-4 text-sm text-muted-foreground">No reconciliation history for this project.</p> : <div className="space-y-3">{historyQuery.data.map(entry => <div key={entry.id} className="rounded-lg border p-3">
                      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start"><div><div className="flex flex-wrap items-center gap-2"><Badge variant="outline" className="capitalize">{safeLabel(entry.action)}</Badge><span className="text-xs text-muted-foreground">{entry.actorName || "Unknown actor"} · {new Date(entry.createdAt).toLocaleString()}</span>{entry.reversedAt && <Badge variant="secondary">Reversed {new Date(entry.reversedAt).toLocaleDateString()}</Badge>}</div><p className="mt-2 text-sm font-medium">{entry.reason}</p><p className="mt-1 text-xs text-muted-foreground">Reference: {entry.reference || "—"} · billed {fmtDate(entry.billedDate)}{entry.invoiceId ? ` · invoice ${entry.invoiceId}` : ""}{entry.milestoneId ? ` · milestone ${entry.milestoneId}` : ""}</p></div>
                        {!entry.reversedAt && <Button size="sm" variant="outline" onClick={() => { setReverseTarget(entry.id); setReverseReason(""); }}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />Reverse</Button>}</div>
                      <div className="mt-3 flex flex-wrap gap-2">{entry.allocations.map((allocation, i) => <span key={`${allocation.kind}-${allocation.sourceId}-${i}`} className="rounded-md bg-muted px-2 py-1 text-xs">{allocation.label} · {allocation.kind} · {fmt(allocation.amount, allocation.currency)}</span>)}</div>
                      {entry.reversedAt && <p className="mt-2 text-xs text-amber-800">Reversal reason: {entry.reversalReason || "—"}</p>}
                      {reverseTarget === entry.id && <div className="mt-3 space-y-2 rounded-md border border-amber-300/60 bg-amber-50/60 p-3"><Label className="text-xs">Reason for safe reversal (required)</Label><Input value={reverseReason} maxLength={2000} onChange={e => setReverseReason(e.target.value)} placeholder="Explain why this reconciliation is being reversed" /><div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setReverseTarget(null)}>Cancel</Button><Button size="sm" variant="destructive" disabled={reverseReason.trim().length < 5 || reverseMutation.isPending} onClick={() => reverseMutation.mutate(entry.id)}>{reverseMutation.isPending ? "Reversing…" : "Confirm reversal"}</Button></div>{reverseMutation.isError && <p role="alert" className="text-xs text-destructive">{reverseMutation.error.message}</p>}</div>}
                    </div>)}</div>}</CardContent>}
                  </Card>
                </div>}
              </div>)}</div>}
          </Card>}

      <footer className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/25 p-3 text-xs text-muted-foreground"><FileText className="mt-0.5 h-4 w-4 shrink-0" /><p>Reconciliation can update billing attribution and coverage flags and milestone billing status. Original effort, amounts, approvals, receipts, and recognized revenue are not changed.</p></footer>
    </div>
  </Layout>;
}
