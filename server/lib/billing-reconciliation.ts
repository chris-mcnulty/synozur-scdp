import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  projects, clients, timeEntries, expenses, projectMilestones, commercialBuckets,
  invoiceBatches, invoiceLines, users, billingReconciliations as events,
  billingReconciliationAllocations as allocations,
} from "@shared/schema";
import {
  reconciliationRequest, selectableForAction, type ReconciliationRequest, type ReconciliationRow,
  type ReconciliationTotals,
} from "@shared/billing-reconciliation";
import { db } from "../db";
import { isCommercialTimeRecoverable } from "./commercial-buckets";
import { calculateInvoiceTotals, invoiceLineAmount } from "@shared/invoice-totals";

export function reconciliationInvoiceOption(batch: any, lines: any[]) {
  const taxable = lines.filter(line => line.batchId === batch.batchId && line.taxable !== false)
    .reduce((sum, line) => sum + invoiceLineAmount(line), 0);
  return {
    id: batch.batchId, reference: batch.glInvoiceNumber || batch.batchId,
    currency: batch.quoteCurrency || "USD", startDate: batch.startDate, endDate: batch.endDate,
    invoiceDate: batch.asOfDate, amount: batch.totalAmount == null ? null : calculateInvoiceTotals(batch, taxable).gross,
    paymentStatus: batch.paymentStatus, paymentDate: batch.paymentDate,
  };
}

export function milestoneBillingStatus(source: any, invoice?: any) {
  return invoice?.status === "finalized" ? (invoice.paymentStatus === "paid" ? "paid" : "invoiced")
    : source.invoiceStatus || "planned";
}

export class ReconciliationError extends Error {
  constructor(message: string, public status = 409) { super(message); }
}
const fail = (message: string): never => { throw new ReconciliationError(message); };
export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const money = (value: unknown) => Math.round(Number(value || 0) * 100) / 100;
const cents = (value: unknown) => Math.round(Number(value || 0) * 100);
export const effectiveBasis = (project: any, bucket?: any) =>
  bucket?.basis || project.commercialBasis ||
  (["milestone", "fixed-price", "fixed_price"].includes(project.commercialScheme) ? "fixed_fee" : project.commercialScheme);
export function summarize(rows: ReconciliationRow[]): ReconciliationTotals[] {
  const totals = new Map<string, ReconciliationTotals>();
  for (const row of rows) {
    const t = totals.get(row.currency) || { currency: row.currency, milestones: 0, hours: 0, services: 0, expenses: 0 };
    // These columns deliberately have no combined "revenue" total.
    if (row.kind === "milestone") t.milestones = money(t.milestones + row.amount);
    t.hours = money(t.hours + row.hours);
    t.services = money(t.services + row.serviceAmount);
    t.expenses = money(t.expenses + row.expenseAmount);
    totals.set(row.currency, t);
  }
  return [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

/** One tenant boundary, used identically by inventory, preview and commit. */
export async function loadInventory(tenantId: string, executor: any = db) {
  const projectRows = await executor.select({ project: projects, clientName: clients.name })
    .from(projects).innerJoin(clients, and(eq(clients.id, projects.clientId), eq(clients.tenantId, tenantId)))
    .where(eq(projects.tenantId, tenantId)).orderBy(projects.id);
  const ids = projectRows.map((r: any) => r.project.id);
  if (!ids.length) return { rows: [] as ReconciliationRow[], projectRows, raw: new Map<string, any>(), batches: [], lines: [], active: [] };
  const [times, costs, milestones, buckets, batches, lines, active] = await Promise.all([
    executor.select().from(timeEntries).where(inArray(timeEntries.projectId, ids)).orderBy(timeEntries.id),
    executor.select().from(expenses).where(inArray(expenses.projectId, ids)).orderBy(expenses.id),
    executor.select().from(projectMilestones).where(inArray(projectMilestones.projectId, ids)).orderBy(projectMilestones.id),
    executor.select().from(commercialBuckets).where(and(eq(commercialBuckets.tenantId, tenantId), inArray(commercialBuckets.projectId, ids))),
    executor.select().from(invoiceBatches).where(eq(invoiceBatches.tenantId, tenantId)).orderBy(invoiceBatches.batchId),
    executor.select({ line: invoiceLines }).from(invoiceLines)
      .innerJoin(projects, and(eq(projects.id, invoiceLines.projectId), eq(projects.tenantId, tenantId)))
      .innerJoin(invoiceBatches, and(eq(invoiceBatches.batchId, invoiceLines.batchId), eq(invoiceBatches.tenantId, tenantId)))
      .where(inArray(invoiceLines.projectId, ids)).orderBy(invoiceLines.id),
    executor.select({ allocation: allocations, event: events }).from(allocations)
      .innerJoin(events, and(eq(events.id, allocations.reconciliationId), eq(events.tenantId, tenantId)))
      .where(and(eq(allocations.tenantId, tenantId), eq(allocations.active, true))),
  ]);
  const batchMap = new Map<string, any>(batches.map((b: any) => [b.batchId, b]));
  const projectMap = new Map<string, any>(projectRows.map((r: any) => [r.project.id, r.project]));
  const bucketMap = new Map<string, any>(buckets.map((b: any) => [b.id, b]));
  const activeMap = new Map<string, any>(active.map((a: any) => [`${a.allocation.kind}:${a.allocation.sourceId}`, a]));
  const raw = new Map<string, any>();
  const rows: ReconciliationRow[] = [];
  for (const [kind, sources] of [["milestone", milestones.filter((m: any) => m.isPaymentMilestone)], ["time", times], ["expense", costs]] as const) {
    for (const source of sources) {
      const project = projectMap.get(source.projectId);
      const bucket = bucketMap.get(source.commercialBucketId);
      const basis = effectiveBasis(project, bucket);
      const key = `${kind}:${source.id}`;
      const audit = activeMap.get(key);
      const nativeLines = lines.map((l: any) => l.line).filter((l: any) =>
        kind === "time" ? l.sourceTimeEntryId === source.id :
        kind === "expense" ? l.sourceExpenseId === source.id : l.projectMilestoneId === source.id);
      const nativeBatch = batches.find((b: any) =>
        nativeLines.some((l: any) => l.batchId === b.batchId) ||
        (kind === "milestone" && b.projectMilestoneId === source.id) ||
        (kind === "time" && b.batchId === source.invoiceBatchId));
      const invoice = batchMap.get(audit?.event.invoiceId) || nativeBatch;
      const approval = kind === "time" ? source.submissionStatus : kind === "expense" ? source.approvalStatus : source.status;
      const billable = kind === "milestone" || source.billable;
      const ready = kind === "milestone" ? source.status !== "cancelled" && Number(source.amount) > 0 : kind === "time" ?
        approval === "approved" : ["approved", "reimbursed"].includes(approval);
      const legacy = kind === "milestone" ? ["invoiced", "paid"].includes(source.invoiceStatus) : source.billedFlag || source.locked || source.invoiceBatchId;
      const state = audit ? "reconciled" : nativeLines.length || nativeBatch ? "invoice_linked" :
        source.coveredByMilestoneId ? "covered" : legacy ? "legacy" : !ready || !billable ? "not_ready" : "open";
      const recoverable = kind === "time" && source.billable && !source.coveredByMilestoneId && !["fixed_fee", "retainer"].includes(basis) &&
        isCommercialTimeRecoverable({ ...source, commercialBucketBasis: bucket?.basis, commercialBucketsRequired: project.commercialBucketsRequired });
      const amount = kind === "time" ? (recoverable ? money(Number(source.hours) * Number(source.billingRate || 0)) : 0) : money(source.amount);
      const row: ReconciliationRow = {
        key, id: source.id, kind, projectId: project.id,
        label: source.name || source.description || `${kind} ${source.date || ""}`,
        date: kind === "milestone" ? source.targetDate || source.endDate || source.startDate : source.date,
        basis, currency: kind === "expense" ? source.currency : project.quoteCurrency || "USD",
        hours: kind === "time" ? Number(source.hours) : 0, amount,
        serviceAmount: kind === "time" ? amount : 0, expenseAmount: kind === "expense" ? amount : 0,
        state, approval, billable, eligible: ["open", "legacy"].includes(state) && ready && billable &&
          Number.isFinite(amount) && amount >= 0 && (kind !== "time" || Number(source.hours) > 0) &&
          (kind !== "time" || !recoverable || (source.billingRate != null && Number(source.billingRate) > 0)),
        source: audit ? audit.event.reference || audit.event.invoiceId || audit.event.milestoneId || audit.event.action :
          invoice?.glInvoiceNumber || invoice?.batchId || source.coveredByMilestoneId || (legacy ? "Unresolved manual billed flag" : null),
        invoiceId: invoice?.batchId || null, paymentStatus: invoice?.paymentStatus || null,
        paymentDate: invoice?.paymentDate || null,
        billingStatus: kind === "milestone" ? milestoneBillingStatus(source, invoice) : null,
        reimbursementStatus: kind === "expense" ? source.reimbursementStatus || (source.reimbursedAt ? "reimbursed" : "not recorded") : null,
        clientPaid: kind === "expense" ? !!source.clientPaidAt : undefined,
        vendorInvoiceLinked: !!source.vendorInvoiceLineId,
        fingerprint: digest({ source, project, bucket, nativeLines, nativeBatch, audit }),
      };
      raw.set(key, source);
      rows.push(row);
    }
  }
  return { rows, projectRows, raw, batches, lines: lines.map((l: any) => l.line), active };
}

export function filterRows(rows: ReconciliationRow[], projectRows: any[], filters: any) {
  const clientProjects = new Set(projectRows.filter((p: any) => !filters.clientId || p.project.clientId === filters.clientId).map((p: any) => p.project.id));
  return rows.filter(r => clientProjects.has(r.projectId) && (!filters.projectId || filters.projectId === r.projectId) &&
    (!filters.kind || r.kind === filters.kind) &&
    (!filters.startDate || (r.date != null && r.date >= filters.startDate)) &&
    (!filters.endDate || (r.date != null && r.date <= filters.endDate)) &&
    (!filters.basis || r.basis === filters.basis) && (!filters.state || r.state === filters.state));
}

export function chooseRows(data: Awaited<ReturnType<typeof loadInventory>>, input: ReconciliationRequest) {
  if (input.filters.projectId && input.filters.projectId !== input.projectId) fail("Project filter conflicts with the action project.");
  const matching = filterRows(data.rows, data.projectRows, { ...input.filters, projectId: input.projectId });
  let chosen: ReconciliationRow[];
  if ("keys" in input.selection) {
    const keys = new Set(input.selection.keys);
    if (keys.size !== input.selection.keys.length) fail("Remove duplicate selections.");
    chosen = matching.filter(r => keys.has(r.key));
    if (chosen.length !== keys.size) fail("Some selected rows no longer match your filters. Refresh and select again.");
  } else {
    // All matching always means eligible rows, not hidden draft or linked items.
    chosen = matching.filter(r => selectableForAction(r, input.action, input.includeExpenses));
  }
  if (!chosen.length) fail("No eligible rows match this selection.");
  if (chosen.length > 1000) fail("Select no more than 1,000 items at once; narrow your business-date filters.");
  if (chosen.some(r => !r.eligible)) fail("Selection includes linked, covered, nonbillable or unapproved work. Refresh and select eligible rows.");
  if (chosen.some(r => r.kind === "expense") && !input.includeExpenses) fail("Explicitly confirm expense inclusion. Service milestones never implicitly cover expenses.");
  return chosen.sort((a, b) => a.key.localeCompare(b.key));
}

/** Invoice capacity is net, pre-tax and split by service/expense.
 * Native source-linked lines and previous explicit allocations reserve capacity.
 * Negative/unclassified lines reduce capacity conservatively, never increase it.
 */
export function invoiceCapacity(data: Awaited<ReturnType<typeof loadInventory>>, batch: any, projectId: string) {
  const allLines = data.lines.filter((l: any) => l.batchId === batch.batchId);
  const subtotal = allLines.reduce((s: number, l: any) => s + cents(l.billedAmount ?? l.amount), 0);
  const discount = Math.max(0, cents(batch.discountAmount), Math.round(subtotal * Number(batch.discountPercent || 0) / 100));
  const ratio = subtotal > 0 ? Math.max(0, 1 - discount / subtotal) : 0;
  let services = 0, costs = 0, nativeServices = 0, nativeExpenses = 0;
  for (const line of allLines.filter((l: any) => l.projectId === projectId)) {
    const value = Math.floor(cents(line.billedAmount ?? line.amount) * ratio);
    if (line.type === "expense") {
      costs += value;
      if (line.sourceExpenseId) nativeExpenses += Math.max(0, value);
    } else if (["time", "milestone", "service"].includes(line.type)) {
      services += value;
      if (line.sourceTimeEntryId || line.projectMilestoneId || batch.projectMilestoneId) nativeServices += Math.max(0, value);
    } else if (value < 0) { services += value; costs += value; }
  }
  for (const a of data.active) {
    if (a.event.invoiceId === batch.batchId && a.allocation.projectId === projectId) {
      if (a.allocation.kind === "expense") nativeExpenses += cents(a.allocation.amount);
      else nativeServices += cents(a.allocation.amount);
    }
  }
  // A historical batch-only link is authoritative but does not identify which
  // generic service line/value it consumes. Reserve the entire service pool,
  // rather than infer an allocation from hours/rates or make it reusable.
  const legacyBatchTime = [...data.raw.entries()].some(([key, source]) =>
    key.startsWith("time:") && source.projectId === projectId && source.invoiceBatchId === batch.batchId &&
    !allLines.some((line: any) => line.projectId === projectId && line.type !== "expense" && line.sourceTimeEntryId === source.id));
  return { services: legacyBatchTime ? 0 : Math.max(0, services - nativeServices), expenses: Math.max(0, costs - nativeExpenses) };
}

export async function prepareReconciliation(tenantId: string, actorId: string, request: unknown, executor: any = db) {
  const input = reconciliationRequest.parse(request);
  const data = await loadInventory(tenantId, executor);
  const project = data.projectRows.find((p: any) => p.project.id === input.projectId)?.project;
  if (!project) throw new ReconciliationError("Project not found in your active tenant.", 404);
  const chosen = chooseRows(data, input);
  let invoice: any = null, milestone: any = null;
  if (input.action === "external") {
    if (!input.reference?.trim() || !input.billedDate) fail("External reconciliation requires an invoice reference, billed business date and explanation.");
  } else if (input.action === "milestone") {
    milestone = data.raw.get(`milestone:${input.milestoneId}`);
    if (!milestone || milestone.projectId !== input.projectId || milestone.status === "cancelled" ||
      !["fixed_fee", "retainer"].includes(effectiveBasis(project)) || !(Number(milestone.amount) > 0)) {
      fail("Choose an eligible fixed-fee payment milestone from this project.");
    }
    if (chosen.some(r => r.kind === "milestone" || (r.kind === "time" && !["fixed_fee", "retainer"].includes(r.basis)))) {
      fail("Milestone coverage accepts fixed-fee effort and explicitly included expenses only, not payment milestones or recoverable T&M.");
    }
    if (chosen.some(r => r.currency !== (project.quoteCurrency || "USD"))) fail("Milestone coverage currency must match every selected item.");
  } else {
    invoice = data.batches.find((b: any) => b.batchId === input.invoiceId);
    if (!invoice || invoice.status !== "finalized" || !data.lines.some((l: any) => l.batchId === invoice.batchId && l.projectId === input.projectId)) {
      fail("Choose a finalized existing invoice with lines for this project.");
    }
    if (chosen.some(r => r.currency !== invoice.quoteCurrency)) fail("Invoice and selected items must use the same currency. No implicit currency conversion is allowed.");
    const capacity = invoiceCapacity(data, invoice, input.projectId);
    const serviceNeeded = chosen.reduce((s, r) => s + (r.kind === "expense" ? 0 : cents(r.amount)), 0);
    const expenseNeeded = chosen.reduce((s, r) => s + cents(r.expenseAmount), 0);
    if (serviceNeeded > capacity.services || expenseNeeded > capacity.expenses) {
      fail(`Invoice allocation exceeds available capacity: ${(capacity.services / 100).toFixed(2)} ${invoice.quoteCurrency} services and ${(capacity.expenses / 100).toFixed(2)} expenses remain. Existing links are already reserved; legacy batch-only time links reserve the full service pool until native attribution is resolved.`);
    }
  }
  const token = digest({ tenantId, actorId, input, chosen, invoice, milestone,
    capacity: invoice ? invoiceCapacity(data, invoice, input.projectId) : null });
  return { input, data, chosen, project, invoice, milestone, token,
    preview: { token, items: chosen, count: chosen.length, totals: summarize(chosen),
      invoice: invoice ? { id: invoice.batchId, reference: invoice.glInvoiceNumber || invoice.batchId, paymentStatus: invoice.paymentStatus, paymentDate: invoice.paymentDate } : null } };
}

function patchFor(row: ReconciliationRow, prepared: Awaited<ReturnType<typeof prepareReconciliation>>): Record<string, any> {
  if (row.kind === "milestone") return { invoiceStatus: prepared.invoice?.paymentStatus === "paid" ? "paid" : "invoiced" };
  if (prepared.input.action === "milestone" && row.kind === "time") return { coveredByMilestoneId: prepared.milestone.id };
  // Do not attach to invoiceBatchId: native regeneration/unfinalize owns that field.
  return { billedFlag: true };
}
function changedFields(source: any, patch: Record<string, any>) {
  return Object.fromEntries(Object.keys(patch).map(k => [k, source[k] ?? null]));
}
const sourceTable = (kind: string) => kind === "time" ? timeEntries : kind === "expense" ? expenses : projectMilestones;

export async function commitReconciliation(tenantId: string, actorId: string, request: unknown, token: string, database: any = db) {
  return database.transaction(async (tx: any) => {
    // API mutation guard holds the tenant advisory lock; these row locks also
    // serialize native invoice and source writers which use PostgreSQL row locks.
    const parsed = reconciliationRequest.parse(request);
    const [lockedProject] = await tx.select({ id: projects.id }).from(projects).where(and(eq(projects.id, parsed.projectId), eq(projects.tenantId, tenantId))).for("update");
    if (!lockedProject) throw new ReconciliationError("Project not found in your active tenant.", 404);
    if (parsed.invoiceId) await tx.select().from(invoiceBatches).where(and(eq(invoiceBatches.batchId, parsed.invoiceId), eq(invoiceBatches.tenantId, tenantId))).for("update");
    // Lock the complete project inventory before loading the preview again.
    for (const table of [timeEntries, expenses, projectMilestones]) {
      await tx.select({ id: table.id }).from(table).where(eq(table.projectId, parsed.projectId)).orderBy(table.id).for("update");
    }
    const prepared = await prepareReconciliation(tenantId, actorId, parsed, tx);
    if (!token || token !== prepared.token) fail("This preview is stale. Refresh and preview again; no items were changed.");
    const [event] = await tx.insert(events).values({
      tenantId, projectId: parsed.projectId, action: parsed.action, reason: parsed.reason,
      reference: parsed.action === "external" ? parsed.reference : prepared.invoice?.glInvoiceNumber || null,
      billedDate: parsed.action === "external" ? parsed.billedDate : null,
      invoiceId: prepared.invoice?.batchId || null, milestoneId: prepared.milestone?.id || null,
      actorId, request: parsed,
    }).returning();
    for (const row of prepared.chosen) {
      const original = prepared.data.raw.get(row.key);
      const patch = patchFor(row, prepared);
      const table = sourceTable(row.kind);
      await tx.update(table).set(patch).where(and(eq(table.id, row.id), eq(table.projectId, parsed.projectId)));
      await tx.insert(allocations).values({
        reconciliationId: event.id, tenantId, projectId: parsed.projectId, kind: row.kind, sourceId: row.id,
        timeEntryId: row.kind === "time" ? row.id : null, expenseId: row.kind === "expense" ? row.id : null,
        paymentMilestoneId: row.kind === "milestone" ? row.id : null,
        amount: row.amount.toFixed(2), currency: row.currency, label: row.label,
        before: changedFields(original, patch), after: {
          ...patch,
          ...(row.kind === "expense" ? { clientPaidAt: original.clientPaidAt ? new Date(original.clientPaidAt).toISOString() : null } : {}),
        },
      });
    }
    return { id: event.id, reconciled: prepared.chosen.length };
  });
}

export async function reverseReconciliation(tenantId: string, actorId: string, id: string, reason: string, database: any = db) {
  if (reason.trim().length < 5 || reason.length > 2000) fail("Enter a reversal explanation of 5–2,000 characters.");
  return database.transaction(async (tx: any) => {
    const [event] = await tx.select().from(events).where(and(eq(events.id, id), eq(events.tenantId, tenantId))).for("update");
    if (!event) throw new ReconciliationError("Reconciliation not found.", 404);
    if (event.reversedAt) fail("This reconciliation has already been reversed.");
    const rows = await tx.select().from(allocations).where(and(eq(allocations.reconciliationId, id), eq(allocations.tenantId, tenantId))).orderBy(allocations.id).for("update");
    // Reversal never rewinds invoice receipts, invoice dates, or revenue.
    for (const allocation of rows) {
      const table = sourceTable(allocation.kind);
      const [source] = await tx.select().from(table).where(and(eq(table.id, allocation.sourceId), eq(table.projectId, event.projectId))).for("update");
      if (!source) fail("A source record is missing; no rows were reversed.");
      const after = allocation.after as Record<string, any>;
      for (const key of Object.keys(after)) {
        // Invoice payment updates can legitimately change linked milestone status.
        if (allocation.kind === "milestone" && event.invoiceId && key === "invoiceStatus") continue;
        if (allocation.kind === "expense" && key === "clientPaidAt") {
          const currentPayment = (source as any).clientPaidAt ? new Date((source as any).clientPaidAt).toISOString() : null;
          if (currentPayment !== after[key]) fail("Later expense payment activity exists. Reversal is blocked to preserve it; resolve that payment attribution before undoing billing coverage.");
          continue;
        }
        if ((source as any)[key] !== after[key]) fail("A source's billing state changed after reconciliation. Resolve the later activity before reversing.");
      }
      const nativeLinks = await tx.select({ id: invoiceLines.id }).from(invoiceLines)
        .innerJoin(projects, and(eq(projects.id, invoiceLines.projectId), eq(projects.tenantId, tenantId)))
        .where(allocation.kind === "time" ? eq(invoiceLines.sourceTimeEntryId, source.id) :
          allocation.kind === "expense" ? eq(invoiceLines.sourceExpenseId, source.id) : eq(invoiceLines.projectMilestoneId, source.id));
      if (nativeLinks.length || (allocation.kind === "time" && (source as any).invoiceBatchId)) fail("Later native invoice activity exists. Reversal was blocked to preserve it.");
      await tx.update(table).set(allocation.before as any).where(and(eq(table.id, source.id), eq(table.projectId, event.projectId)));
    }
    await tx.update(allocations).set({ active: false }).where(and(eq(allocations.reconciliationId, id), eq(allocations.tenantId, tenantId)));
    await tx.update(events).set({ reversedAt: new Date(), reversedBy: actorId, reversalReason: reason.trim() }).where(and(eq(events.id, id), eq(events.tenantId, tenantId)));
    return { reversed: rows.length };
  });
}

/** Native storage paths must not erase attribution, even outside HTTP routes. */
export async function assertNoInvoiceReconciliation(batchId: string, executor: any = db) {
  const result = await executor.execute(sql`
    SELECT r.id FROM billing_reconciliations r
      JOIN projects p ON p.id = r.project_id AND p.tenant_id = r.tenant_id
      JOIN invoice_batches b ON b.tenant_id = r.tenant_id
     WHERE b.batch_id = ${batchId} AND r.reversed_at IS NULL
       AND (r.invoice_id = b.batch_id OR r.milestone_id = b.project_milestone_id
         OR EXISTS (SELECT 1 FROM invoice_lines l
                     WHERE l.batch_id = b.batch_id AND l.project_id = p.id
                       AND l.project_milestone_id = r.milestone_id))
     LIMIT 1`);
  if (result.rows.length) fail("Reverse this invoice's active billing reconciliations before editing, regenerating, voiding or unfinalizing it.");
}

export async function reconciliationHistory(tenantId: string, projectId?: string) {
  const history = await db.select({ event: events, actorName: users.name }).from(events)
    .innerJoin(projects, and(eq(projects.id, events.projectId), eq(projects.tenantId, tenantId)))
    .leftJoin(users, eq(users.id, events.actorId))
    .where(and(eq(events.tenantId, tenantId), projectId ? eq(events.projectId, projectId) : undefined))
    .orderBy(sql`${events.createdAt} desc`).limit(200);
  if (!history.length) return [];
  const details = await db.select().from(allocations).where(and(eq(allocations.tenantId, tenantId), inArray(allocations.reconciliationId, history.map(h => h.event.id))));
  return history.map(h => ({ ...h.event, actorName: h.actorName, allocations: details.filter(d => d.reconciliationId === h.event.id) }));
}
