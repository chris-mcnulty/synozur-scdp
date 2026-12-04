import type { Express } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, pool } from "../db";
import { billingReconciliations, billingReconciliationAllocations, projects, invoiceLines, invoiceAdjustments, tenantUsers, invoiceBatches } from "@shared/schema";
import { reconciliationFilters, selectableForAction } from "@shared/billing-reconciliation";
import {
  commitReconciliation, filterRows, loadInventory, prepareReconciliation,
  reconciliationHistory, reverseReconciliation, summarize, effectiveBasis,
} from "../lib/billing-reconciliation";

const tenantFor = (req: any) => req.user?.activeTenantId || req.user?.primaryTenantId || req.user?.tenantId;
const PREFIX = "/api/billing/reconciliation";
const errorResponse = (res: any, error: any) => {
  if (error instanceof z.ZodError) return res.status(400).json({ message: error.issues.map(i => i.message).join("; ") });
  if (error?.code === "23505") return res.status(409).json({ message: "Another reconciliation already covers this work. Refresh and preview again." });
  console.error("[RECONCILIATION]", error.message);
  return res.status(error.status || 409).json({ message: error.message || "Reconciliation failed. No changes were saved." });
};

/**
 * Serialize API mutations that can affect billing provenance, including the old
 * bulk-edit and repair paths. A session lock covers the entire legacy handler
 * (which may use several transactions). No database or business writes here.
 */
export function registerReconciliationMutationGuard(app: Express, requireAuth: any) {
  app.use("/api", (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method) ||
      !/^\/(billing|invoice|payment-milestone|milestone|time-entr|expense|project|quickbooks)/.test(req.path)) return next();
    return requireAuth(req, res, async () => {
      const tenantId = tenantFor(req);
      if (!tenantId) return res.status(403).json({ message: "Select an active tenant." });
      let connection: any;
      let released = false;
      const release = async () => {
        if (released || !connection) return;
        released = true;
        try { await connection.query("select pg_advisory_unlock(hashtext($1))", [`billing-reconciliation:${tenantId}`]); }
        finally { connection.release(); }
      };
      try {
        connection = await pool.connect();
        const lock = await connection.query("select pg_try_advisory_lock(hashtext($1)) AS acquired", [`billing-reconciliation:${tenantId}`]);
        if (!lock.rows[0]?.acquired) {
          await release();
          return res.status(409).json({ message: "Another billing change is being saved for this tenant. Retry after it finishes, then refresh the preview." });
        }
        res.once("finish", release);
        res.once("close", release);
        if (req.path.startsWith("/billing/reconciliation")) return next();
        const active = await db.select({ allocation: billingReconciliationAllocations, event: billingReconciliations })
          .from(billingReconciliationAllocations)
          .innerJoin(billingReconciliations, and(eq(billingReconciliations.id, billingReconciliationAllocations.reconciliationId), eq(billingReconciliations.tenantId, tenantId)))
          .innerJoin(projects, and(eq(projects.id, billingReconciliationAllocations.projectId), eq(projects.tenantId, tenantId)))
          .where(and(eq(billingReconciliationAllocations.tenantId, tenantId), eq(billingReconciliationAllocations.active, true)));
        if (!active.length) return next();
        // New effort/expense entry and ordinary batch creation do not mutate
        // already-reconciled source rows. Do not stop future work on a project.
        const sourceCreate = req.method === "POST" &&
          (/^\/time-entries(?:\/(?:batch-create|batch))?$/.test(req.path) || req.path === "/expenses");
        if (sourceCreate) return next();
        // Payment updates are provenance-aware in storage. They do not edit allocations.
        if (/^\/invoice-batches\/[^/]+\/payment-status$/.test(req.path)) return next();
        const tokens = new Set<string>(decodeURIComponent(req.path).split("/"));
        function collect(value: unknown) {
          if (typeof value === "string") tokens.add(value);
          else if (Array.isArray(value)) value.forEach(collect);
          else if (value && typeof value === "object") Object.values(value).forEach(collect);
        }
        collect(req.body); collect(req.query);
        const batchId = /^\/invoice-batches\/([^/]+)/.exec(req.path)?.[1];
        if (batchId) {
          const nativeMilestones = await db.select({ milestoneId: invoiceLines.projectMilestoneId }).from(invoiceLines)
            .innerJoin(projects, and(eq(projects.id, invoiceLines.projectId), eq(projects.tenantId, tenantId)))
            .where(eq(invoiceLines.batchId, batchId));
          nativeMilestones.forEach(m => { if (m.milestoneId) tokens.add(m.milestoneId); });
          const [batch] = await db.select({ milestoneId: invoiceBatches.projectMilestoneId }).from(invoiceBatches)
            .where(and(eq(invoiceBatches.batchId, batchId), eq(invoiceBatches.tenantId, tenantId)));
          if (batch?.milestoneId) tokens.add(batch.milestoneId);
        }
        // Indirect invoice editing endpoints carry a line/adjustment ID rather
        // than the parent batch ID.
        const lineId = /^\/invoice-lines\/([^/]+)/.exec(req.path)?.[1];
        const adjustmentId = /^\/invoice-adjustments\/([^/]+)/.exec(req.path)?.[1];
        if (lineId || adjustmentId) {
          const table = lineId ? invoiceLines : invoiceAdjustments;
          const linked = await db.select({ batchId: table.batchId, projectId: table.projectId }).from(table)
            .innerJoin(projects, and(eq(projects.id, table.projectId), eq(projects.tenantId, tenantId)))
            .where(eq(table.id, lineId || adjustmentId!));
          linked.forEach(l => { tokens.add(l.batchId); if (l.projectId) tokens.add(l.projectId); });
        }
        const projectScopedWrite = /^\/(time-entr|expense)/.test(req.path) ||
          /^\/projects\/[^/]+(?:$|\/commercial)/.test(req.path);
        const directlyAffected = active.some(({ allocation: a, event: e }) =>
          [a.sourceId, ...(projectScopedWrite ? [a.projectId] : []), e.invoiceId, e.milestoneId].some(id => id && tokens.has(id)));
        // Source-ID-free billing generators/resync/repair and indirect line edits
        // cannot prove their scope; block rather than risk stripping provenance.
        const broadBilling = /^\/billing\/resync|^\/quickbooks/.test(req.path);
        const sourceWrite = /^\/(time-entr|expense)/.test(req.path);
        const hasExplicitIds = Object.keys(req.body || {}).some(k => /^(id|ids|entryIds|expenseIds|timeEntryIds|projectId)$/.test(k)) ||
          /\/[0-9a-f-]{20,}(\/|$)/i.test(req.path);
        if (directlyAffected || broadBilling || (sourceWrite && !hasExplicitIds)) {
          return res.status(409).json({ message: "Active billing reconciliation protects this work or invoice. Reverse the affected reconciliation first. Unscoped billing regeneration, repair and resync are blocked while reconciliation is active." });
        }
        next();
      } catch (error) {
        await release();
        errorResponse(res, error);
      }
    });
  });
}

export function registerBillingReconciliationRoutes(app: Express, deps: { requireAuth: any; requireRole: any }) {
  const tenantPermission = async (req: any, res: any, next: any) => {
    try {
      const tenantId = tenantFor(req);
      if (!tenantId) return res.status(403).json({ message: "Select an active tenant." });
      if (["global_admin", "constellation_admin"].includes(req.user?.platformRole)) return next();
      const [membership] = await db.select({ role: tenantUsers.role, status: tenantUsers.status }).from(tenantUsers)
        .where(and(eq(tenantUsers.userId, req.user.id), eq(tenantUsers.tenantId, tenantId)));
      if (!membership || membership.status !== "active" || !["admin", "billing-admin"].includes(membership.role)) {
        return res.status(403).json({ message: "An active admin or billing administrator membership in this tenant is required." });
      }
      next();
    } catch (error) { errorResponse(res, error); }
  };
  const permission = [deps.requireAuth, tenantPermission];
  const handle = (fn: (req: any, tenantId: string) => Promise<unknown>) => async (req: any, res: any) => {
    try {
      const tenantId = tenantFor(req);
      if (!tenantId) return res.status(403).json({ message: "Select an active tenant." });
      res.json(await fn(req, tenantId));
    } catch (error) { errorResponse(res, error); }
  };
  app.get(PREFIX, ...permission, handle(async (req, tenantId) => {
    const { page: pageValue = "0", pageSize: sizeValue = "25", ...query } = req.query;
    const page = z.coerce.number().int().min(0).max(100000).parse(pageValue);
    const pageSize = z.coerce.number().int().min(1).max(100).parse(sizeValue);
    const filters = reconciliationFilters.parse(query);
    const data = await loadInventory(tenantId);
    const rows = filterRows(data.rows, data.projectRows, filters);
    return {
      projects: data.projectRows.map((p: any) => {
        const matching = rows.filter(r => r.projectId === p.project.id);
        return { id: p.project.id, name: p.project.name, clientId: p.project.clientId, clientName: p.clientName, totals: summarize(matching), count: matching.length };
      }).filter((p: any) => p.count > 0),
      items: rows.slice(page * pageSize, (page + 1) * pageSize), total: rows.length,
      eligibleTotal: rows.filter(r => r.eligible).length, page, pageSize,
      eligibleExpenseTotal: rows.filter(r => r.eligible && r.kind === "expense").length,
      eligibleCoverageTotal: rows.filter(r => selectableForAction(r, "milestone", true)).length,
      eligibleCoverageExpenseTotal: rows.filter(r => selectableForAction(r, "milestone", true) && r.kind === "expense").length,
    };
  }));
  app.get(`${PREFIX}/options`, ...permission, handle(async (req, tenantId) => {
    const projectId = z.string().min(1).parse(req.query.projectId);
    const data = await loadInventory(tenantId);
    const project = data.projectRows.find((p: any) => p.project.id === projectId)?.project;
    if (!project) return { invoices: [], milestones: [] };
    return {
      invoices: data.batches.filter((b: any) => b.status === "finalized" && data.lines.some((l: any) => l.batchId === b.batchId && l.projectId === projectId))
        .map((b: any) => ({ id: b.batchId, reference: b.glInvoiceNumber || b.batchId, currency: b.quoteCurrency, paymentStatus: b.paymentStatus, paymentDate: b.paymentDate })),
      milestones: data.rows.filter(r => r.projectId === projectId && r.kind === "milestone" && r.approval !== "cancelled" && r.amount > 0 && ["fixed_fee", "retainer"].includes(effectiveBasis(project)))
        .map(r => ({ id: r.id, name: r.label, amount: r.amount, currency: r.currency })),
    };
  }));
  app.get(`${PREFIX}/history`, ...permission, handle((req, tenantId) => reconciliationHistory(tenantId, req.query.projectId as string | undefined)));
  app.post(`${PREFIX}/preview`, ...permission, handle(async (req, tenantId) => (await prepareReconciliation(tenantId, req.user.id, req.body)).preview));
  app.post(`${PREFIX}/commit`, ...permission, handle((req, tenantId) => {
    const body = z.object({ request: z.unknown(), token: z.string().length(64) }).strict().parse(req.body);
    return commitReconciliation(tenantId, req.user.id, body.request, body.token);
  }));
  app.post(`${PREFIX}/:id/reverse`, ...permission, handle((req, tenantId) => {
    const body = z.object({ reason: z.string().trim().min(5).max(2000) }).strict().parse(req.body);
    return reverseReconciliation(tenantId, req.user.id, req.params.id, body.reason);
  }));
}
