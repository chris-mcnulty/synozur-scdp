import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import puppeteer, { type HTTPRequest, type Page } from "puppeteer";
import {
  buildTaxRequirementsReport,
  deriveRemittanceStatus,
  renderTaxRequirementsCsv,
  type RawFinalizedRunItem,
} from "../server/services/payroll-tax-requirements";
import {
  render941Html,
  renderW2Csv,
  renderW3Csv,
  render1099NecCsv,
  type TaxTotalsInput,
} from "../server/services/tax-forms";

// Real App/Router + PayrollTaxForms + QuarterlyTaxRequirements + authenticated-download.
// Exercises real /login sign-in, session header propagation, quarter/YTD filtering,
// expandable tax-line & deposit details, multi-deposit dialog (Partially Paid -> Paid ->
// Verified -> Clear All), Form 941 Line 13 preview, and authenticated CSV/PDF blob
// downloads with zero 401s.
const port = 5211;
const origin = `http://127.0.0.1:${port}`;
const session = "payroll-tax-forms-browser-session";
const currentYear = new Date().getFullYear();
const downloadDir = path.resolve("generated-artifacts/payroll-tax-forms-downloads");

const payrollAdmin = {
  id: "payroll-admin-1",
  name: "Payroll Admin",
  email: "payroll-admin@example.test",
  role: "admin",
  platformRole: "tenant_admin",
  tenantId: "tenant-payroll-test",
  primaryTenantId: "tenant-payroll-test",
  tenantName: "Synthetic Payroll Co",
  sessionId: session,
};

const sampleRunItems: RawFinalizedRunItem[] = [
  {
    runId: "run-q1-1",
    payDate: `${currentYear}-01-31`,
    periodStart: `${currentYear}-01-01`,
    periodEnd: `${currentYear}-01-31`,
    runType: "regular",
    employeeId: "emp-1",
    employeeType: "w2",
    grossCents: 1000000,
    breakdown: {
      lines: [
        { category: "employee_tax", label: "Federal income tax", amountCents: -150000 },
        { category: "employee_tax", label: "Social Security", amountCents: -62000 },
        { category: "employee_tax", label: "Medicare", amountCents: -14500 },
        { category: "employee_tax", label: "Add\u2019l Medicare", amountCents: -9000 },
        { category: "employer_tax", label: "Employer SS", amountCents: 62000 },
        { category: "employer_tax", label: "Employer Medicare", amountCents: 14500 },
        { category: "employer_tax", label: "FUTA", amountCents: 4200 },
        { category: "employee_tax", label: "Washington Paid Family & Medical Leave (US-WA-PFML)", amountCents: -6573 },
        { category: "employer_tax", label: "Washington Paid Family & Medical Leave (employer)", amountCents: 2627 },
        { category: "employee_tax", label: "Washington Cares Fund (US-WA-CARES)", amountCents: -5800 },
        { category: "employer_tax", label: "Washington SUTA (new employer) SUTA", amountCents: 21000 },
      ],
    },
  },
  {
    runId: "run-q2-1",
    payDate: `${currentYear}-04-30`,
    periodStart: `${currentYear}-04-01`,
    periodEnd: `${currentYear}-04-30`,
    runType: "regular",
    employeeId: "emp-1",
    employeeType: "w2",
    grossCents: 1000000,
    breakdown: {
      lines: [
        { category: "employee_tax", label: "Federal income tax", amountCents: -150000 },
        { category: "employer_tax", label: "Employer SS", amountCents: 62000 },
      ],
    },
  },
];

const annualTotals: TaxTotalsInput = {
  window: { startDate: `${currentYear}-01-01`, endDate: `${currentYear}-12-31` },
  totals: {
    fedIncomeTaxWithheldCents: 300000,
    ssWagesCents: 2000000,
    medicareWagesCents: 2000000,
    employerSsCents: 124000,
    employerMedicareCents: 29000,
  },
  w2Employees: [
    {
      employeeId: "emp-1",
      name: "Jordan Avery",
      email: "jordan@example.test",
      grossCents: 2000000,
      taxableWagesCents: 2000000,
      fedIncomeTaxCents: 300000,
      ssWagesCents: 2000000,
      ssTaxCents: 124000,
      medicareWagesCents: 2000000,
      medicareTaxCents: 29000,
      additionalMedicareTaxCents: 9000,
      netPayCents: 1538000,
    },
  ],
  form1099Recipients: [
    {
      employeeId: "con-1",
      name: "Taylor Consulting LLC",
      email: "taylor@example.test",
      totalCents: 750000,
    },
  ],
};

function chromiumExecutable() {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) return process.env.PUPPETEER_EXECUTABLE_PATH;
  const store = "/nix/store";
  const found = readdirSync(store)
    .filter((name) => /^.{32}-chromium-\d/.test(name) && existsSync(`${store}/${name}/bin/chromium`))
    .sort((a, b) => Number(b.match(/-chromium-(\d+)/)?.[1]) - Number(a.match(/-chromium-(\d+)/)?.[1]))[0];
  if (!found) throw new Error("Set PUPPETEER_EXECUTABLE_PATH to an installed Chromium");
  return `${store}/${found}/bin/chromium`;
}

async function buildSamplePdfBytes(title: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  page.drawText(title, { x: 50, y: 720, size: 14 });
  return Buffer.from(await doc.save());
}

async function waitText(page: Page, value: string, timeout = 10000) {
  await page.waitForFunction(
    (expected) => document.body.textContent?.includes(expected),
    { timeout },
    value,
  );
}

async function waitForDialogClosed(page: Page) {
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="dialog-tax-remittance"]') === null &&
      getComputedStyle(document.body).pointerEvents !== "none",
    { timeout: 10000 },
  );
}

async function clickCentered(page: Page, selector: string) {
  await page.waitForSelector(selector);
  await page.$eval(selector, (el) => el.scrollIntoView({ block: "center", inline: "center" }));
  try {
    await page.waitForFunction(
      (sel) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        if (!el) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return Boolean(hit && (el === hit || el.contains(hit)));
      },
      { timeout: 5000 },
      selector,
    );
  } catch {
    const diag = await page.evaluate((sel) => {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (!el) return { missing: true };
      const rect = el.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        rect: { x: rect.left, y: rect.top, w: rect.width, h: rect.height },
        bodyPointerEvents: getComputedStyle(document.body).pointerEvents,
        hitTag: hit?.tagName,
        hitClass: hit?.className,
        hitHtml: hit?.outerHTML?.slice(0, 200),
        hitShadowText: hit?.shadowRoot?.textContent?.slice(0, 500),
      };
    }, selector);
    throw new Error(`clickCentered(${selector}) obstructed: ${JSON.stringify(diag)}`);
  }
  await page.click(selector);
}

async function fillInput(page: Page, selector: string, value: string) {
  await page.waitForSelector(selector);
  await page.$eval(
    selector,
    (el, nextValue) => {
      const proto =
        el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, nextValue);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    value,
  );
}

async function waitForDownloadedFile(dir: string, filename: string, timeoutMs = 10000): Promise<Buffer> {
  const target = path.join(dir, filename);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(target) && !existsSync(`${target}.crdownload`)) {
      const stats = statSync(target);
      if (stats.size > 0) {
        return readFileSync(target);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const present = existsSync(dir) ? readdirSync(dir) : [];
  throw new Error(`Timed out waiting for downloaded file "${filename}". Found: ${JSON.stringify(present)}`);
}

rmSync(downloadDir, { recursive: true, force: true });
mkdirSync(downloadDir, { recursive: true });

const server = spawn("node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
  env: { ...process.env, NODE_ENV: "test" },
  detached: true,
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
server.stdout.on("data", (chunk) => { serverLog += chunk; });
server.stderr.on("data", (chunk) => { serverLog += chunk; });

let browser: Awaited<ReturnType<typeof puppeteer.launch>> | undefined;
const errors: string[] = [];
const payrollRequests: Array<{ method: string; path: string; search: string; sessionHeader?: string; status: number }> = [];
let remittances: any[] = [];
let deposits: any[] = [];
let remittanceSeq = 1;
let depositSeq = 1;
let onTaxFormsPage = false;

function recomputeRemittanceFromDeposits(remittanceId: string) {
  const rem = remittances.find((r) => r.id === remittanceId);
  if (!rem) return null;
  const remDeposits = deposits
    .filter((d) => d.remittanceId === remittanceId)
    .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate) || a.createdAt.localeCompare(b.createdAt));
  const totalPaidCents = remDeposits.reduce((s, d) => s + d.amountCents, 0);
  const latest = remDeposits.length > 0 ? remDeposits[remDeposits.length - 1] : null;
  const report = buildTaxRequirementsReport({
    year: rem.taxYear,
    quarter: rem.quarter,
    runItems: sampleRunItems,
    remittances: [],
    deposits: [],
  });
  const row = report.agencyRows.find((r) => r.quarter === rem.quarter && r.agencyBucket === rem.agencyBucket);
  const reservedCents = row?.totalReservedCents ?? 0;
  rem.amountPaidCents = totalPaidCents;
  rem.paymentDate = latest?.paymentDate ?? null;
  rem.confirmationReference = latest?.confirmationReference ?? null;
  rem.status = deriveRemittanceStatus({
    totalReservedCents: reservedCents,
    amountPaidCents: totalPaidCents,
    storedStatus: rem.status,
  });
  if (rem.status !== "verified") {
    rem.verifiedBy = null;
    rem.verifiedAt = null;
  }
  rem.updatedAt = new Date().toISOString();
  return rem;
}

try {
  for (let i = 0; i < 240; i++) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    if (i === 239) throw new Error(`Vite did not start:\n${serverLog.slice(-2000)}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  const taxReqPdfBytes = await buildSamplePdfBytes(`Payroll Tax Requirements ${currentYear} Q1`);
  const form941PdfBytes = await buildSamplePdfBytes(`IRS Form 941 ${currentYear} Q1`);

  browser = await puppeteer.launch({
    executablePath: chromiumExecutable(),
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1100 });

  const cdp = await page.createCDPSession();
  await cdp.send("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: downloadDir,
    eventsEnabled: true,
  });

  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error("browser console.error:", msg.text());
  });

  // Capture blob URLs opened by openAuthenticatedHtmlPreview() without relying on popup windows,
  // and ignore Chromium's non-fatal ResizeObserver loop warning so Vite's runtime-error-plugin
  // overlay does not block clicks when Radix Select/Dialog unmount.
  await page.evaluateOnNewDocument(() => {
    window.addEventListener(
      "error",
      (event) => {
        if (event.message && event.message.includes("ResizeObserver loop")) {
          event.stopImmediatePropagation();
          event.preventDefault();
        }
      },
      true,
    );
    (window as any).__openedPreviewUrls = [];
    const origOpen = window.open.bind(window);
    window.open = ((url?: string | URL, target?: string, features?: string) => {
      if (typeof url === "string" && url.startsWith("blob:")) {
        (window as any).__openedPreviewUrls.push(url);
        return { closed: false, close() {} } as unknown as Window;
      }
      return origOpen(url, target, features);
    }) as typeof window.open;
  });

  await page.setRequestInterception(true);
  const respond = async (request: HTTPRequest) => {
    const url = new URL(request.url());
    if (url.origin !== origin || !url.pathname.startsWith("/api/")) return request.continue();

    const pathname = url.pathname;
    const method = request.method();
    const header = request.headers()["x-session-id"];
    const json = (body: unknown, status = 200) =>
      request.respond({ status, contentType: "application/json", body: JSON.stringify(body) });

    // Auth endpoints
    if (pathname === "/api/auth/login" && method === "POST") {
      const body = request.postData() ? JSON.parse(request.postData()!) : {};
      if (body.email === payrollAdmin.email && body.password === "payroll-test-pass") {
        return json(payrollAdmin, 200);
      }
      return json({ message: "Invalid credentials" }, 401);
    }
    if (pathname === "/api/auth/user") {
      return header === session ? json(payrollAdmin, 200) : json({ message: "Not authenticated" }, 401);
    }

    // Always-mounted Layout / App widgets
    if (pathname === "/api/auth/tenants") {
      return json({
        activeTenantId: payrollAdmin.tenantId,
        tenants: [{ id: payrollAdmin.tenantId, name: payrollAdmin.tenantName, slug: "synthetic", role: "admin", isActive: true }],
      });
    }
    if (pathname === "/api/tenant/plan-status") {
      return json({ status: "active", planType: "paid", planName: "Team", isGracePeriod: false });
    }
    if (pathname === "/api/tenant/settings") return json({});
    if (pathname === "/api/notifications") return json({ notifications: [], unreadCount: 0 });
    if (pathname === "/api/changelog/whats-new") return json({ showModal: false });
    if (pathname === "/api/ai/status") return json({ enabled: false });
    if (pathname === "/api/auth/sso/status") return json({ enabled: false, configured: false });
    if (pathname === "/api/analytics/pageview") return json({ ok: true });

    // Payroll Tax Forms & Requirements API — strictly enforce x-session-id auth
    if (pathname.startsWith("/api/payroll/")) {
      if (header !== session) {
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 401 });
        return json({ message: "Not authenticated" }, 401);
      }

      if (pathname === "/api/payroll/tax-requirements" && method === "GET") {
        const year = Number(url.searchParams.get("year") ?? currentYear);
        const qRaw = url.searchParams.get("quarter");
        const quarter = qRaw && qRaw !== "all" ? Number(qRaw) : null;
        const report = buildTaxRequirementsReport({
          year,
          quarter,
          runItems: sampleRunItems,
          remittances,
          deposits,
        });
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        return json(report, 200);
      }

      if (pathname === "/api/payroll/tax-requirements/export" && method === "GET") {
        const year = Number(url.searchParams.get("year") ?? currentYear);
        const qRaw = url.searchParams.get("quarter");
        const quarter = qRaw && qRaw !== "all" ? Number(qRaw) : null;
        const format = url.searchParams.get("format") ?? "csv";
        const quarterTag = quarter ? `Q${quarter}` : "YTD";
        const report = buildTaxRequirementsReport({
          year,
          quarter,
          runItems: sampleRunItems,
          remittances,
          deposits,
        });
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        if (format === "pdf") {
          return request.respond({
            status: 200,
            contentType: "application/pdf",
            headers: {
              "Content-Disposition": `attachment; filename="payroll-tax-requirements-${year}-${quarterTag}.pdf"`,
            },
            body: taxReqPdfBytes,
          });
        }
        const csv = renderTaxRequirementsCsv(report, { tenantName: payrollAdmin.tenantName });
        return request.respond({
          status: 200,
          contentType: "text/csv; charset=utf-8",
          headers: {
            "Content-Disposition": `attachment; filename="payroll-tax-requirements-${year}-${quarterTag}.csv"`,
          },
          body: csv,
        });
      }

      if (pathname === "/api/payroll/tax-remittances/deposits" && method === "POST") {
        const body = request.postData() ? JSON.parse(request.postData()!) : {};
        const nowIso = new Date().toISOString();
        let rem = remittances.find(
          (r) => r.taxYear === body.taxYear && r.quarter === body.quarter && r.agencyBucket === body.agencyBucket,
        );
        if (!rem) {
          rem = {
            id: `rem-${remittanceSeq++}`,
            tenantId: payrollAdmin.tenantId,
            taxYear: body.taxYear,
            quarter: body.quarter,
            agencyBucket: body.agencyBucket,
            status: "unpaid",
            amountPaidCents: 0,
            paymentDate: null,
            confirmationReference: null,
            notes: null,
            recordedBy: payrollAdmin.id,
            verifiedBy: null,
            verifiedAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          remittances.push(rem);
        }
        const deposit = {
          id: `dep-${depositSeq++}`,
          tenantId: payrollAdmin.tenantId,
          remittanceId: rem.id,
          amountCents: body.amountCents,
          paymentDate: body.paymentDate,
          confirmationReference: body.confirmationReference ?? null,
          notes: body.notes ?? null,
          recordedBy: payrollAdmin.id,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        deposits.push(deposit);
        const updated = recomputeRemittanceFromDeposits(rem.id);
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        return json({ deposit, remittance: updated }, 200);
      }

      if (pathname.startsWith("/api/payroll/tax-remittances/deposits/") && method === "PATCH") {
        const depositId = pathname.split("/").pop();
        const body = request.postData() ? JSON.parse(request.postData()!) : {};
        const dep = deposits.find((d) => d.id === depositId);
        if (!dep) return json({ message: "Deposit not found" }, 404);
        if (body.amountCents !== undefined) dep.amountCents = body.amountCents;
        if (body.paymentDate !== undefined) dep.paymentDate = body.paymentDate;
        if (body.confirmationReference !== undefined) dep.confirmationReference = body.confirmationReference;
        if (body.notes !== undefined) dep.notes = body.notes;
        dep.updatedAt = new Date().toISOString();
        const updated = recomputeRemittanceFromDeposits(dep.remittanceId);
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        return json({ deposit: dep, remittance: updated }, 200);
      }

      if (pathname.startsWith("/api/payroll/tax-remittances/deposits/") && method === "DELETE") {
        const depositId = pathname.split("/").pop();
        const dep = deposits.find((d) => d.id === depositId);
        if (!dep) return json({ message: "Deposit not found" }, 404);
        deposits = deposits.filter((d) => d.id !== depositId);
        const updated = recomputeRemittanceFromDeposits(dep.remittanceId);
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        return json({ ok: true, id: depositId, remittance: updated }, 200);
      }

      if (pathname === "/api/payroll/tax-remittances" && method === "POST") {
        const body = request.postData() ? JSON.parse(request.postData()!) : {};
        const nowIso = new Date().toISOString();
        const existingIdx = remittances.findIndex(
          (r) => r.taxYear === body.taxYear && r.quarter === body.quarter && r.agencyBucket === body.agencyBucket,
        );
        const record = {
          id: existingIdx >= 0 ? remittances[existingIdx].id : `rem-${remittanceSeq++}`,
          tenantId: payrollAdmin.tenantId,
          taxYear: body.taxYear,
          quarter: body.quarter,
          agencyBucket: body.agencyBucket,
          status: body.status ?? "unpaid",
          amountPaidCents: body.amountPaidCents ?? 0,
          paymentDate: body.paymentDate ?? null,
          confirmationReference: body.confirmationReference ?? null,
          notes: body.notes ?? null,
          recordedBy: payrollAdmin.id,
          verifiedBy: body.status === "verified" ? payrollAdmin.id : null,
          verifiedAt: body.status === "verified" ? nowIso : null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        if (existingIdx >= 0) remittances[existingIdx] = record;
        else remittances.push(record);
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        return json(record, 200);
      }

      if (pathname.startsWith("/api/payroll/tax-remittances/") && method === "PATCH") {
        const id = pathname.split("/").pop();
        const body = request.postData() ? JSON.parse(request.postData()!) : {};
        const rem = remittances.find((r) => r.id === id);
        if (!rem) return json({ message: "Tax remittance not found" }, 404);
        const nowIso = new Date().toISOString();
        if (body.status !== undefined) {
          rem.status = body.status;
          rem.verifiedBy = body.status === "verified" ? payrollAdmin.id : null;
          rem.verifiedAt = body.status === "verified" ? nowIso : null;
        }
        if (body.notes !== undefined) rem.notes = body.notes;
        rem.updatedAt = nowIso;
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        return json(rem, 200);
      }

      if (pathname.startsWith("/api/payroll/tax-remittances/") && method === "DELETE") {
        const id = pathname.split("/").pop();
        remittances = remittances.filter((r) => r.id !== id);
        deposits = deposits.filter((d) => d.remittanceId !== id);
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        return json({ ok: true, id }, 200);
      }

      if (pathname === "/api/payroll/tax-forms/941" && method === "GET") {
        const year = Number(url.searchParams.get("year") ?? currentYear);
        const quarter = Number(url.searchParams.get("quarter") ?? 1);
        const format = url.searchParams.get("format");
        const rem = remittances.find((r) => r.taxYear === year && r.quarter === quarter && r.agencyBucket === "irs-941");
        const remDeposits = rem
          ? deposits.filter((d) => d.remittanceId === rem.id)
          : [];
        const totalDepositedCents = remDeposits.length > 0
          ? remDeposits.reduce((s, d) => s + d.amountCents, 0)
          : (rem?.amountPaidCents ?? 0);
        const hasLoggedPayment = Boolean(
          remDeposits.length > 0 ||
          (rem && (rem.status === "paid" || rem.status === "partially_paid" || rem.status === "verified" || totalDepositedCents > 0)),
        );
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        if (format === "pdf") {
          return request.respond({
            status: 200,
            contentType: "application/pdf",
            headers: {
              "Content-Disposition": `attachment; filename="941-${year}-Q${quarter}.pdf"`,
            },
            body: form941PdfBytes,
          });
        }
        const html = render941Html({
          tenantName: payrollAdmin.tenantName,
          ein: "91-1234567",
          year,
          quarter,
          totals: {
            fedIncomeTaxWithheldCents: 150000,
            ssWagesCents: 1000000,
            medicareWagesCents: 1000000,
            employerSsCents: 62000,
            employerMedicareCents: 14500,
          },
          w2EmployeeCount: 1,
          additionalMedicareTaxCents: 9000,
          scheduleB: [{ payDate: `${year}-01-31`, liabilityCents: 312000 }],
          recordedDepositsCents: hasLoggedPayment ? totalDepositedCents : null,
          remittanceStatus: hasLoggedPayment ? rem.status : null,
          confirmationReference: hasLoggedPayment
            ? (remDeposits.length === 1 ? remDeposits[0].confirmationReference : rem?.confirmationReference ?? null)
            : null,
          deposits: remDeposits.map((d) => ({
            paymentDate: d.paymentDate,
            amountCents: d.amountCents,
            confirmationReference: d.confirmationReference,
            notes: d.notes,
          })),
        });
        return request.respond({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: html,
        });
      }

      if (pathname === "/api/payroll/tax-forms/w2" && method === "GET") {
        const year = Number(url.searchParams.get("year") ?? currentYear);
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        return request.respond({
          status: 200,
          contentType: "text/csv; charset=utf-8",
          headers: { "Content-Disposition": `attachment; filename="w2-${year}.csv"` },
          body: renderW2Csv(annualTotals),
        });
      }

      if (pathname === "/api/payroll/tax-forms/w3" && method === "GET") {
        const year = Number(url.searchParams.get("year") ?? currentYear);
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        return request.respond({
          status: 200,
          contentType: "text/csv; charset=utf-8",
          headers: { "Content-Disposition": `attachment; filename="w3-${year}.csv"` },
          body: renderW3Csv(annualTotals),
        });
      }

      if (pathname === "/api/payroll/tax-forms/1099-nec" && method === "GET") {
        const year = Number(url.searchParams.get("year") ?? currentYear);
        payrollRequests.push({ method, path: pathname, search: url.search, sessionHeader: header, status: 200 });
        return request.respond({
          status: 200,
          contentType: "text/csv; charset=utf-8",
          headers: { "Content-Disposition": `attachment; filename="1099-nec-${year}.csv"` },
          body: render1099NecCsv(annualTotals),
        });
      }
    }

    // Ignore transient dashboard fetches during the brief redirect from /login -> / before navigating to /payroll/tax-forms
    if (!onTaxFormsPage) {
      return json([], 200);
    }

    errors.push(`Unhandled API on /payroll/tax-forms: ${method} ${pathname}`);
    return json({ message: "Unhandled test request" }, 500);
  };
  page.on("request", (request) => void respond(request).catch((error) => {
    errors.push(String(error));
    void request.abort().catch(() => {});
  }));

  // 1. Unauthenticated visit redirects to /login
  await page.goto(`${origin}/payroll/tax-forms`, { waitUntil: "networkidle0" });
  await page.waitForSelector('[data-testid="input-email"]');
  assert.equal(new URL(page.url()).pathname, "/login", "Unauthenticated visit must redirect to /login");

  // 2. Sign in as payroll admin through the real login form
  await fillInput(page, '[data-testid="input-email"]', payrollAdmin.email);
  await fillInput(page, '[data-testid="input-password"]', "payroll-test-pass");
  const loginRes = page.waitForResponse(
    (res) => res.url().endsWith("/api/auth/login") && res.request().method() === "POST",
  );
  await page.click('[data-testid="button-login"]');
  assert.equal((await loginRes).status(), 200);
  await page.waitForFunction(
    (expected) => localStorage.getItem("sessionId") === expected,
    {},
    session,
  );

  // 3. Navigate to /payroll/tax-forms as the signed-in payroll admin
  onTaxFormsPage = true;
  await page.goto(`${origin}/payroll/tax-forms`, { waitUntil: "networkidle0" });
  await waitText(page, "Tax forms & remittances");
  await page.waitForSelector('[data-testid="row-agency-1-irs-941"]');
  await page.waitForSelector('[data-testid="row-agency-1-irs-futa"]');
  await page.waitForSelector('[data-testid="row-agency-1-wa-esd"]');
  await page.waitForSelector('[data-testid="row-agency-2-irs-941"]');
  await waitText(page, `${currentYear} Full Year (YTD) Total`);

  // 4. Filter by quarter (Q1, Q2) and back to Full Year
  const q1Response = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements?year=${currentYear}&quarter=1`),
  );
  await clickCentered(page, '[data-testid="btn-period-1"]');
  assert.equal((await q1Response).status(), 200);
  await waitText(page, `${currentYear} Q1 (Jan\u2013Mar) Total`);
  assert.ok(await page.$('[data-testid="row-agency-1-irs-941"]'), "Q1 IRS 941 row must be visible in Q1 filter");
  assert.equal(await page.$('[data-testid="row-agency-2-irs-941"]'), null, "Q2 row must be hidden in Q1 filter");

  const q2Response = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements?year=${currentYear}&quarter=2`),
  );
  await clickCentered(page, '[data-testid="btn-period-2"]');
  assert.equal((await q2Response).status(), 200);
  await waitText(page, `${currentYear} Q2 (Apr\u2013Jun) Total`);
  assert.ok(await page.$('[data-testid="row-agency-2-irs-941"]'), "Q2 IRS 941 row must be visible in Q2 filter");
  assert.equal(await page.$('[data-testid="row-agency-1-irs-941"]'), null, "Q1 row must be hidden in Q2 filter");

  await clickCentered(page, '[data-testid="btn-period-all"]');
  await waitText(page, `${currentYear} Full Year (YTD) Total`);
  await page.waitForSelector('[data-testid="row-agency-1-irs-941"]');
  await page.waitForSelector('[data-testid="row-agency-2-irs-941"]');

  // 5. Expandable tax line details
  const toggleSelector = 'button[aria-label="Toggle tax detail for Q1 IRS 941"]';
  await clickCentered(page, toggleSelector);
  await waitText(page, "Tax line breakdown — Q1 IRS — Federal 941");
  await waitText(page, "Federal income tax");
  await waitText(page, "Social Security");
  await waitText(page, "Add\u2019l Medicare");
  await clickCentered(page, toggleSelector);
  await page.waitForFunction(() => !document.body.textContent?.includes("Tax line breakdown — Q1 IRS — Federal 941"));

  // 6. Multi-deposit payment confirmation dialog (Partially Paid -> Paid -> Notes -> Verified -> Done)
  await clickCentered(page, '[data-testid="btn-remit-1-irs-941"]');
  await page.waitForSelector('[data-testid="dialog-tax-remittance"]');
  const defaultAmount = await page.$eval<HTMLInputElement, []>('[data-testid="input-deposit-amount"]', (el) => el.value);
  assert.equal(defaultAmount, "3120.00", "New deposit form should default to remaining Q1 IRS 941 liability");

  // 6a. First partial deposit ($1,500.00) -> Partially Paid
  await fillInput(page, '[data-testid="input-deposit-date"]', `${currentYear}-02-15`);
  await fillInput(page, '[data-testid="input-deposit-amount"]', "1500.00");
  await fillInput(page, '[data-testid="input-deposit-ref"]', "EFTPS-2026-0215-PART1");
  await fillInput(page, '[data-testid="input-deposit-notes"]', "First partial EFTPS deposit");

  const savePartialRes = page.waitForResponse(
    (res) => res.url().endsWith("/api/payroll/tax-remittances/deposits") && res.request().method() === "POST",
  );
  const refetchAfterPartial = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements?year=${currentYear}&quarter=all`),
  );
  await page.click('[data-testid="btn-deposit-save"]');
  assert.equal((await savePartialRes).status(), 200);
  assert.equal((await refetchAfterPartial).status(), 200);

  await page.waitForFunction(() => {
    const dialog = document.querySelector('[data-testid="dialog-tax-remittance"]');
    const paid = document.querySelector('[data-testid="dialog-cumulative-paid"]')?.textContent || "";
    const rem = document.querySelector('[data-testid="dialog-remaining-balance"]')?.textContent || "";
    return Boolean(dialog?.textContent?.includes("Partially Paid") && paid.includes("$1,500.00") && rem.includes("$1,620.00"));
  });
  const verifyDisabledWhilePartial = await page.$eval<HTMLButtonElement, []>(
    '[data-testid="btn-remit-verify"]',
    (el) => el.disabled,
  );
  assert.equal(verifyDisabledWhilePartial, true, "Mark Verified must stay disabled while balance remains");

  // 6b. Second deposit covering remaining $1,620.00 -> Paid
  const remainingPrefill = await page.$eval<HTMLInputElement, []>('[data-testid="input-deposit-amount"]', (el) => el.value);
  assert.equal(remainingPrefill, "1620.00", "Deposit amount should auto-fill remaining balance after partial deposit");
  await fillInput(page, '[data-testid="input-deposit-date"]', `${currentYear}-03-15`);
  await fillInput(page, '[data-testid="input-deposit-ref"]', "EFTPS-2026-0315-PART2");
  await fillInput(page, '[data-testid="input-deposit-notes"]', "Final Q1 EFTPS deposit");

  const saveFinalRes = page.waitForResponse(
    (res) => res.url().endsWith("/api/payroll/tax-remittances/deposits") && res.request().method() === "POST",
  );
  const refetchAfterFinal = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements?year=${currentYear}&quarter=all`),
  );
  await page.click('[data-testid="btn-deposit-save"]');
  assert.equal((await saveFinalRes).status(), 200);
  assert.equal((await refetchAfterFinal).status(), 200);

  await page.waitForFunction(() => {
    const paid = document.querySelector('[data-testid="dialog-cumulative-paid"]')?.textContent || "";
    const rem = document.querySelector('[data-testid="dialog-remaining-balance"]')?.textContent || "";
    const verifyBtn = document.querySelector('[data-testid="btn-remit-verify"]') as HTMLButtonElement | null;
    return Boolean(paid.includes("$3,120.00") && rem.includes("$0.00") && verifyBtn && !verifyBtn.disabled);
  });

  // 6c. Save quarter-level accountant notes
  await fillInput(page, '[data-testid="input-remit-notes"]', "CPA verified Q1 EFTPS deposits");
  const saveNotesRes = page.waitForResponse(
    (res) => res.url().includes("/api/payroll/tax-remittances/") && res.request().method() === "PATCH",
  );
  const refetchAfterNotes = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements?year=${currentYear}&quarter=all`),
  );
  await page.click('[data-testid="btn-remit-save-notes"]');
  assert.equal((await saveNotesRes).status(), 200);
  assert.equal((await refetchAfterNotes).status(), 200);

  // 6d. Mark Verified
  const verifyRes = page.waitForResponse(
    (res) => res.url().includes("/api/payroll/tax-remittances/") && res.request().method() === "PATCH",
  );
  const refetchAfterVerify = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements?year=${currentYear}&quarter=all`),
  );
  await page.click('[data-testid="btn-remit-verify"]');
  assert.equal((await verifyRes).status(), 200);
  assert.equal((await refetchAfterVerify).status(), 200);
  await page.waitForSelector('[data-testid="btn-remit-unverify"]');

  // 6e. Explicitly close the dialog with "Done"
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('[data-testid="dialog-tax-remittance"] button')].find(
      (b) => b.textContent?.trim() === "Done",
    ) as HTMLButtonElement | undefined;
    if (!btn) throw new Error("Done button not found in dialog");
    btn.click();
  });
  await waitForDialogClosed(page);

  await page.waitForFunction(() => {
    const row = document.querySelector('[data-testid="row-agency-1-irs-941"]');
    const combined = document.querySelector('[data-testid="card-ytd-combined"]');
    return Boolean(
      row?.textContent?.includes("Verified") &&
      row?.textContent?.includes("$3,120.00") &&
      row?.textContent?.includes("Deposits (2)") &&
      combined?.textContent?.includes("1 verified"),
    );
  });

  // Confirm saved deposits & quarter notes appear in expandable detail row
  await clickCentered(page, toggleSelector);
  await waitText(page, "EFTPS-2026-0215-PART1");
  await waitText(page, "EFTPS-2026-0315-PART2");
  await waitText(page, "CPA verified Q1 EFTPS deposits");
  await clickCentered(page, toggleSelector);

  // 7. Authenticated CSV & PDF downloads for Tax Requirements (Q1 and Full Year)
  const q1AfterVerifyRes = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements?year=${currentYear}&quarter=1`),
  );
  q1AfterVerifyRes.catch(() => {});
  await clickCentered(page, '[data-testid="btn-period-1"]');
  assert.equal((await q1AfterVerifyRes).status(), 200);
  await waitText(page, `${currentYear} Q1 (Jan\u2013Mar) Total`);

  const csvQ1Res = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements/export?year=${currentYear}&quarter=1&format=csv`),
  );
  await clickCentered(page, '[data-testid="btn-export-tax-req-csv"]');
  assert.equal((await csvQ1Res).status(), 200);
  const q1CsvBuf = await waitForDownloadedFile(downloadDir, `payroll-tax-requirements-${currentYear}-Q1.csv`);
  const q1CsvText = q1CsvBuf.toString("utf8");
  assert.ok(q1CsvText.includes("EFTPS-2026-0215-PART1"), "Q1 CSV export must include first deposit reference");
  assert.ok(q1CsvText.includes("EFTPS-2026-0315-PART2"), "Q1 CSV export must include second deposit reference");
  assert.ok(/verified/i.test(q1CsvText), "Q1 CSV export must include verified status");
  await waitText(page, `Exported payroll-tax-requirements-${currentYear}-Q1.csv`);

  const pdfQ1Res = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements/export?year=${currentYear}&quarter=1&format=pdf`),
  );
  await clickCentered(page, '[data-testid="btn-export-tax-req-pdf"]');
  assert.equal((await pdfQ1Res).status(), 200);
  const q1PdfBuf = await waitForDownloadedFile(downloadDir, `payroll-tax-requirements-${currentYear}-Q1.pdf`);
  assert.equal(q1PdfBuf.subarray(0, 5).toString("ascii"), "%PDF-", "Q1 PDF packet must be a valid PDF");
  await waitText(page, `Exported payroll-tax-requirements-${currentYear}-Q1.pdf`);

  await clickCentered(page, '[data-testid="btn-period-all"]');
  await waitText(page, `${currentYear} Full Year (YTD) Total`);
  await page.waitForFunction(() => {
    const btn = document.querySelector('[data-testid="btn-export-tax-req-csv"]') as HTMLButtonElement | null;
    return Boolean(btn && !btn.disabled);
  });
  const csvYtdRes = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements/export?year=${currentYear}&quarter=all&format=csv`),
  );
  await clickCentered(page, '[data-testid="btn-export-tax-req-csv"]');
  assert.equal((await csvYtdRes).status(), 200);
  const ytdCsvBuf = await waitForDownloadedFile(downloadDir, `payroll-tax-requirements-${currentYear}-YTD.csv`);
  assert.ok(ytdCsvBuf.toString("utf8").includes("Q2"), "Full Year CSV export must include Q2 rows");

  // 8. Form 941 (HTML preview with Line 13 + PDF download) and Annual W-2 / W-3 / 1099-NEC CSV downloads
  const form941TriggerHandle = await page.evaluateHandle(() => {
    const el = [...document.querySelectorAll('button[role="combobox"]')].find((node) =>
      /^Q[1-4]\s*\(/.test(node.textContent?.trim() || ""),
    ) as HTMLElement | undefined;
    el?.scrollIntoView({ block: "center" });
    return el;
  });
  const form941TriggerEl = form941TriggerHandle.asElement();
  assert.ok(form941TriggerEl, "Form 941 quarter combobox not found");
  await (form941TriggerEl as any).click();
  await form941TriggerHandle.dispose();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[role="option"]')].some((o) => o.textContent?.includes("Q1 (Jan")),
  );
  const q1OptionHandle = await page.evaluateHandle(() =>
    [...document.querySelectorAll('[role="option"]')].find((o) =>
      o.textContent?.includes("Q1 (Jan"),
    ),
  );
  const q1OptionEl = q1OptionHandle.asElement();
  assert.ok(q1OptionEl, "Q1 (Jan–Mar) option not found");
  await (q1OptionEl as any).click();
  await q1OptionHandle.dispose();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('button[role="combobox"]')].some((el) =>
      el.textContent?.includes("Q1 (Jan"),
    ),
  );

  const html941Res = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-forms/941?year=${currentYear}&quarter=1`) && !res.url().includes("format=pdf"),
  );
  await clickCentered(page, '[data-testid="link-941-html"]');
  const html941 = await html941Res;
  assert.equal(html941.status(), 200);
  const html941Body = await html941.text();
  assert.ok(html941Body.includes("EFTPS-2026-0215-PART1"), "Form 941 HTML preview must include first deposit ref");
  assert.ok(html941Body.includes("EFTPS-2026-0315-PART2"), "Form 941 HTML preview must include second deposit ref");
  assert.ok(html941Body.includes("3120.00") || html941Body.includes("3,120.00"), "Form 941 HTML preview must reflect cumulative Line 13 deposit amount");
  await page.waitForFunction(() => ((window as any).__openedPreviewUrls || []).length === 1);

  const pdf941Res = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-forms/941?year=${currentYear}&quarter=1&format=pdf`),
  );
  await clickCentered(page, '[data-testid="link-941-pdf"]');
  assert.equal((await pdf941Res).status(), 200);
  const pdf941Buf = await waitForDownloadedFile(downloadDir, `941-${currentYear}-Q1.pdf`);
  assert.equal(pdf941Buf.subarray(0, 5).toString("ascii"), "%PDF-");

  const w2Res = page.waitForResponse((res) => res.url().includes(`/api/payroll/tax-forms/w2?year=${currentYear}`));
  await clickCentered(page, '[data-testid="link-w2-csv"]');
  assert.equal((await w2Res).status(), 200);
  const w2Buf = await waitForDownloadedFile(downloadDir, `w2-${currentYear}.csv`);
  assert.ok(w2Buf.toString("utf8").includes("Jordan Avery"));

  const w3Res = page.waitForResponse((res) => res.url().includes(`/api/payroll/tax-forms/w3?year=${currentYear}`));
  await clickCentered(page, '[data-testid="link-w3-csv"]');
  assert.equal((await w3Res).status(), 200);
  const w3Buf = await waitForDownloadedFile(downloadDir, `w3-${currentYear}.csv`);
  assert.ok(w3Buf.toString("utf8").length > 0);

  const necRes = page.waitForResponse((res) => res.url().includes(`/api/payroll/tax-forms/1099-nec?year=${currentYear}`));
  await clickCentered(page, '[data-testid="link-1099-csv"]');
  assert.equal((await necRes).status(), 200);
  const necBuf = await waitForDownloadedFile(downloadDir, `1099-nec-${currentYear}.csv`);
  assert.ok(necBuf.toString("utf8").includes("Taylor Consulting LLC"));

  // Capture desktop screenshot of verified state before clearing
  await page.screenshot({ path: "generated-artifacts/payroll-tax-forms-desktop.png", fullPage: true });

  // 9. Clear All deposits & confirmation via dialog
  await page.$eval('[data-testid="btn-remit-1-irs-941"]', (el) => (el as HTMLButtonElement).click());
  await page.waitForSelector('[data-testid="btn-remit-delete"]');
  const deleteRes = page.waitForResponse(
    (res) => res.url().includes("/api/payroll/tax-remittances/") && res.request().method() === "DELETE",
  );
  const refetchAfterDelete = page.waitForResponse((res) =>
    res.url().includes(`/api/payroll/tax-requirements?year=${currentYear}&quarter=all`),
  );
  await page.$eval('[data-testid="btn-remit-delete"]', (el) => (el as HTMLButtonElement).click());
  assert.equal((await deleteRes).status(), 200);
  assert.equal((await refetchAfterDelete).status(), 200);
  await waitForDialogClosed(page);
  await page.waitForFunction(() => {
    const row = document.querySelector('[data-testid="row-agency-1-irs-941"]');
    return Boolean(row?.textContent?.includes("Unpaid") && row?.textContent?.includes("Log Deposit"));
  });

  // 10. Strict auth & runtime invariants
  assert.ok(payrollRequests.length >= 16, `Expected at least 16 authenticated payroll requests, got ${payrollRequests.length}`);
  const unauthorized = payrollRequests.filter((r) => r.status === 401 || r.sessionHeader !== session);
  assert.deepEqual(unauthorized, [], `Every payroll request must send x-session-id and never 401: ${JSON.stringify(unauthorized)}`);
  assert.deepEqual(errors, [], `Browser runtime errors: ${errors.join("\n")}`);

  console.log(
    `Payroll Tax Forms browser test passed (${payrollRequests.length} authenticated payroll requests, 0 401s, 7 verified file downloads + multi-deposit rollup + Form 941 Line 13 preview).`,
  );
} catch (error) {
  console.error("Browser errors:", errors);
  console.error("Payroll requests so far:", payrollRequests);
  const pages = await browser?.pages();
  const activePage = pages?.at(-1);
  if (activePage) {
    console.error("Page text snapshot:", (await activePage.evaluate(() => document.body.innerText)).slice(0, 3000));
  }
  throw error;
} finally {
  await browser?.close();
  if (server.pid) {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {}
    await new Promise<void>((resolve) => {
      if (server.exitCode !== null) resolve();
      else server.once("exit", () => resolve());
    });
  }
  rmSync(downloadDir, { recursive: true, force: true });
}
