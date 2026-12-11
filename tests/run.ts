/**
 * Task #142 — Galaxy + LWW regression suite entrypoint.
 *
 * Run with: `npm test` (or `npx tsx tests/run.ts`).
 *
 * All spec files register tests via the shared harness in `_harness.ts` at
 * module load. After every spec is imported we invoke `run()` once. The
 * harness sets `process.exitCode = 1` when any test fails, so a single
 * failing case in any suite causes `npm test` to exit non-zero — no suite
 * can mask a regression in another.
 */
import "./galaxy-auth.spec.js";
import "./galaxy-webhook-delivery.spec.js";
import "./galaxy-routes.spec.js";
import "./galaxy-enqueue.spec.js";
import "./planner-conflict.spec.js";
import "./payroll-engine.spec.js";
import "./quickbooks-mapping.spec.js";
import "./mcp-bearer-audience.spec.js";
import "./mcp-bearer-azp.spec.js";
import "./commercial-buckets.spec.js";
import "./time-grid-save.spec.js";
import "./calendar-commercial-selection.spec.js";
import "./project-time-workbench.spec.js";
import "./project-scratch.spec.js";
import "./vendor-invoices.spec.js";
import "./contractor-cost-invoice-cutover.spec.js";
import "./background-jobs.spec.js";
import "./contractor-payment-cutover.spec.js";
import "./invoice-date.spec.js";
import "./tenant-plan-settings.spec.js";
import "./import-ledger-schema.spec.js";
import "./payroll-tax-requirements.spec.js";
import "./payroll-tax-reminders.spec.js";
import { run } from "./_harness.js";

await run();

// Force a hard exit so lingering keep-alive sockets (e.g. HTTP test servers
// that may still hold timers) don't keep the process alive after results
// have been reported. process.exitCode is preserved by process.exit().
process.exit(process.exitCode ?? 0);
