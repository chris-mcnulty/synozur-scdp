import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import Handlebars from "handlebars";
import puppeteer from "puppeteer";
import { invoiceAssetRoot, invoiceCompanyLogo, invoicePlatformLogo, waitForInvoiceLogos } from "../server/services/invoice-branding";

test("invoice assets resolve from both source and published bundle locations", () => {
  const root = process.cwd();
  for (const file of ["server/services/invoice-branding.ts", "dist/index.js"]) {
    assert.equal(invoiceAssetRoot(pathToFileURL(path.join(root, file)).href), root);
  }
});

test("platform and local organization logos embed image bytes", () => {
  const logo = invoicePlatformLogo();
  assert.ok(logo.startsWith("data:image/png;base64,"));
  assert.equal(Buffer.from(logo.split(",")[1], "base64").subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(invoiceCompanyLogo("/src/assets/logos/SA-Logo-Horizontal-color.png"), logo);
});

test("organization branding is preserved without substituting another tenant logo", () => {
  assert.equal(invoiceCompanyLogo(undefined), undefined);
  assert.equal(invoiceCompanyLogo("https://example.com/logo.png"), "https://example.com/logo.png");
  assert.equal(invoiceCompanyLogo("data:image/png;base64,abc"), "data:image/png;base64,abc");
  assert.throws(() => invoiceCompanyLogo("/../../server/index.ts"), /Invalid invoice logo path/);
  assert.throws(() => invoiceCompanyLogo("/missing-logo.png"));
});

test("both invoice templates print loaded logos; delayed and broken images are handled", async () => {
  const browser = await puppeteer.launch({
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage();
    const logo = invoicePlatformLogo();
    for (const file of ["invoice-template.html", "contractor-invoice-template.html"]) {
      const html = Handlebars.compile(fs.readFileSync(path.join(invoiceAssetRoot(), "server", file), "utf8"))({
        companyName: "Test organization",
        companyLogo: logo,
        synozurLogoDataUri: logo,
        showConstellationFooter: true,
      });
      await page.setContent(html, { waitUntil: "domcontentloaded" });
      await waitForInvoiceLogos(page);
      const count = await page.$$eval("[data-invoice-logo]", images => images.length);
      assert.equal(count, file === "invoice-template.html" ? 2 : 1);
      const pdf = await page.pdf({ format: "Letter" });
      assert.equal(Buffer.from(pdf).subarray(0, 4).toString(), "%PDF");
    }
    await page.setRequestInterception(true);
    page.on("request", request => {
      setTimeout(() => {
        void request.respond({
          status: 200, contentType: "image/png",
          body: Buffer.from(logo.split(",")[1], "base64"),
        });
      }, 250);
    });
    await page.setContent('<img data-invoice-logo src="https://example.com/slow-logo.png">', { waitUntil: "domcontentloaded" });
    await waitForInvoiceLogos(page);
    assert.equal(await page.$eval("img", image => image.naturalWidth > 0), true);
    await page.setContent('<img data-invoice-logo src="data:image/png;base64,broken">', { waitUntil: "domcontentloaded" });
    await assert.rejects(waitForInvoiceLogos(page), /Invoice logo could not be loaded/);
  } finally {
    await browser.close();
  }
});
