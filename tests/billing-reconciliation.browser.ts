import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, mkdirSync } from "node:fs";
import express from "express";
import type { Server } from "node:http";
import { build } from "esbuild";
import puppeteer, { type Page } from "puppeteer";
import { registerBillingReconciliationRoutes, registerReconciliationMutationGuard } from "../server/routes/billing-reconciliation";

// Real page + real reconciliation API + synthetic database tenant.
// Only the application's always-mounted shell is replaced, not the feature.
export async function verifyReconciliationBrowser(fixture: { tenantId: string; otherTenantId: string; actorId: string; projectId: string; invoiceId: string; milestoneName: string; timeLabel: string; timeId: string }) {
  const bundle = await build({
    stdin: { contents: `
      import React from "react"; import {createRoot} from "react-dom/client";
      import {QueryClientProvider} from "@tanstack/react-query";
      import {queryClient} from "./client/src/lib/queryClient";
      import Page from "./client/src/pages/billing-reconciliation";
      createRoot(document.getElementById("root")).render(<QueryClientProvider client={queryClient}><Page/></QueryClientProvider>);
    `, resolveDir: process.cwd(), loader: "tsx" },
    bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
    alias: { "@": `${process.cwd()}/client/src`, "@shared": `${process.cwd()}/shared` },
    plugins: [{ name: "isolated-shell", setup(builder) {
      builder.onResolve({ filter: /components\/layout\/layout$/ }, () => ({ path: "layout", namespace: "test-shell" }));
      builder.onLoad({ filter: /.*/, namespace: "test-shell" }, () => ({ contents: "export const Layout=({children})=>children;", loader: "jsx" }));
    } }],
  });
  const app = express(); app.use(express.json());
  const requireAuth = (req: any, _res: any, next: any) => {
    const tenantId = req.headers["x-synthetic-tenant"] || fixture.tenantId;
    req.user = { id: fixture.actorId, role: "billing-admin", tenantId, primaryTenantId: tenantId };
    next();
  };
  registerReconciliationMutationGuard(app, requireAuth);
  registerBillingReconciliationRoutes(app, { requireAuth, requireRole: () => (_req: any, _res: any, next: any) => next() });
  app.get("/api/clients", (_req, res) => res.json([]));
  app.get("/api/projects", (_req, res) => res.json([{ id: fixture.projectId, name: "Synthetic reconciliation project" }]));
  // Guarded legacy writer probe. It must never run while the source is protected.
  let legacyWrites = 0;
  app.patch("/api/time-entries/:id", (_req, res) => { legacyWrites++; res.json({ updated: true }); });
  app.get("/", (_req, res) => res.type("html").send('<link rel="stylesheet" href="/test.css"><div id="root"></div><script src="/test.js"></script>'));
  app.get("/test.js", (_req, res) => res.type("js").send(bundle.outputFiles[0].text));
  app.get("/test.css", (_req, res) => {
    const directory = "dist/public/assets";
    const css = existsSync(directory) ? readdirSync(directory).find(name => /^index-.*\.css$/.test(name)) : undefined;
    res.type("css").send(css ? readFileSync(`${directory}/${css}`, "utf8") : "");
  });
  const server = await new Promise<Server>(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const origin = `http://127.0.0.1:${(server.address() as any).port}`;
  const candidates = readdirSync("/nix/store").filter(name => /^.{32}-chromium-\d/.test(name) && existsSync(`/nix/store/${name}/bin/chromium`));
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || `/nix/store/${candidates.find(n => n.includes("-chromium-131.")) || candidates[0]}/bin/chromium`;
  let browser: Awaited<ReturnType<typeof puppeteer.launch>> | undefined;
  const errors: string[] = [];
  const click = async (page: Page, text: string) => {
    await page.waitForFunction(value => [...document.querySelectorAll("button")].some(b => b.textContent?.trim() === value && !b.disabled), {}, text);
    await page.evaluate(value => [...document.querySelectorAll("button")].find(b => b.textContent?.trim() === value)?.click(), text);
  };
  const fillReason = async (page: Page, value: string) => {
    const field = await page.$("textarea"); assert.ok(field); await field.click({ clickCount: 3 }); await field.type(value);
  };
  const selectOption = async (page: Page, text: string) => {
    await page.waitForFunction(value => [...document.querySelectorAll('[role="option"]')].some(o => o.textContent?.includes(value)), {}, text);
    await page.evaluate(value => (Array.from(document.querySelectorAll('[role="option"]')).find(o => o.textContent?.includes(value)) as HTMLElement)?.click(), text);
  };
  const clickCombo = async (page: Page, text: string) => {
    await page.waitForFunction(value => [...document.querySelectorAll('button[role="combobox"]')].some(b => b.textContent?.includes(value)), {}, text);
    const handle = await page.evaluateHandle(value => [...document.querySelectorAll('button[role="combobox"]')].find(b => b.textContent?.includes(value)), text);
    const element = handle.asElement(); assert.ok(element); await (element as any).click(); await handle.dispose();
  };
  const previewConfirmReverse = async (page: Page, protectTime = false) => {
    await click(page, "Preview selection");
    await page.waitForFunction(() => document.body.textContent?.includes("Confirm reconciliation"));
    await click(page, "Confirm and record");
    await page.waitForFunction(() => !document.body.textContent?.includes("Confirm and record"));
    if (protectTime) {
      const blocked = await fetch(`${origin}/api/time-entries/${fixture.timeId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ hours: "99" }) });
      assert.equal(blocked.status, 409, "Legacy edits must respect reconciliation provenance");
      const resync = await fetch(`${origin}/api/billing/resync-billed-flags`, { method: "POST" });
      assert.equal(resync.status, 409, "Unscoped resync must be blocked without writes");
    }
    if (await page.evaluate(() => [...document.querySelectorAll("button")].some(b => b.textContent?.trim() === "Load history"))) await click(page, "Load history");
    await click(page, "Reverse");
    const reason = await page.$('input[placeholder="Explain why this reconciliation is being reversed"]');
    assert.ok(reason); await reason.type("Synthetic browser safe reversal");
    const reversing = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/reverse"));
    await click(page, "Confirm reversal");
    assert.equal((await reversing).status(), 200);
    await page.waitForFunction(() => ![...document.querySelectorAll("button")].some(b => ["Reverse", "Confirm reversal", "Reversing…"].includes(b.textContent?.trim() || "")));
  };
  try {
    assert.equal((await fetch(`${origin}/api/billing/reconciliation`, { headers: { "x-synthetic-tenant": fixture.otherTenantId } })).status, 403,
      "A billing role in the primary tenant cannot grant billing access in another tenant");
    assert.equal((await fetch(`${origin}/api/billing/reconciliation?tenantId=${fixture.otherTenantId}`)).status, 400,
      "Caller-supplied tenant filters are not accepted");
    browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-setuid-sandbox"] });
    const page = await browser.newPage(); page.on("pageerror", error => errors.push(error.message));
    await page.setViewport({ width: 1440, height: 1100 });
    await page.goto(origin); await page.waitForSelector("h1");
    for (const [kind, label] of [["milestone", "Milestones"], ["time", "Time entries"], ["expense", "Expenses"]]) {
      console.log(`Browser verification: filter ${kind}`);
      await page.click('button[aria-label="Item type"]');
      const loaded = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === "/api/billing/reconciliation" && url.searchParams.get("kind") === kind;
      });
      await selectOption(page, label);
      const result = await (await loaded).json();
      assert.ok(result.items.length > 0);
      assert.ok(result.items.every((item: any) => item.kind === kind), `${label} filter must be applied by the server`);
    }
    await page.click('button[aria-label="Item type"]');
    console.log("Browser verification: clear item filter");
    await selectOption(page, "All item types");
    // The unfiltered inventory may be restored directly from the query cache.
    await page.waitForFunction(() => document.querySelector('button[aria-label="Item type"]')?.textContent?.includes("All item types"));
    console.log("Browser verification: original reconciliation workflows");
    // Expand using the exact summary control instead of mocking its state.
    await page.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.textContent?.includes("Synthetic reconciliation project")));
    await page.evaluate(() => [...document.querySelectorAll("button")].find(b => b.textContent?.includes("Synthetic reconciliation project"))?.click());
    await page.waitForSelector(`button[aria-label="Select ${fixture.timeLabel}"]`);
    // Fixed fee coverage.
    await clickCombo(page, "Existing invoice");
    await selectOption(page, "Payment milestone");
    await clickCombo(page, "Choose milestone");
    await selectOption(page, fixture.milestoneName);
    await page.click(`button[aria-label="Select ${fixture.timeLabel}"]`);
    await fillReason(page, "Synthetic fixed-fee browser coverage");
    mkdirSync("generated-artifacts", { recursive: true });
    await page.screenshot({ path: "generated-artifacts/billing-reconciliation-desktop.jpg", type: "jpeg", quality: 70, fullPage: true });
    await previewConfirmReverse(page, true);
    // Reopen after undo; verify that source editing becomes available again.
    await page.waitForFunction(label => document.querySelector(`button[aria-label="Select ${label}"]`)?.closest("tr")?.textContent?.includes("open"), {}, fixture.timeLabel);
    const sourceId = await page.evaluate(label => {
      const button = document.querySelector(`button[aria-label="Select ${label}"]`);
      return button?.closest("tr")?.textContent?.includes("open");
    }, fixture.timeLabel);
    assert.equal(sourceId, true);
    // Existing finalized invoice, selecting two payment milestones together.
    await clickCombo(page, "Payment milestone");
    await selectOption(page, "Existing invoice");
    await clickCombo(page, "Choose invoice");
    await selectOption(page, fixture.invoiceId);
    await page.click('button[aria-label="Select Synthetic milestone 1"]');
    await page.click('button[aria-label="Select Synthetic milestone 2"]');
    await previewConfirmReverse(page);
    // External billing is not payment; requires reference/date.
    await clickCombo(page, "Existing invoice");
    await selectOption(page, "External billing record");
    await page.click(`button[aria-label="Select ${fixture.timeLabel}"]`);
    await page.type('input[placeholder="e.g. client ledger / ERP ref"]', "EXT-BROWSER");
    await page.evaluate(() => {
      const input = [...document.querySelectorAll("input[type=date]")].at(-1)!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "2026-11-02");
      input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await fillReason(page, "Synthetic external browser evidence");
    await previewConfirmReverse(page, true);
    await page.setViewport({ width: 402, height: 874 });
    await page.reload(); await page.waitForSelector("h1");
    await page.screenshot({ path: "generated-artifacts/billing-reconciliation-mobile.jpg", type: "jpeg", quality: 70 });
    assert.equal(await page.$eval("h1", e => e.textContent), "Billing reconciliation");
    assert.deepEqual(errors, []);
    assert.equal(legacyWrites, 0);
    console.log("Billing reconciliation browser: real fixed-fee, two-milestone invoice and external actions with safe reversal; desktop/mobile; no runtime errors.");
  } finally {
    await browser?.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}
