import { z } from "zod";

const businessDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Use a valid business date");
export const reconciliationFilters = z.object({
  clientId: z.string().optional(), projectId: z.string().optional(),
  kind: z.enum(["milestone", "time", "expense"]).optional(),
  startDate: businessDate.optional(), endDate: businessDate.optional(),
  basis: z.enum(["fixed_fee", "retainer", "tm", "capped_tm"]).optional(),
  state: z.enum(["open", "reconciled", "legacy", "invoice_linked", "covered", "not_ready"]).optional(),
}).strict().refine(f => !f.startDate || !f.endDate || f.startDate <= f.endDate, "Start must precede end");
export const reconciliationRequest = z.object({
  projectId: z.string().min(1), filters: reconciliationFilters,
  selection: z.union([
    z.object({ keys: z.array(z.string()).min(1).max(1000) }).strict(),
    z.object({ allMatching: z.literal(true) }).strict(),
  ]),
  action: z.enum(["invoice", "milestone", "external"]),
  invoiceId: z.string().optional(), milestoneId: z.string().optional(),
  reference: z.string().trim().max(200).optional(), billedDate: businessDate.optional(),
  reason: z.string().trim().min(5).max(2000),
  includeExpenses: z.boolean().default(false),
}).strict();
export type ReconciliationRequest = z.infer<typeof reconciliationRequest>;
export type ReconciliationRow = {
  key: string; id: string; kind: "milestone" | "time" | "expense"; projectId: string;
  label: string; date: string | null; basis: string; currency: string;
  hours: number; amount: number; serviceAmount: number; expenseAmount: number;
  state: string; approval: string; billable: boolean; eligible: boolean;
  source: string | null; invoiceId: string | null; paymentStatus: string | null;
  paymentDate: string | null; fingerprint: string;
  billingStatus?: string | null;
  reimbursementStatus?: string | null; clientPaid?: boolean; vendorInvoiceLinked?: boolean;
};
export type ReconciliationTotals = { currency: string; milestones: number; hours: number; services: number; expenses: number };
export type ReconciliationInventory = {
  projects: { id: string; name: string; clientId: string; clientName: string; totals: ReconciliationTotals[]; count: number }[];
  items: ReconciliationRow[]; total: number; eligibleTotal: number; eligibleExpenseTotal: number;
  eligibleCoverageTotal: number; eligibleCoverageExpenseTotal: number; page: number; pageSize: number;
};
export function selectableForAction(row: ReconciliationRow, action: string, includeExpenses: boolean) {
  return row.eligible && (includeExpenses || row.kind !== "expense") &&
    (action !== "milestone" || row.kind === "expense" || (row.kind === "time" && ["fixed_fee", "retainer"].includes(row.basis)));
}
export type ReconciliationPreview = {
  token: string; items: ReconciliationRow[]; count: number; totals: ReconciliationTotals[];
  invoice: null | { id: string; reference: string; paymentStatus: string; paymentDate: string | null };
};
