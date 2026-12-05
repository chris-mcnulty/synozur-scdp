import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Server } from "node:http";
vi.mock("../server/db", () => ({ db: {}, pool: {} }));
import { reconciliationFilters, reconciliationRequest, type ReconciliationRow } from "../shared/billing-reconciliation";
import { chooseRows, effectiveBasis, filterRows, invoiceCapacity, summarize, reconciliationInvoiceOption, milestoneBillingStatus } from "../server/lib/billing-reconciliation";
import { registerBillingReconciliationRoutes } from "../server/routes/billing-reconciliation";

const row = (patch: Partial<ReconciliationRow> = {}): ReconciliationRow => ({
  key: "time:a", id: "a", projectId: "p", kind: "time", label: "Time", date: "2026-11-01",
  basis: "fixed_fee", currency: "USD", hours: 4, amount: 0, serviceAmount: 0, expenseAmount: 0,
  state: "open", approval: "approved", billable: true, eligible: true, source: null,
  invoiceId: null, paymentStatus: null, paymentDate: null, fingerprint: "1", ...patch,
});
const request = (patch: any = {}) => reconciliationRequest.parse({
  projectId: "p", filters: {}, selection: { keys: ["time:a"] }, action: "external",
  reference: "EXT-1", billedDate: "2026-11-02", reason: "Historical invoice", ...patch,
});
const data = (rows = [row()]) => ({ rows, projectRows: [{ project: { id: "p", clientId: "c" } }], raw: new Map(), batches: [], lines: [], active: [] });
describe("Reconciliation selection and financial semantics", () => {
  it("shows billing and payment evidence independently of delivery progress", () => {
    const source = { status: "not-started", invoiceStatus: "planned" };
    expect(milestoneBillingStatus(source, { status: "finalized", paymentStatus: "paid" })).toBe("paid");
    expect(milestoneBillingStatus(source, { status: "finalized", paymentStatus: "unpaid" })).toBe("invoiced");
    expect(milestoneBillingStatus(source, { status: "draft", paymentStatus: "paid" })).toBe("planned");
    expect(source).toEqual({ status: "not-started", invoiceStatus: "planned" });
  });
  it("invoice choices include business dates and the discount/tax-inclusive invoice amount", () => {
    expect(reconciliationInvoiceOption({
      batchId: "INV", glInvoiceNumber: "10094", totalAmount: "1000", discountAmount: "100",
      taxAmount: "90", startDate: "2026-09-01", endDate: "2026-09-30", asOfDate: "2026-10-01",
      quoteCurrency: "USD", paymentStatus: "paid", paymentDate: "2026-10-29",
    }, [])).toMatchObject({
      reference: "10094", amount: 990, startDate: "2026-09-01", endDate: "2026-09-30",
      invoiceDate: "2026-10-01", paymentStatus: "paid", paymentDate: "2026-10-29",
    });
    expect(reconciliationInvoiceOption({ batchId: "INV", totalAmount: "100", taxRate: "10" },
      [{ batchId: "INV", amount: "80", taxable: true }, { batchId: "INV", amount: "20", taxable: false }]
    ).amount).toBe(108);
  });
  it("uses calendar-valid ordered business dates and rejects caller tenant IDs", () => {
    expect(reconciliationFilters.safeParse({ startDate: "2026-02-30" }).success).toBe(false);
    expect(reconciliationFilters.safeParse({ startDate: "2026-12-01", endDate: "2026-11-01" }).success).toBe(false);
    expect(reconciliationFilters.safeParse({ tenantId: "other" }).success).toBe(false);
  });
  it("keeps fixed-fee effort out of service amounts and currencies separate", () => {
    const totals = summarize([row(), row({ key: "milestone:m", kind: "milestone", hours: 0, amount: 500 }), row({ currency: "EUR", hours: 2, amount: 80, serviceAmount: 80 })]);
    expect(totals).toEqual([
      { currency: "EUR", hours: 2, milestones: 0, services: 80, expenses: 0 },
      { currency: "USD", hours: 4, milestones: 500, services: 0, expenses: 0 },
    ]);
    expect(effectiveBasis({ commercialScheme: "fixed-price" })).toBe("fixed_fee");
    expect(effectiveBasis({ commercialScheme: "milestone" }, { basis: "tm" })).toBe("tm");
  });
  it("explicit selection must still match tenant-derived client/project/date filters", () => {
    expect(() => chooseRows(data(), request({ filters: { clientId: "other" } }))).toThrow(/no longer match/);
    expect(() => chooseRows(data(), request({ filters: { startDate: "2026-11-02" } }))).toThrow(/no longer match/);
    expect(() => chooseRows(data(), request({ filters: { projectId: "other" } }))).toThrow(/conflicts/);
    expect(filterRows(data().rows, data().projectRows, { basis: "tm" })).toHaveLength(0);
    expect(filterRows(data().rows, data().projectRows, { kind: "milestone" })).toHaveLength(0);
    expect(filterRows(data().rows, data().projectRows, { kind: "time" })).toHaveLength(1);
    expect(() => chooseRows(data(), request({ filters: { kind: "expense" } }))).toThrow(/no longer match/);
    expect(reconciliationFilters.safeParse({ kind: "expense" }).success).toBe(true);
    expect(reconciliationFilters.safeParse({ kind: "other" }).success).toBe(false);
  });
  it("refuses duplicate, covered, unapproved and nonbillable explicit rows", () => {
    expect(() => chooseRows(data(), request({ selection: { keys: ["time:a", "time:a"] } }))).toThrow(/duplicate/);
    for (const state of ["covered", "invoice_linked", "not_ready"]) {
      expect(() => chooseRows(data([row({ state, eligible: false })]), request())).toThrow(/unapproved/);
    }
  });
  it("all matching means only eligible scoped rows; expenses require explicit opt-in", () => {
    const inventory = data([row(), row({ key: "expense:e", kind: "expense", hours: 0, amount: 50, expenseAmount: 50 }),
      row({ key: "time:draft", eligible: false }), row({ key: "time:other", projectId: "other" })]);
    expect(chooseRows(inventory, request({ selection: { allMatching: true } })).map(r => r.key)).toEqual(["time:a"]);
    expect(chooseRows(inventory, request({ selection: { allMatching: true }, includeExpenses: true }))).toHaveLength(2);
    expect(() => chooseRows(inventory, request({ selection: { keys: ["expense:e"] } }))).toThrow(/expense inclusion/);
  });
  it("allocates two milestones to one invoice without reusing service or expense capacity", () => {
    const inventory: any = data();
    inventory.lines = [
      { batchId: "INV", projectId: "p", type: "service", amount: 1000 },
      { batchId: "INV", projectId: "p", type: "expense", amount: 100, sourceExpenseId: "already" },
    ];
    const batch = { batchId: "INV", discountAmount: 100 };
    expect(invoiceCapacity(inventory, batch, "p")).toEqual({ services: 90909, expenses: 0 });
    inventory.active = [
      { event: { invoiceId: "INV" }, allocation: { projectId: "p", kind: "milestone", amount: 400 } },
      { event: { invoiceId: "INV" }, allocation: { projectId: "p", kind: "milestone", amount: 400 } },
    ];
    expect(invoiceCapacity(inventory, batch, "p").services).toBe(10909);
  });
  it("reserves native source links and ignores tax or cash receipts as service capacity", () => {
    const inventory: any = data();
    inventory.lines = [{ batchId: "INV", projectId: "p", type: "time", amount: 1000, sourceTimeEntryId: "native" }];
    expect(invoiceCapacity(inventory, { batchId: "INV", taxAmount: 100, paymentAmount: 1100 }, "p").services).toBe(0);
  });
  it("reserves the entire service pool for authoritative batch-only historical time", () => {
    const inventory: any = data();
    inventory.raw.set("time:legacy", { id: "legacy", projectId: "p", invoiceBatchId: "INV", hours: "1", billingRate: "10" });
    inventory.lines = [
      { batchId: "INV", projectId: "p", type: "service", amount: 1000 },
      { batchId: "INV", projectId: "p", type: "expense", amount: 75 },
    ];
    expect(invoiceCapacity(inventory, { batchId: "INV" }, "p")).toEqual({ services: 0, expenses: 7500 });
    inventory.lines.push({ batchId: "INV", projectId: "other", type: "time", amount: 1000, sourceTimeEntryId: "legacy" });
    expect(invoiceCapacity(inventory, { batchId: "INV" }, "p").services).toBe(0);
    inventory.raw.get("time:legacy").invoiceBatchId = "OTHER";
    expect(invoiceCapacity(inventory, { batchId: "INV" }, "p").services).toBe(100000);
  });
});

describe("Reconciliation HTTP denial", () => {
  let server: Server, origin: string;
  beforeAll(async () => {
    const app = express(); app.use(express.json());
    registerBillingReconciliationRoutes(app, {
      requireAuth: (req: any, res: any, next: any) => {
        if (!req.headers["x-test-role"]) return res.status(401).json({ message: "Authentication required" });
        req.user = { id: "actor", role: req.headers["x-test-role"] }; next();
      },
      requireRole: (roles: string[]) => (req: any, res: any, next: any) =>
        roles.includes(req.user.role) ? next() : res.status(403).json({ message: "Insufficient permissions" }),
    });
    server = await new Promise<Server>(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
    origin = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
  it("denies unauthenticated, PM, executive and employee access on every action", async () => {
    for (const [method, path] of [["GET", ""], ["GET", "/history"], ["GET", "/options"], ["POST", "/preview"], ["POST", "/commit"], ["POST", "/event/reverse"]]) {
      for (const role of ["", "pm", "executive", "employee"]) {
        const result = await fetch(`${origin}/api/billing/reconciliation${path}`, { method, headers: role ? { "x-test-role": role } : {} });
        expect(result.status).toBe(role ? 403 : 401);
      }
    }
  });
  it("requires a server session tenant even for billing administrators", async () => {
    const result = await fetch(`${origin}/api/billing/reconciliation?tenantId=forged`, { headers: { "x-test-role": "billing-admin" } });
    expect(result.status).toBe(403);
  });
});
