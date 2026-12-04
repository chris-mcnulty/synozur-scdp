import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "puppeteer";

// Source modules are under server/services; esbuild places them together in dist.
export function invoiceAssetRoot(moduleUrl = import.meta.url): string {
  const directory = path.dirname(fileURLToPath(moduleUrl));
  const candidates = [path.resolve(directory, "../.."), path.resolve(directory, "..")];
  const root = candidates.find(candidate =>
    fs.existsSync(path.join(candidate, "server", "invoice-template.html")) &&
    fs.existsSync(path.join(candidate, "client", "src", "assets", "logos", "SA-Logo-Horizontal-color.png"))
  );
  if (!root) throw new Error("Invoice branding assets are missing from the application build");
  return root;
}

export function invoicePlatformLogo(): string {
  const buffer = fs.readFileSync(path.join(invoiceAssetRoot(), "client/src/assets/logos/SA-Logo-Horizontal-color.png"));
  return `data:image/png;base64,${buffer.toString("base64")}`;
}

export function invoiceCompanyLogo(source?: string): string | undefined {
  if (!source || source.startsWith("data:image/") || /^https?:\/\//i.test(source)) return source;
  // Relative application URLs cannot resolve in Puppeteer's about:blank document.
  const root = invoiceAssetRoot();
  const relative = source.split(/[?#]/)[0].replace(/^\/+/, "");
  const base = path.join(root, relative.startsWith("src/assets/") ? "client" : "client/public");
  const file = path.resolve(base, relative);
  if (!file.startsWith(base + path.sep)) throw new Error("Invalid invoice logo path");
  const mime = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp" }[path.extname(file).toLowerCase()];
  if (!mime) throw new Error("Unsupported invoice logo image format");
  return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
}

export async function waitForInvoiceLogos(page: Page): Promise<void> {
  // Never silently save an invoice PDF with missing branding.
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll<HTMLImageElement>("[data-invoice-logo]"))
      .every(image => image.complete), { timeout: 15000 });
  const loaded = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLImageElement>("[data-invoice-logo]"))
      .every(image => image.naturalWidth > 0));
  if (!loaded) throw new Error("Invoice logo could not be loaded. Check the organization logo URL and regenerate the PDF.");
}
