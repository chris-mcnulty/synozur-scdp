/**
 * Explicit, development-only integration run. All fixtures use an isolated
 * synthetic tenant and are removed in finally. No production or external writes.
 * RECONCILIATION_APPLY_SCHEMA=1 applies ONLY the additive migration in dev.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { and, eq, sql } from "drizzle-orm";
import { db, pool } from "../server/db";
import * as s from "../shared/schema";
import {
  commitReconciliation, prepareReconciliation, loadInventory, reverseReconciliation,
  assertNoInvoiceReconciliation,
} from "../server/lib/billing-reconciliation";
import type { ReconciliationRequest } from "../shared/billing-reconciliation";

if (process.env.NODE_ENV === "production" || process.env.RECONCILIATION_DB_TESTS !== "1") {
  throw new Error("Run only in development with RECONCILIATION_DB_TESTS=1.");
}
const id = randomUUID(), tenantId = `reconciliation-test-${id}`, otherTenantId = `reconciliation-other-${id}`;
const actorId = `reconciliation-actor-${id}`, projectId = `reconciliation-project-${id}`, clientId = `reconciliation-client-${id}`;
const invoiceId = `RECON-TEST-${id}`;
const otherInvoiceId = `${invoiceId}-OTHER`;
let checks = 0;
const expectReject = async (fn: () => Promise<unknown>, pattern: RegExp) => { await assert.rejects(fn, pattern); checks++; };
const request = (keys: string[], patch: Partial<ReconciliationRequest> = {}): ReconciliationRequest => ({
  projectId, filters: {}, selection: { keys }, action: "external", reference: "EXT-synthetic",
  billedDate: "2026-11-02", reason: "Synthetic integration verification", includeExpenses: false, ...patch,
});
const apply = async (input: ReconciliationRequest) => {
  const p = await prepareReconciliation(tenantId, actorId, input);
  return commitReconciliation(tenantId, actorId, input, p.token);
};
try {
  if (process.env.RECONCILIATION_APPLY_SCHEMA === "1") {
    await db.execute(sql.raw(await readFile("migrations/0050_billing_reconciliation.sql", "utf8")));
  }
  await db.insert(s.tenants).values([{ id: tenantId, name: tenantId, slug: tenantId }, { id: otherTenantId, name: otherTenantId, slug: otherTenantId }]);
  await db.insert(s.users).values({ id: actorId, name: "Synthetic billing actor", primaryTenantId: tenantId });
  await db.insert(s.tenantUsers).values({ userId: actorId, tenantId, role: "billing-admin", status: "active" });
  await db.insert(s.tenantUsers).values({ userId: actorId, tenantId: otherTenantId, role: "employee", status: "active" });
  await db.insert(s.clients).values({ id: clientId, tenantId, name: "Synthetic reconciliation client" });
  await db.insert(s.projects).values({ id: projectId, tenantId, clientId, name: "Synthetic reconciliation project", code: projectId, commercialScheme: "milestone", quoteCurrency: "USD" });
  const [m1, m2, m3] = await db.insert(s.projectMilestones).values([400, 600, 50].map((amount, i) => ({
    projectId, name: `Synthetic milestone ${i + 1}`, isPaymentMilestone: true, amount: String(amount), targetDate: "2026-11-01",
  }))).returning();
  const [time, draft, legacy, nonbillable, tm] = await db.insert(s.timeEntries).values([
    { hours: "8", submissionStatus: "approved" }, { hours: "2", submissionStatus: "draft" },
    { hours: "3", submissionStatus: "approved", billedFlag: true },
    { hours: "1", submissionStatus: "approved", billable: false }, { hours: "5", submissionStatus: "approved" },
  ].map((v, i) => ({ tenantId, projectId, personId: actorId, date: "2026-11-01", billingRate: "200", costRate: "50", description: `Synthetic effort ${i + 1}`, ...v }))).returning();
  const [expense, euro] = await db.insert(s.expenses).values(["USD", "EUR"].map(currency => ({
    tenantId, projectId, personId: actorId, date: "2026-11-01", category: "travel", amount: "75", currency, approvalStatus: "approved",
  }))).returning();
  await db.insert(s.invoiceBatches).values({ tenantId, batchId: invoiceId, startDate: "2026-11-01", endDate: "2026-11-30", pricingSnapshotDate: "2026-11-01", status: "finalized", paymentStatus: "paid", paymentDate: "2026-11-03", paymentAmount: "1150", quoteCurrency: "USD" });
  await db.insert(s.invoiceLines).values([
    { batchId: invoiceId, projectId, clientId, type: "service", amount: "1000" },
    { batchId: invoiceId, projectId, clientId, type: "expense", amount: "75" },
  ]);
  if (process.env.RECONCILIATION_BROWSER === "1") {
    const { verifyReconciliationBrowser } = await import("./billing-reconciliation.browser");
    await verifyReconciliationBrowser({ tenantId, otherTenantId, actorId, projectId, invoiceId, milestoneName: m1.name, timeLabel: time.description!, timeId: time.id });
  }
  const initial = await loadInventory(tenantId);
  assert.equal(initial.rows.find(r => r.id === time.id)?.amount, 0);
  assert.equal(initial.rows.find(r => r.id === draft.id)?.eligible, false);
  assert.equal(initial.rows.find(r => r.id === nonbillable.id)?.eligible, false);
  assert.equal(initial.rows.find(r => r.id === legacy.id)?.state, "legacy"); checks += 4;
  await expectReject(() => prepareReconciliation(otherTenantId, actorId, request([`time:${time.id}`])), /not found/);
  await expectReject(() => commitReconciliation(otherTenantId, actorId, request([`time:${time.id}`]), "forged"), /not found/);
  await expectReject(() => prepareReconciliation(tenantId, actorId, request([`time:${draft.id}`])), /unapproved/);
  await expectReject(() => prepareReconciliation(tenantId, actorId, request([`expense:${expense.id}`])), /expense inclusion/);
  await expectReject(() => prepareReconciliation(tenantId, actorId, request([`milestone:${m3.id}`], { action: "milestone", milestoneId: m1.id })), /accepts/);
  const coverageInput = request([`time:${time.id}`], { action: "milestone", milestoneId: m1.id });
  const coverage = await apply(coverageInput);
  let [savedTime] = await db.select().from(s.timeEntries).where(eq(s.timeEntries.id, time.id));
  assert.equal(savedTime.coveredByMilestoneId, m1.id);
  assert.equal(savedTime.hours, "8.00"); assert.equal(savedTime.costRate, "50.00"); assert.equal(savedTime.billedFlag, false); checks += 4;
  await expectReject(() => prepareReconciliation(tenantId, actorId, coverageInput), /covered/);
  await reverseReconciliation(tenantId, actorId, coverage.id, "Synthetic coverage reversal");
  [savedTime] = await db.select().from(s.timeEntries).where(eq(s.timeEntries.id, time.id));
  assert.equal(savedTime.coveredByMilestoneId, null); checks++;
  const expenseCoverage = await apply(request([`expense:${expense.id}`], { action: "milestone", milestoneId: m1.id, includeExpenses: true }));
  assert.equal((await db.select().from(s.expenses).where(eq(s.expenses.id, expense.id)))[0].billedFlag, true); checks++;
  await reverseReconciliation(tenantId, actorId, expenseCoverage.id, "Synthetic explicit expense coverage reversal");
  const allMatchingInput = request([], { action: "milestone", milestoneId: m1.id, selection: { allMatching: true }, filters: { basis: "fixed_fee", startDate: "2026-11-01", endDate: "2026-11-01" } });
  const allMatchingPreview = await prepareReconciliation(tenantId, actorId, allMatchingInput);
  assert.equal(allMatchingPreview.chosen.length, 3);
  assert.ok(allMatchingPreview.chosen.every(r => r.kind === "time"));
  const allMatchingEvent = await commitReconciliation(tenantId, actorId, allMatchingInput, allMatchingPreview.token);
  assert.equal((await db.select().from(s.expenses).where(eq(s.expenses.id, expense.id)))[0].billedFlag, false); checks += 3;
  await reverseReconciliation(tenantId, actorId, allMatchingEvent.id, "Synthetic filtered all-matching reversal");
  // Generic historical lines cannot make authoritative batch-only time free
  // for reuse. New legacy links also invalidate an already issued preview.
  const legacyInvoiceInput = request([`milestone:${m1.id}`, `milestone:${m2.id}`], { action: "invoice", invoiceId });
  const beforeLegacyLink = await prepareReconciliation(tenantId, actorId, legacyInvoiceInput);
  await db.update(s.timeEntries).set({ invoiceBatchId: invoiceId }).where(eq(s.timeEntries.id, time.id));
  assert.equal((await loadInventory(tenantId)).rows.find(r => r.key === `time:${time.id}`)?.state, "invoice_linked"); checks++;
  await expectReject(() => prepareReconciliation(tenantId, actorId, legacyInvoiceInput), /legacy batch-only/);
  await expectReject(() => commitReconciliation(tenantId, actorId, legacyInvoiceInput, beforeLegacyLink.token), /legacy batch-only/);
  const stillAvailableExpense = await apply(request([`expense:${expense.id}`], { action: "invoice", invoiceId, includeExpenses: true }));
  await reverseReconciliation(tenantId, actorId, stillAvailableExpense.id, "Synthetic legacy-capacity expense reversal");
  await db.update(s.timeEntries).set({ invoiceBatchId: null }).where(eq(s.timeEntries.id, time.id));
  const milestoneInput = request([`milestone:${m1.id}`, `milestone:${m2.id}`], { action: "invoice", invoiceId });
  const linked = await apply(milestoneInput);
  const invoiceStorage = (await import("../server/storage/invoicing")).invoicingMethods as any;
  const savedMilestones = await db.select().from(s.projectMilestones).where(eq(s.projectMilestones.projectId, projectId));
  assert.equal(savedMilestones.find(m => m.id === m1.id)?.invoiceStatus, "paid");
  assert.equal(savedMilestones.find(m => m.id === m2.id)?.invoiceStatus, "paid"); checks += 2;
  await expectReject(() => assertNoInvoiceReconciliation(invoiceId), /Reverse/);
  await expectReject(() => invoiceStorage.unfinalizeBatch(invoiceId), /Reverse/);
  await expectReject(() => invoiceStorage.generateInvoicesForBatch(invoiceId, { projectIds: [projectId], invoicingMode: "project" }), /Reverse/);
  await expectReject(() => invoiceStorage.resyncBilledFlags(tenantId), /resync is blocked/);
  await expectReject(() => invoiceStorage.resyncBilledFlags(tenantId), /resync is blocked/);
  for (const paymentStatus of ["partial", "unpaid", "paid"]) {
    await invoiceStorage.updateInvoicePaymentStatus(invoiceId, {
      paymentStatus, ...(paymentStatus === "paid" ? { paymentDate: "2026-11-03" } : {}), updatedBy: actorId,
    });
    const current = await db.select().from(s.projectMilestones).where(eq(s.projectMilestones.projectId, projectId));
    assert.equal(current.find(m => m.id === m1.id)?.invoiceStatus, paymentStatus === "paid" ? "paid" : "invoiced");
    assert.equal(current.find(m => m.id === m2.id)?.invoiceStatus, paymentStatus === "paid" ? "paid" : "invoiced");
    checks += 2;
  }
  await expectReject(() => prepareReconciliation(tenantId, actorId, request([`milestone:${m3.id}`], { action: "invoice", invoiceId })), /exceeds/);
  await expectReject(() => prepareReconciliation(tenantId, actorId, request([`expense:${euro.id}`], { action: "invoice", invoiceId, includeExpenses: true })), /same currency/);
  const expenseEvent = await apply(request([`expense:${expense.id}`], { action: "invoice", invoiceId, includeExpenses: true }));
  const [savedExpense] = await db.select().from(s.expenses).where(eq(s.expenses.id, expense.id));
  assert.equal(savedExpense.billedFlag, true); assert.equal(savedExpense.approvalStatus, "approved"); assert.equal(savedExpense.amount, "75.00"); checks += 3;
  await reverseReconciliation(tenantId, actorId, expenseEvent.id, "Synthetic expense reversal");
  await reverseReconciliation(tenantId, actorId, linked.id, "Synthetic milestone reversal");
  // Real native reopen/edit workflow becomes available once provenance is undone.
  const reopened = await invoiceStorage.unfinalizeBatch(invoiceId);
  assert.equal(reopened.status, "draft");
  await invoiceStorage.updateInvoiceBatch(invoiceId, { notes: "Synthetic edit after safe reversal" });
  const refinalized = await invoiceStorage.finalizeBatch(invoiceId, actorId);
  assert.equal(refinalized.status, "finalized"); checks += 2;
  const [invoice] = await db.select().from(s.invoiceBatches).where(eq(s.invoiceBatches.batchId, invoiceId));
  assert.equal(invoice.paymentDate, "2026-11-03"); assert.equal(invoice.paymentAmount, "1150.00"); checks += 2;
  // Exercise the actual payment HTTP handler, including its mutation guard and
  // real database storage. These invoices have no CRM connection/other recipients.
  const [externalExpense, coveredExpense, allocatedExpense, nativeExpense, otherInvoiceExpense, legacyExpense] =
    await db.insert(s.expenses).values(["external", "covered", "allocated", "native", "other", "legacy"].map(kind => ({
      tenantId, projectId, personId: actorId, date: "2026-11-01", category: "travel", amount: "75",
      currency: "USD", approvalStatus: "approved", description: `Synthetic ${kind} expense`,
      billedFlag: ["native", "legacy"].includes(kind),
    }))).returning();
  await db.insert(s.invoiceBatches).values({ tenantId, batchId: otherInvoiceId, startDate: "2026-11-01", endDate: "2026-11-30", pricingSnapshotDate: "2026-11-01", status: "finalized", quoteCurrency: "USD" });
  await db.insert(s.invoiceLines).values([
    { batchId: otherInvoiceId, projectId, clientId, type: "expense", amount: "75" },
    { batchId: invoiceId, projectId, clientId, type: "expense", amount: "75", sourceExpenseId: nativeExpense.id },
  ]);
  const externalExpenseEvent = await apply(request([`expense:${externalExpense.id}`], { includeExpenses: true }));
  const coveredExpenseEvent = await apply(request([`expense:${coveredExpense.id}`], { action: "milestone", milestoneId: m1.id, includeExpenses: true }));
  const allocatedExpenseEvent = await apply(request([`expense:${allocatedExpense.id}`], { action: "invoice", invoiceId, includeExpenses: true }));
  const otherExpenseEvent = await apply(request([`expense:${otherInvoiceExpense.id}`], { action: "invoice", invoiceId: otherInvoiceId, includeExpenses: true }));
  const { withReconciliationPaymentHttp } = await import("./billing-reconciliation-payment-http");
  await withReconciliationPaymentHttp({ tenantId, actorId }, async pay => {
    await pay(invoiceId);
    for (const source of [externalExpense, coveredExpense, otherInvoiceExpense, legacyExpense]) {
      const [saved] = await db.select().from(s.expenses).where(eq(s.expenses.id, source.id));
      assert.equal(saved.clientPaidAt, null); assert.equal(saved.amount, source.amount); checks += 2;
    }
    for (const source of [allocatedExpense, nativeExpense]) {
      assert.ok((await db.select().from(s.expenses).where(eq(s.expenses.id, source.id)))[0].clientPaidAt); checks++;
    }
    await reverseReconciliation(tenantId, actorId, externalExpenseEvent.id, "Unrelated invoice payment did not affect external evidence");
    await reverseReconciliation(tenantId, actorId, coveredExpenseEvent.id, "Unrelated invoice payment did not affect milestone coverage");
    await reverseReconciliation(tenantId, actorId, otherExpenseEvent.id, "Other invoice remained unpaid with no payment marker");
    await expectReject(() => reverseReconciliation(tenantId, actorId, allocatedExpenseEvent.id, "Must not erase later real payment"), /Later expense payment activity/);
    // Repeated paid updates remain idempotent, and reversing unrelated evidence
    // does not make its expenses discoverable by the old date-range heuristic.
    const firstPayment = (await db.select().from(s.expenses).where(eq(s.expenses.id, allocatedExpense.id)))[0].clientPaidAt;
    await pay(invoiceId);
    assert.deepEqual((await db.select().from(s.expenses).where(eq(s.expenses.id, allocatedExpense.id)))[0].clientPaidAt, firstPayment); checks++;
    assert.equal((await db.select().from(s.expenses).where(eq(s.expenses.id, externalExpense.id)))[0].clientPaidAt, null); checks++;
  });
  const paymentRace = await apply(request([`milestone:${m3.id}`], { action: "invoice", invoiceId }));
  await Promise.all([
    invoiceStorage.updateInvoicePaymentStatus(invoiceId, { paymentStatus: "paid", paymentDate: "2026-11-03", updatedBy: actorId }),
    reverseReconciliation(tenantId, actorId, paymentRace.id, "Synthetic concurrent background payment and reversal"),
  ]);
  assert.equal((await db.select().from(s.projectMilestones).where(eq(s.projectMilestones.id, m3.id)))[0].invoiceStatus, m3.invoiceStatus); checks++;
  const external = await apply(request([`milestone:${m3.id}`, `time:${legacy.id}`]));
  assert.equal((await db.select().from(s.projectMilestones).where(eq(s.projectMilestones.id, m3.id)))[0].invoiceStatus, "invoiced"); checks++;
  await reverseReconciliation(tenantId, actorId, external.id, "Synthetic external reversal");
  assert.equal((await db.select().from(s.timeEntries).where(eq(s.timeEntries.id, legacy.id)))[0].billedFlag, true); checks++;
  const staleInput = request([`time:${tm.id}`]);
  const stale = await prepareReconciliation(tenantId, actorId, staleInput);
  await db.update(s.timeEntries).set({ description: "Changed since preview" }).where(eq(s.timeEntries.id, tm.id));
  await expectReject(() => commitReconciliation(tenantId, actorId, staleInput, stale.token), /stale/);
  const concurrent = await prepareReconciliation(tenantId, actorId, staleInput);
  const attempts = await Promise.allSettled([
    commitReconciliation(tenantId, actorId, staleInput, concurrent.token),
    commitReconciliation(tenantId, actorId, staleInput, concurrent.token),
  ]);
  assert.equal(attempts.filter(a => a.status === "fulfilled").length, 1); checks++;
  const success = attempts.find(a => a.status === "fulfilled") as PromiseFulfilledResult<{ id: string }>;
  await db.insert(s.invoiceLines).values({ batchId: invoiceId, projectId, clientId, type: "time", amount: "0", sourceTimeEntryId: tm.id });
  await expectReject(() => reverseReconciliation(tenantId, actorId, success.value.id, "Must preserve later native link"), /Later native/);
  console.log(`Billing reconciliation integration: ${checks} checks passed; synthetic tenant only, no external writes.`);
} finally {
  await db.transaction(async tx => {
    await tx.delete(s.billingReconciliationAllocations).where(eq(s.billingReconciliationAllocations.tenantId, tenantId));
    await tx.delete(s.billingReconciliations).where(eq(s.billingReconciliations.tenantId, tenantId));
    await tx.delete(s.invoiceLines).where(eq(s.invoiceLines.projectId, projectId));
    await tx.delete(s.invoiceAdjustments).where(eq(s.invoiceAdjustments.batchId, invoiceId));
    await tx.delete(s.projectBudgetHistory).where(eq(s.projectBudgetHistory.projectId, projectId));
    await tx.delete(s.invoiceBatches).where(sql`${s.invoiceBatches.batchId} IN (${invoiceId}, ${otherInvoiceId})`);
    await tx.delete(s.timeEntries).where(eq(s.timeEntries.projectId, projectId));
    await tx.delete(s.expenses).where(eq(s.expenses.projectId, projectId));
    await tx.delete(s.projectMilestones).where(eq(s.projectMilestones.projectId, projectId));
    await tx.delete(s.projects).where(eq(s.projects.id, projectId));
    await tx.delete(s.clients).where(eq(s.clients.id, clientId));
    await tx.delete(s.users).where(eq(s.users.id, actorId));
    await tx.delete(s.tenants).where(sql`${s.tenants.id} IN (${tenantId}, ${otherTenantId})`);
  });
  await pool.end();
}
