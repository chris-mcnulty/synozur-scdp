# Project Billing Reconciliation

## Who can use it

Open **Financial → Billing Reconciliation**, or the link on **Billing & Invoicing**.
The server requires an active **admin** or **billing-admin** membership in the
session's active tenant. Authorized platform administrators can also operate in
their selected tenant. A role in a different tenant does not grant access.

## Review before cleanup

1. Filter by client, project, business-date range, billing basis and reconciliation
   state. Expand a project to inspect separate milestone, time and expense
   sections, 25 rows per page.
2. Review invoice/payment facts, approval, billable status and source records.
   Unlike Unbilled Items, this inventory includes fixed-fee/milestone time,
   existing milestone coverage, invoice-linked items and manual legacy flags.
   Missing business dates do not match a bounded date filter.
3. **Legacy** means a manual billed/locked/invoiced indicator has no authoritative
   invoice link. It is not proof of payment. Draft, rejected, nonbillable and
   otherwise unapproved records remain visible but cannot be reconciled.
   This screen conservatively requires approved time, even if the tenant's
   ordinary billing policy allows unapproved time.
4. Select explicit eligible rows across pages, or **all eligible matching in
   project**. All-matching uses the same filters on the server, selects only rows
   eligible for the chosen action and never spans projects. Changes to filters,
   projects or actions clear selection. The preview lists every affected row;
   batches are limited to 1,000 rows.
5. Amount columns are separate inventory measures, not an amount to invoice:
   milestone value, effort hours, recoverable T&M service amount and expense
   reimbursements. There is deliberately no combined revenue total. Fixed-fee
   and retainer effort is never valued as extra services. Currencies are never
   combined or implicitly converted.

## Three explicit actions

**Item type** filters milestones, time entries or expenses consistently across
the inventory, totals and selection previews. Already invoice-linked milestones
show billing status separately from delivery progress and payment status.
They remain protected from duplicate attribution; correct a reconciliation link
through its history and reversal rather than billing the item again.

The invoice picker shows the billing period, invoice date and full invoice total
(including recorded discounts and tax), alongside the reference and payment
status. This is the full invoice amount, not its unused allocation capacity.

Confirmed invoice links and external billing evidence set `billedFlag` on source
time entries and expenses. Fixed-fee time coverage instead sets the covering
milestone, so the time is excluded from further billing without treating its
effort as additional revenue. Preview alone changes nothing.

Every action requires an explanation of at least five characters, a
server-calculated **Preview selection**, then **Confirm and record**.

### Link an existing invoice

Choose a **finalized** existing Constellation/shadow invoice with lines for this
project. Select several payment milestones together when a single existing
invoice covers them (for example the first two contractual payments).

The full selected milestone amounts and recoverable T&M amounts must fit the
invoice's remaining net pre-tax service capacity. Expense amounts must fit its
separate expense capacity. Discounts reduce capacity; tax and cash receipts do
not increase it. Native source-linked invoice lines and previous reconciliation
allocations reserve capacity, so they cannot be reused. Ambiguous/native-linked
rows are review-only, not automatically relinked. No partial-row amount editing,
cross-project allocation transfer or FX conversion is provided.

Historical time linked only by an invoice batch, without corresponding
source-linked invoice lines, reserves that project's entire service pool on the
invoice. Its allocation cannot safely be inferred from hours/rates. Separate
unallocated expense capacity remains available.

The selected milestones become **paid** only when that existing invoice is paid;
otherwise they become **invoiced**, including partially paid invoices.
The invoice's existing payment date is displayed, not copied into or changed on
receipts. Later invoice payment-status changes keep linked milestone status in
agreement, without modifying reconciliation history or recognition.

### Cover work with a fixed-fee milestone

Choose a non-cancelled, positive-value payment milestone on the same fixed-fee
or retainer project. Only explicitly selected fixed-fee effort is covered.
Coverage is independent of commercial classification, approvals and AP costs.

Expenses are **not** implicitly part of a service milestone. If the contractual
evidence explicitly includes them, enable **Include eligible expenses** and
select them separately; they are separately audited as expense allocations.
This changes billing attribution only, not reimbursement, payroll settlement,
the client-paid flag or proof of payment.

### Record externally billed work

Supply the external invoice reference, billed business date and explanation.
This records billing evidence, not a new invoice. Milestones become invoiced,
**not paid**. An external invoice reference never establishes payment.

## History and safe reversal

Load a project's history to see actor, timestamp, reason, invoice/milestone
source, selected rows and currency-specific allocations. History retains
reversed events. Supply a reason and confirm **Reverse** to restore only the
billing/coverage fields changed by that event. Manual legacy flags that were
already set remain set after undo.

Reversal never deletes source records, restores old hours/amounts/approvals,
changes AP cost matches, rewinds invoice payment facts or deletes later activity.
If new native invoice links, later expense payment markers or conflicting billing-state edits have appeared,
undo is blocked with an explanation rather than erasing them.

## Safety and operational limits

- Cleanup changes billing/coverage flags and linked milestone billing status.
  It never creates an invoice, QuickBooks object, payment receipt, recognized
  revenue entry, or email. It does not change original effort, billable status,
  source amounts, approvals or costs.
- The API serializes billing-affecting writes per tenant and locks/revalidates
  source records and invoice capacity at commit. A changed preview, conflicting
  allocation or duplicate submission fails atomically; refresh and preview again.
- Existing API bulk edits and protected source/project/invoice mutations are
  blocked while they would affect active reconciliation. Native unfinalize,
  deletion and regeneration also check provenance. Reverse the relevant event
  first. Unscoped resync/repair and QuickBooks mutations are conservatively
  blocked while the tenant has active reconciliation; repeated attempts make no
  changes. Native payment-status changes remain available.
- Paying an invoice updates expense client-paid markers only for exact native
  expense source links or active expense allocations directly to that invoice.
  Project/date overlap and billed flags are not payment evidence. External
  references, unrelated invoice allocations and fixed-fee coverage alone never
  mark an expense client-paid. Existing payment markers are not overwritten.
- History returns the most recent 200 events for the requested project; retain
  the database audit tables for longer-term audit. Review responses are paginated,
  but inventory/summary calculation currently reads the tenant's inventory in
  bulk before filtering; this is not a streaming export or background cleanup
  facility for very large tenants.
- Direct SQL/business imports outside the app are not an approved cleanup path.
  They bypass API authorization and guards. PostgreSQL foreign keys preserve
  referenced source/audit records; reversal rechecks later native links.

## Setup and verification

The change adds only `billing_reconciliations` and
`billing_reconciliation_allocations`, with a unique active source allocation.
There are no historical seeds, automatic matches or cleanup jobs.
**Publish owns production schema synchronization.** Neither startup nor build
runs a production migration or cleanup. The additive SQL migration is available
for explicitly authorized development/operator use; publishing does not execute
any business reconciliation.

Checks:

```sh
npx vitest run --config tests/billing-reconciliation.vitest.config.ts
npm run test:invoice-payment
NODE_ENV=development RECONCILIATION_DB_TESTS=1 npx tsx tests/billing-reconciliation.db.ts
npm run test:billing-reconciliation:browser
npm run check
npm run docs:check
```

The database check uses and removes a synthetic tenant. In development only,
`RECONCILIATION_APPLY_SCHEMA=1` explicitly installs just this additive migration
before the check. Do not point that command at production.

The database regression also exercises the real invoice payment HTTP handler:
external and fixed-fee expenses remain unpaid by an unrelated invoice; native
and direct invoice allocations receive payment markers; repeated payment
updates preserve those markers; undo refuses to erase later payment activity.
