/**
 * Test-only ephemeral HTTP server. Uses the real payment handler and storage.
 * Callers must supply an isolated synthetic tenant with no CRM connection and
 * only the acting user as a financial notification recipient.
 */
import assert from "node:assert/strict";
import express from "express";
import type { Server } from "node:http";

export async function withReconciliationPaymentHttp(
  fixture: { tenantId: string; actorId: string },
  run: (pay: (batchId: string) => Promise<void>) => Promise<void>,
) {
  const { registerInvoiceRoutes } = await import("../server/routes/invoices");
  const { registerReconciliationMutationGuard } = await import("../server/routes/billing-reconciliation");
  const app = express(); app.use(express.json());
  const deps = {
    requireAuth: (req: any, _res: any, next: any) => {
      req.user = { id: fixture.actorId, tenantId: fixture.tenantId, primaryTenantId: fixture.tenantId, role: "billing-admin" };
      next();
    },
    requireRole: (roles: string[]) => (req: any, res: any, next: any) =>
      roles.includes(req.user.role) ? next() : res.sendStatus(403),
  };
  registerReconciliationMutationGuard(app, deps.requireAuth);
  registerInvoiceRoutes(app, deps);
  const server = await new Promise<Server>(resolve => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    const origin = `http://127.0.0.1:${(server.address() as any).port}`;
    await run(async batchId => {
      const response = await fetch(`${origin}/api/invoice-batches/${encodeURIComponent(batchId)}/payment-status`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentStatus: "paid", paymentDate: "2026-11-03", paymentAmount: "1150", paymentNotes: "Synthetic payment attribution regression" }),
      });
      assert.equal(response.status, 200, await response.text());
    });
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}
