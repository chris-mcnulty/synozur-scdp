# Constellation User Guide

**Welcome to Constellation - The Synozur Consulting Delivery Platform**

Version 2.8 | Last Updated: December 4, 2026

## Billing Reconciliation

Admins and billing administrators can open **Financial → Billing Reconciliation**
to review milestones, fixed-fee/T&M hours, expenses, invoice links and unresolved
manual billed flags by project. Select eligible rows, preview, then confirm an
existing-invoice link, explicit fixed-fee coverage, or external billing evidence.
Use **Item type** to filter milestones, time entries or expenses. Invoice choices
show the billing period, invoice date, full invoice amount and payment status.
Milestone **Billing** and **Delivery** statuses are separate: not-started delivery
does not mean unbilled. Already-linked rows cannot be billed again here.
Confirmed invoice/external reconciliation sets source time and expense billed
flags; fixed-fee time coverage records the covering milestone instead.
Expenses require separate opt-in; currencies, services and reimbursements stay
separate. External references do not prove payment. History supports reasoned
safe reversal without changing original effort, amounts, approvals, receipts or
recognized revenue. Protected billing edits/resync may require reversal first.
See [the reconciliation guide](docs/BILLING_RECONCILIATION.md) for eligibility,
multiple milestones on one invoice, permissions, setup and operational limits.

---

## Table of Contents

- [Revenue Forecast](#revenue-forecast)
- [Historical estimate intelligence](#historical-estimate-intelligence)
- [Scheduled status reports](#scheduled-status-reports)

1. [Introduction](#introduction)
2. [Getting Started](#getting-started)
3. [Dashboard Overview](#dashboard-overview)
4. [Core Features](#core-features)
5. [Project Governance (RAIDD)](#project-governance-raidd)
6. [Deliverable Tracking](#deliverable-tracking)
7. [AI-Powered Status Reports](#ai-powered-status-reports)
8. [Portfolio Management](#portfolio-management)
9. [User Roles](#user-roles)
10. [Constellation Copilot Agent](#constellation-copilot-agent)
11. [Microsoft Teams Custom Tab](#microsoft-teams-custom-tab)
12. [Teams Channel Provisioning](#teams-channel-provisioning)
13. [Executive Narrative Reporting](#executive-narrative-reporting)
14. [Page Analytics](#page-analytics)
15. [Navigation](#navigation)
16. [Common Workflows](#common-workflows)
17. [Microsoft 365 Integration](#microsoft-365-integration)
18. [HubSpot CRM Integration](#hubspot-crm-integration)
19. [Settings & Preferences](#settings--preferences)
20. [Tips & Best Practices](#tips--best-practices)
21. [Troubleshooting](#troubleshooting)
22. [Detailed Documentation](#detailed-documentation)

---

## Revenue Forecast

Admins, billing admins and executives: open **Revenue Forecast**
(`/financials/forecast`) from Reports/navigation. Select a client and 1–36 month
range. Review committed service delivery, probability-weighted pipeline, separate
bookings and exclusions in each currency. Save a source assumption with delivery
months, a reason and a confirmed service-only CRM amount; reset restores source
policy. Assumptions are shared within the tenant, never written back to CRM.

Approved SOWs precede approved estimates and signed project fallbacks; linked CRM
deals are excluded to avoid double-counting. Delivery is even over service months,
not close dates or payment milestones. Missing timing/probability is unknown, not
zero. Confirm CRM services exclude expenses. There is no FX conversion, actual
revenue recognition, cash flow or margin calculation. Disconnected HubSpot means
incomplete pipeline, not zero. [Full assumptions and limits](/docs/RELEASE_2_8.md).

## Historical estimate intelligence

Save estimate edits, then open **Open intelligence review → Review historical
evidence** on the estimate detail page. Refresh explicitly when needed. Admins,
billing admins, executives, PMs and portfolio managers can use it; PM evidence
is limited to completed projects they manage. Only admins/executives see costs;
read-only shares do not grant access to historical evidence.

The review searches up to 200 recent accessible completed projects and shows up
to ten comparables. Three usable baseline/actual effort pairs are required for
evidence availability, not statistical certainty. It prefers approved estimate
snapshots, discloses provisional time and missing inputs, and suppresses
unsupported variance after change orders or ambiguous baselines. Costs are
time-linked services, not total AP; expenses are excluded and currencies must
match. Signals are advisory: no AI request or estimate/pricing/contingency changes
occur. Results use saved inputs and are not stored as an audit record.
[Evidence method and limitations](/docs/RELEASE_2_8.md).

## Scheduled status reports

In **Project → Status Reports → Scheduled status reports**, an active admin,
portfolio manager or the assigned PM can create weekly/monthly schedules. Choose
day, local time, IANA timezone, previous complete week/month, style, authorized
recipients and eligible reviewer. Review-before-send is the default. The reviewer
receives an in-app notification, opens **Review report**, edits the draft if
needed, checks recipients, then confirms **Approve for delivery**. Automatic
sending requires explicit opt-in. Edit, pause, resume and delete schedules here.

Clients require client-facing style and project-client membership; arbitrary
email addresses are not supported. Client-facing input excludes hidden RAIDD
and cached internal PM notes. Only explicitly supplied schedule context is used.
Recheck that context before enabling automatic sends. Completed/archived projects
do not send. Run details show per-recipient outcomes; **Safe retry** retries
known failures, not accepted emails. Unknown submissions block replay to prevent
duplicates; ask an admin to inspect provider records. Accepted does not mean
delivered to an inbox. These are saved text/HTML reports, not recurring PPTX.
Missed periods are coalesced, DST gaps skipped, repeated times run once and
short months use their last day. Admins monitor **Scheduled Jobs → Status Reports**.
[Setup, permissions and delivery limits](/docs/RELEASE_2_8.md).

## Introduction

### What is Constellation?

Constellation is a comprehensive Consulting Delivery Platform designed to help organizations manage the entire lifecycle of consulting projects. Built by Synozur, Constellation streamlines operations from initial estimation through final billing, providing tools for resource allocation, time tracking, expense recording, and automated invoice generation.

### Key Features

- **Project Management**: Complete project lifecycle from estimation to delivery
- **Planning & Reporting 2.8**: Service-revenue forecasting, historical estimate evidence and review-first recurring reports; see the workflows above.
- **Resource Allocation**: Assign team members to projects with role-based staffing
- **Time & Expense Tracking**: Comprehensive time and expense management with approval workflows
- **Financial Management**: Invoice generation, expense reimbursement, and financial reporting
- **Client Management**: Organize clients with custom vocabulary and branding
- **Microsoft 365 Integration**: Seamless integration with Teams, Planner, SharePoint, and Azure AD — including Teams channel provisioning and embedded project tabs
- **Executive Narrative Reporting**: AI-generated leadership summaries with PowerPoint export
- **Role-Based Access**: Six-tier permission system tailored to your responsibilities
- **HubSpot CRM Integration**: Connect your sales pipeline with project delivery
- **Vocabulary Customization**: Use your organization's terminology throughout the platform
- **Nebula Design System**: Modern visual experience with Aurora theme, glow effects, and animations

### Who Should Use This Guide?

This guide is designed for all Constellation users, including:
- Consultants and employees tracking time and expenses
- Project managers overseeing project delivery
- Billing administrators managing invoices and reimbursements
- Executives monitoring organizational performance
- System administrators configuring platform settings

---

## Getting Started

### Creating an Account

#### Method 1: Microsoft Single Sign-On (SSO) - Production

If your organization uses Microsoft 365:

1. Navigate to the Constellation login page
2. Click **"Sign in with Microsoft"**
3. Enter your Microsoft 365 credentials
4. Grant permissions when prompted (first-time only)
5. You'll be automatically redirected to Constellation

**Benefits of Microsoft SSO:**
- No separate password to remember
- More secure authentication through Azure AD
- Automatic account provisioning
- Seamless integration with Microsoft services

#### Method 2: Email and Password - Development

For development and testing environments:

1. Navigate to the Constellation login page
2. Enter your email address
3. Enter your password
4. Click **"Sign In"**

**Note**: Development environments display "Development -" in the browser title bar. Contact your IT administrator at ITHelp@synozur.com for login credentials.

### First Login

After logging in for the first time:

1. **Review Your Profile**: Navigate to the About page to see your role and access level
2. **Explore the Dashboard**: Familiarize yourself with your personalized dashboard
3. **Check Assignments**: Review any projects you're assigned to in "My Assignments"
4. **Complete Required Training**: If prompted, review onboarding materials

### Understanding the Interface

#### Main Navigation (Left Sidebar)

The navigation menu adapts based on your role:

**For All Users:**
- **Dashboard**: Your personalized home screen with key metrics
- **My Assignments**: View your project allocations and responsibilities
- **Time Tracking**: Log hours worked on projects
- **Expenses**: Submit and track expense reports

**For Project Managers (Additional):**
- **Projects**: View and manage all projects
- **Clients**: Manage client relationships and information
- **Estimates**: Create project estimates and proposals
- **Cross-Project Resource**: View resource allocation across projects

**For Billing Administrators (Additional):**
- **Billing**: Create and manage invoices
- **Expense Approval**: Review and approve expense reports
- **Financial Reports**: Access billing and financial analytics

**For Administrators (Additional):**
- **Users**: Manage user accounts and permissions
- **Admin Settings**: Configure system settings, rates, and vocabulary
- **Scheduled Jobs**: Monitor automated processes

#### Top Bar

- **Search**: Find accessible records and navigation destinations
- **Notifications**: View alerts and updates from the notification bell
- **Theme Toggle**: Switch between light and dark mode
- **Profile Menu**: Access about, help, and logout options

---

## Dashboard Overview

The Dashboard is your central hub for tracking work and priorities.

### Dashboard Sections

#### For Employees

**Active Projects**
- Projects you're currently assigned to
- Your role and allocation percentage
- Project status and health indicators
- Quick links to time entry

**Recent Time Entries**
- Your last 10 time entries for quick reference
- Edit or delete recent entries
- Jump to full time tracking page

**Expense Reports**
- Status of submitted expense reports
- Pending approvals
- Reimbursement tracking

#### For Project Managers

**Project Portfolio**
- Overview of all active projects
- Budget utilization and health scores
- Team capacity and utilization
- Projects requiring attention

**Team Workload**
- Resource allocation across projects
- Over-allocated team members
- Available capacity

#### For Executives

**Organization Metrics**
- Revenue and profitability trends
- Project pipeline and forecast
- Resource utilization
- Client portfolio health

---

## Core Features

### 1. Project Management

**Project Structure:**
- **Stages**: Major phases of work (e.g., Discovery, Design, Development, Deployment)
- **Epics**: Large bodies of work within a stage
- **Activities**: Specific tasks or deliverables
- **Assignments**: Team member allocations with hours and rates

**Key Capabilities:**
- Create projects from estimates or from scratch
- Define project timeline with start/end dates
- Set up custom project stages and milestones
- Allocate team members with specific roles
- Track budget vs. actuals in real-time
- Upload SOWs, change orders, and project documents

### 2. Time Tracking

**Logging Time:**
- Select project, stage, epic, and activity
- Enter hours worked
- Add descriptions of work performed
- Mark time as billable or non-billable
- Submit for approval (if required)

**Time Entry Views:**
- **Daily View**: Quick entry for today's work
- **Weekly View**: Grid view for bulk time entry across the week
- **Calendar View**: Visual calendar with drag-and-drop (coming soon)

**Approval Workflow:**
- Project Managers review and approve time entries
- Approved time becomes available for invoicing
- Rejected time requires correction and resubmission

### 3. Expense Management

**Submitting Expenses:**
1. Navigate to Expenses page
2. Click "New Expense Report"
3. Select project and expense type
4. Enter amount and description
5. Upload receipt image
6. Mark as billable or non-billable
7. Submit for approval

**Expense Categories:**
- Travel (airfare, mileage, rental car, parking)
- Meals & Entertainment
- Lodging
- Materials & Supplies
- Software & Subscriptions
- Other (with description)

**Approval Workflow:**
- Project Manager approval (first level)
- Executive approval for expenses over $500
- Approved expenses move to reimbursement processing
- Monthly reimbursement batches via ACH or check

### 3.5 Vendor Invoices (Accounts Payable)

Constellation can ingest inbound invoices from subcontractors — for services (time billed) and reimbursable expenses — and reconcile them against the time entries and expenses you already have on file. Once approved and posted, the actual amount paid to a contractor flows into project margin reports in place of the rate-card cost estimate.

**Who can use it.** PMs, billing admins, and admins can upload and review. Only billing admins and admins can approve, post, mark paid, or void.

**Uploading a vendor invoice:**

1. Go to **Financial → Accounts Payable → Vendor Invoices** in the sidebar.
2. Click **Upload Invoice** and drop a PDF or image (PNG, JPG, HEIC).
3. Optionally pick the vendor from the dropdown — if you skip it, Constellation tries to detect from the document; if it can't, a stub vendor record is created that you can promote later.
4. The system extracts header fields (vendor name, invoice number, date, total, currency) and line items (services or expenses with kind, period, quantity, rate, amount) using AI vision and shows the result under **Needs Review**.

> **PDF note (v1):** PDFs currently land in *Draft* status with no extracted lines — enter the line items by hand from the **Vendor Invoice Detail** screen. Image uploads (PNG / JPG / HEIC) are fully auto-extracted.

**Reviewing & reconciling:**

Open any invoice from the inbox to see the **split-pane reviewer screen**: the source document on the left, the extracted header plus each line on the right.

For each `service` or `expense` line Constellation searches for likely source rows it can tie back to:

- **Service lines** match against time entries logged by that vendor inside the line's date range, comparing hours and cost rate.
- **Expense lines** match against logged expenses by category, date, and amount.

Lines display one of five reconcile states:

| State | Meaning |
|---|---|
| `Matched` | Auto- or manually matched within tolerance |
| `Partial` | Some quantity matched; remainder unmatched |
| `Variance` | Matched, but rate or amount differs from what was logged |
| `Unmatched` | No candidate found |
| `Overridden` | Reviewer accepted the line without a source match |

Suggested matches are listed underneath each unreconciled line with a confidence score. Click **Match** to accept one, **Unlink** to remove an accepted match, or **Override — post without source match** if the vendor's line legitimately has no logged source (e.g., a fee that wasn't tracked in time entries).

**The Approve → Post → Mark Paid chain:**

1. **Approve** is enabled once every service/expense line is reconciled or overridden, and each line has a project assigned. Approval just confirms the invoice — no cost has been posted yet.
2. **Post to Project Cost** writes a `project_cost_postings` row per line and back-fills `actualCostAmount` on every matched time entry and expense, so margin reports immediately reflect what you actually owe the contractor. This is the step that affects profit.
3. **Mark Paid** records the payment with an optional reference (ACH #, check #, etc.) — note that this does not initiate a real ACH or check disbursement, only records the bookkeeping fact.

**Void.** Available at any time before Paid. Voiding reverses the postings (re-clears `vendorInvoiceLineId` / `actualCostAmount` on every matched row) and requires a reason. Once an invoice is Paid, you must issue a credit memo instead.

**Profit impact.** Project Variance, Portfolio Financials, the per-project margin tile, and the weekly digest all read `actualCostAmount` first and fall back to the rate-card estimate only when no contractor invoice has been posted against the row. The **Actual Cost** tile on Financial Reports notes when actuals are in play.

**My Vendor Invoices.** Vendors (contractor users) get a read-only inbox of invoices billed to them at **My Workspace → Tracking → My Vendor Invoices**: status, source document link, line items, and a timeline of when each invoice was reviewed, approved, posted, and paid. Disputes go to the AP team via email — there's no in-app dispute form in v1.

### 4. Resource Allocation

**My Assignments Page:**
- View all your project assignments
- See role, allocation percentage, and hours
- Update assignment status (open → in progress → completed)
- Track hours logged vs. allocated hours
- View assignment timeline and dates

**For Project Managers:**
- Assign team members to projects
- Define roles, responsibilities, and allocation
- Set billing rates and pricing mode
- Manage assignment dates and capacity
- View cross-project resource utilization

### 5. Invoicing & Billing

**Creating Invoices (Billing Administrators):**
1. Navigate to Billing page
2. Select time period and projects
3. Review unbilled time entries and expenses
4. Create invoice batch
5. Preview invoice details
6. Generate PDF for client delivery
7. Export to QuickBooks Online (if configured)

**Invoice Components:**
- Billable time entries grouped by role or activity
- Billable expenses with receipts
- Fixed-fee line items for milestone billing
- Discounts and adjustments
- Payment terms and due dates

### 6. Program Estimates

Program Estimates are a specialized estimate type designed for large, multi-phase engagements that span multiple workstreams or delivery tracks.

**Creating a Program Estimate:**
1. Navigate to the Estimates page
2. Click **New Estimate**
3. Select **Program** as the estimate type
4. Enter program details (name, client, description)
5. Define staffing blocks with roles, hours, and rates
6. Use the PM Wizard to auto-generate project structure

**Estimate Types:**
Constellation supports four estimate types:
- **T&M (Time & Materials)**: Billed based on actual hours worked at agreed rates
- **Fixed Price**: Billed against defined milestones and deliverables
- **Retainer**: Ongoing monthly engagement with reserved capacity
- **Program**: Large-scale engagements with multiple phases, staffing blocks, and Gantt visualization

**Program Estimate Features:**
- **Staffing Blocks**: Define resource allocation blocks with specific roles, team members, start/end dates, and hours per block
- **Gantt View**: Visual timeline showing all staffing blocks across the program duration with drag-and-drop scheduling
- **PM Wizard**: Automated project setup wizard that converts a program estimate into a fully configured project with stages, epics, and assignments
- **Phase Management**: Organize work into distinct phases with separate budgets and timelines
- **Block Editing**: Add, modify, or remove staffing blocks with real-time total recalculation

**Converting a Program Estimate to a Project:**
1. Open the program estimate
2. Click **Convert to Project** or use the **PM Wizard**
3. The wizard creates project stages from estimate phases
4. Staffing blocks become resource assignments
5. Budget and rate information carries over automatically

### 7. Estimate Sharing

You can share estimates with other users to give them read-only access. This is useful for letting stakeholders review an estimate without granting them full project access.

**Sharing an Estimate:**
1. Open the estimate you want to share
2. Click the **Share** button in the toolbar
3. Search for and select the user you want to share with
4. The user will now see the estimate in their estimates list with a "Shared" badge

**What Shared Viewers Can See:**
- All line items, phases, and structure of the estimate
- Gantt timeline view (for program estimates)
- Total hours and billing amounts

**What Shared Viewers Cannot See:**
- Cost rates and total cost
- Margin and margin percentage
- Shared viewers cannot edit the estimate

**Important:** If a shared user already has a higher-level role (admin, billing admin, PM, or portfolio manager), their existing permissions are preserved — sharing does not restrict their access.

**Revoking Access:**
1. Open the estimate
2. Click the **Share** button
3. Find the user in the current shares list
4. Click **Revoke** to remove their access

Only admins, billing admins, PMs, and portfolio managers can share or revoke estimate access.

### 8. Invoice Report & Financial Analytics

The Invoice Report provides a comprehensive view of all finalized invoices with powerful filtering and comparison tools.

**Accessing the Invoice Report:**
1. Navigate to Financial Reports from the sidebar
2. The Invoice Report page opens with the current year's data by default

**Report Tab Features:**
- **Date Filtering**: Set custom start and end dates to view invoices for any period
- **Quick Date Buttons**: Use "Prior Year" to instantly view last year's invoices, or "Current Year" to reset to the current year
- **Client Filter**: Filter invoices by a specific client to focus on individual client portfolios
- **Invoice Type Filter**: Filter by Services, Expenses, or All Types
- **Subtotal Grouping**: Group subtotals by Month or Quarter for period-level summaries
- **Invoice Links**: Click any invoice number to jump directly to the full invoice batch detail
- **Excel Export**: Download the full report as an Excel spreadsheet

**Year-over-Year Comparison Tab:**
The YoY Comparison view lets you compare financial performance between the prior year and current year side by side.
- **Quarter Selection**: Check or uncheck Q1 through Q4 to compare specific quarters
- **Comparison Cards**: At-a-glance metrics showing Total Invoiced, Pre-Tax Amount, Amount Paid, and Outstanding for both years with variance indicators
- **Quarter-over-Quarter Table**: Detailed breakdown by quarter showing invoice counts, totals, and paid amounts with dollar and percentage variance
- **Year-over-Year Summary**: Full-year totals for all financial metrics (Invoice Count, Pre-Tax Amount, Tax, Total Invoiced, Amount Paid, Outstanding)
- **Variance Indicators**: Green arrows for growth, red arrows for decline, with both dollar amounts and percentages
- **Export**: Download the comparison data as an Excel file

---

## Project Governance (RAIDD)

The RAIDD Log provides a structured way to track and manage Risks, Action Items, Issues, Dependencies, and Decisions within each project. It improves governance, accountability, and visibility into items that can impact project delivery.

### Accessing the RAIDD Log

1. Navigate to any project detail page
2. Click the **RAIDD** tab
3. The RAIDD register shows all entries for that project

### Entry Types

| Type | Purpose | Example |
|------|---------|---------|
| **Risk** | Potential future problems | "Key developer may leave mid-project" |
| **Issue** | Current problems needing resolution | "API integration failing in staging environment" |
| **Action Item** | Tasks that need to be completed | "Schedule stakeholder review meeting" |
| **Dependency** | External dependencies the project relies on | "Waiting on client to provide access credentials" |
| **Decision** | Important decisions that have been made | "Decided to use Azure over AWS for hosting" |

### Creating a RAIDD Entry

1. Click **Add Entry** on the RAIDD tab
2. Select the entry **Type** (Risk, Issue, Action Item, Dependency, or Decision)
3. Enter a **Title** and optional **Description**
4. Set **Priority** (Critical, High, Medium, Low)
5. For risks: set **Impact** and **Likelihood** levels
6. Assign an **Owner** and optionally an **Assignee**
7. Set a **Due Date** if applicable
8. Add a **Category** for organization
9. For risks: add a **Mitigation Plan**
10. Click **Save**

### Managing RAIDD Entries

**Filtering & Sorting:**
- Filter by type, status, priority, owner, or due date
- Sort columns to find specific entries quickly
- Overdue action items are highlighted in red

**Status Workflow:**
- **Open** → **In Progress** → **Mitigated/Resolved/Closed**
- Items can also be **Deferred** or **Superseded**
- Decisions become locked (immutable) once their status changes from Open
- Risks can be converted to Issues while preserving lineage

**Exporting:**
- Click the **Export** button to download the RAIDD log as an Excel spreadsheet
- Export respects your current filters

### Governance Rules

- **Decisions** are immutable once they move past the "Open" status — this preserves the integrity of the decision record
- **Risks** can be converted to **Issues** when they materialize, maintaining a link to the original risk entry
- **Action Items** support parent entry references for traceability

---

## Deliverable Tracking

The Deliverables tab provides a structured way to track project deliverables from inception through client acceptance. Each deliverable is assigned an owner and follows a clear status workflow, giving the team and stakeholders visibility into what has been promised, what is in progress, and what has been accepted.

### Accessing Deliverables

1. Navigate to any project detail page
2. Click the **Deliverables** tab
3. The deliverables table shows all tracked items for that project

### Creating a Deliverable

1. Click **Add Deliverable** on the Deliverables tab
2. Enter a **Name** (required) and optional **Description**
3. Select an **Owner** (required) — the team member responsible for delivering this item
4. Optionally link to an **Epic** or **Stage** for traceability
5. Set a **Target Date** for when the deliverable is expected to be complete
6. Click **Save**

### Status Workflow

Each deliverable moves through a defined lifecycle:

| Status | Meaning |
|--------|---------|
| **Not Started** | Deliverable has been identified but work has not begun |
| **In Progress** | Active work is underway |
| **In Review** | Work is complete and under review or awaiting approval |
| **Accepted** | Client or stakeholder has formally accepted the deliverable |
| **Rejected** | Deliverable was reviewed and sent back for rework |

Status changes are automatically recorded in the deliverable's history, creating an audit trail of when each transition happened and who made the change.

### Viewing Status History

1. Click the history icon on any deliverable row
2. A dialog shows every status change with timestamps, the previous and new status, and the person who made the change
3. Use this to understand the timeline and any rework cycles

### AI-Powered Extraction from Narratives

If you have a project proposal, SOW, or scope document, Constellation can use AI to identify candidate deliverables automatically:

1. Click **Extract from Narrative** on the Deliverables tab
2. Paste the relevant text from your proposal or SOW into the text area
3. Click **Extract** — the AI will analyze the text and return a list of candidate deliverables
4. Review the candidates, check the ones you want to add, and assign an owner to each
5. Click **Add Selected** to create them all at once

This saves time when onboarding new projects with lengthy scope documents. Existing deliverables are automatically filtered out to prevent duplicates.

### Deliverables in Status Reports

Deliverables are automatically included in both AI-generated status reports and PowerPoint status report slides. The AI summarizes deliverable progress alongside milestones, time entries, expenses, and RAIDD items, giving stakeholders a complete picture of project health.

---

## AI-Powered Status Reports

Constellation can generate AI-powered status reports for any project, summarizing recent activity and governance items into a professional narrative.

### Generating a Status Report

1. Navigate to the project detail page
2. Click the **Generate Status Report** button
3. Select the reporting period (weekly or monthly)
4. Choose a summary style:
   - **Executive Brief** — High-level summary for leadership
   - **Detailed Update** — Comprehensive activity breakdown
   - **Client-Facing** — Polished report suitable for client communication
5. Click **Generate** to create the AI-powered report

### What's Included in the Report

The AI analyzes and summarizes:
- **Time entries** — Hours logged by team members and roles
- **Expenses** — Costs incurred during the period
- **Assignment status** — Team member allocations and progress
- **Milestone progress** — Payment milestones and deliverable status
- **Deliverables** — Current status of all tracked deliverables, including owner, target dates, and acceptance status
- **RAIDD items** — Open risks, issues, action items, dependencies, and recent decisions
  - Critical and overdue items are highlighted
  - RAIDD counts appear in the metadata bar above the report

### Using the Report

- **Copy** the report to clipboard for pasting into emails, Teams messages, or documents
- **Download** as formatted text
- Edit the text before sharing — AI output is a starting point you can refine

### Saved Status Reports

Starting in version 1.7, every generated status report (text and PPTX) is automatically saved to the database. You can access saved reports from the **Status Reports** tab on the project detail page.

**Viewing Saved Reports:**
1. Navigate to the project detail page
2. Click the **Status Reports** tab
3. The table shows all saved reports with title, type (text/PPTX), style, period, status, who generated it, and when

**Managing Reports:**
- **View**: Click the menu on any text report and select "View Report" to see the full content in a dialog
- **Finalize**: Draft reports can be marked as "Final" to indicate they've been reviewed and approved for sharing
- **Delete**: Remove reports you no longer need

**Report Types:**
- **Text**: Markdown-formatted AI narrative saved when you generate a status report from the Overview tab
- **PPTX**: Saved when you export a PowerPoint status report — the AI-generated content is stored alongside the record

Reports are scoped to your project and tenant, so you'll only see reports generated for projects you have access to.

---

## Constellation Copilot Agent

Constellation includes a Copilot Agent that lets you query your project data conversationally through Microsoft Teams or Microsoft 365 Copilot. Instead of navigating to different pages, you can simply ask questions in natural language.

### What You Can Ask

The Copilot Agent can answer questions about:
- **Your work**: assignments, time entries, expenses, and reimbursements
- **Projects**: status, budget, milestones, deliverables, and RAIDD items
- **Estimates**: summaries, line item breakdowns, hours, and margins
- **Portfolio**: cross-project RAIDD, timeline, and resource views
- **Financials**: invoices, aggregates by month/quarter/client
- **CRM**: HubSpot deals and linked projects
- **Status reports**: saved report history for any project

### How It Works

The agent uses a Power Platform Custom Connector to call Constellation's MCP server endpoints on your behalf. Your identity flows through from Teams/Copilot to Constellation, so you only see data you're authorized to access based on your role and tenant.

### Getting Started

1. Look for **Constellation Assistant** in your Teams app catalog or Microsoft 365 Copilot
2. Add it to a chat or channel
3. Start with a question like "Who am I in Constellation?" or "What are my assignments this week?"

### Example Queries

- "What are my assignments this week?"
- "Show me all at-risk projects"
- "What are the open risks across the portfolio?"
- "Show me invoice totals by quarter for this year"
- "What's the margin on the Contoso estimate?"
- "How much have I spent on travel this year?"
- "Give me a status report summary for project X"

**Note:** The Copilot Agent provides read-only access. To create, edit, or approve records, use the Constellation web application.

---

## Microsoft Teams Custom Tab

Starting in version 1.8, Constellation projects can be embedded directly as **Microsoft Teams tabs**, providing in-context project access without leaving Teams.

### Adding a Constellation Tab

1. In your Teams channel, click the **+** button to add a tab
2. Search for **Constellation** in the app catalog
3. Select the project you want to display
4. The project detail page appears as a tab in your channel

### Teams Tab Experience

When viewing Constellation inside Teams:
- The interface is **chromeless** — no sidebar or top navigation, just the project content
- All project tabs are available: Overview, Contracts, Delivery, Time, Invoices, RAIDD, Deliverables, Status Reports, and Analytics
- The view is **read-only** — you can browse all project data but mutating actions (uploading SOWs, editing milestones, changing assignments, etc.) are hidden
- To make changes, click the link to open the full Constellation web app

### Authentication

The Teams tab uses your Microsoft identity for single sign-on. The first time you access the tab, you may see a sign-in prompt — click the sign-in button and authenticate with your Microsoft 365 credentials. After that, your session persists.

---

## Teams Channel Provisioning

### Creating a Team

You can create a Microsoft Team directly from Constellation:

1. Navigate to a **Project**, **Estimate**, or **Client** detail page
2. Look for the **"Create Team"** or **"Create Channel"** button in the Microsoft Teams section
3. Enter a team name — Constellation checks for duplicate names and will warn you if the name is already taken
4. Click **Create** — the system automatically sets you as the team owner and provisions the team in the background

**Important notes:**
- Teams provisioning is blocked if the project spans multiple Azure AD tenants — all team members must belong to the same tenant
- The team owner is automatically set to your Microsoft identity (resolved from your login email)
- Team creation happens asynchronously — the UI will show progress while Microsoft provisions the team

### Creating Channels

After a team exists, you can add channels for specific projects or workstreams from the same provisioning UI. Channels appear in the team's channel list in Microsoft Teams.

---

## Executive Narrative Reporting

### What Are Executive Narratives?

Executive narratives are AI-generated leadership summaries that distill project activity — time entries, milestones, RAIDD items, and financial data — into concise, polished summaries suitable for stakeholders and executives.

### Generating a Narrative

1. Navigate to the **Reports** page
2. Select the **Executive Narratives** tab
3. Choose the project(s) and date range
4. Click **Generate Narrative** — the AI produces a structured summary
5. Review the generated narrative and edit if needed

### Saving & Exporting

- **Save** narratives for future reference from the Executive Narratives tab
- **Export as PowerPoint** — download a branded PPTX slide deck with your narrative content
- Previously saved narratives can be viewed, re-exported, or deleted from the saved narratives list

### Revenue in Narratives

Revenue figures in executive narratives include only **time** and **milestone** invoice line types. Expense reimbursements, sales tax, discounts, and no-charge lines are excluded to reflect true consulting revenue.

---

## Page Analytics

### Overview

Page Analytics tracks visits to Constellation's public-facing pages (home, login, signup) and provides platform administrators with visibility into traffic patterns.

### Viewing Analytics

1. Navigate to **System Settings** (platform admin access required)
2. Select the **Page Analytics** tab
3. View page visits and unique sessions by page
4. Use the date range filter to narrow down the time period

Analytics data is session-based — unique visitors are identified by session rather than by user account, since tracking occurs on public (unauthenticated) pages.

---

## Navigation

### Sidebar Organization

The sidebar navigation is organized into collapsible sections with sub-group labels for easier browsing:

**My Workspace** — your personal work area:
- *Daily Work*: My Dashboard, Assignments, My Projects
- *Time & Expenses*: Timesheets, Expenses, Expense Reports
- *Tracking*: My Reimbursements, My RAIDD

**Portfolio** — cross-project views (PMs, Portfolio Managers, Admins):
- Dashboard, Timeline, RAIDD, Reports, Projects, Clients, Resource Management, Estimates, Deals

**Financial** — billing and expense management:
- Billing, Invoice Report, Client Revenue
- *Expenses*: Expense Management, Expense Approval, Reimbursement Batches
- *Rates*: Rate Management

**Administration** — system configuration (Admins):
- *Users & Organization*: User Management, Organization Settings, System Settings
- *System Tools*: Scheduled Jobs, File Repository, SharePoint Diagnostics, Vocabulary Catalog
- *AI Configuration*: AI Grounding, AI Settings

**Platform** — multi-tenant management (Platform Admins):
- *Tenant Management*: Tenants, Service Plans, Platform Users
- *Reference Data*: Airport Codes, OCONUS Rates, Platform AI Grounding

Each section shows or hides based on your role — you'll only see menu items you have access to.

---

## Portfolio Management

### Portfolio Timeline

The Portfolio Timeline page (`/portfolio/timeline`) provides a cross-project Gantt-style view of all active project schedules, helping you visualize overlapping timelines and resource demands.

### Portfolio RAIDD Dashboard

The Portfolio RAIDD page (`/portfolio/raidd`) provides a cross-project view of all RAIDD entries across your active projects. This is available to administrators, project managers, and executives.

**Summary Cards:**
- Open Risks, Open Issues, Action Items, and Dependencies at a glance
- Critical and High priority item counts
- Overdue action items count
- Items closed this month
- Number of projects with RAIDD entries

**Filtering & Grouping:**
- **Status filter** — Show Open, In Progress, Closed, or All entries
- **Type filter** — Focus on just Risks, Issues, Action Items, Dependencies, or Decisions
- **Priority filter** — View only Critical, High, Medium, or Low items
- **Project filter** — Focus on a single project's entries
- **Group By** — Organize the table by Project, Type, Priority, or Status with count headers

**Exporting:**
- Click **Export** to download filtered entries as an Excel spreadsheet for stakeholder reporting or offline analysis

**Navigation:**
- Click any project name in the table to navigate directly to that project's RAIDD tab for detailed management

---

### 9. Client Management

**Client Records:**
- Basic information (name, address, contacts)
- Custom vocabulary overrides
- Project history and portfolio
- Billing settings and payment terms
- Associated Microsoft Teams (if configured)

**Vocabulary Customization:**
- Override system terminology per client
- Example: Change "Epic" to "Work Package"
- Cascades to all client projects automatically
- Maintains consistency in client communications

---

## User Roles

Constellation uses a six-tier role hierarchy. Each role inherits lower-tier capabilities and adds new permissions.

### Employee (Tier 1)
**Can:**
- Track time on assigned projects
- Submit expense reports
- View own assignments
- Access personal dashboard

**Cannot:**
- Create projects or clients
- Approve expenses
- Generate invoices
- Manage system settings

**Typical Users:** Consultants, Analysts, Developers

### Project Manager (Tier 2)
**Everything Employee can do, PLUS:**
- Create and manage clients
- Build detailed estimates
- Create and configure projects
- Allocate team resources
- Manage project budgets
- Upload project documents

**Typical Users:** Project Managers, Delivery Leads

### Portfolio Manager (Tier 3)
**Everything Project Manager can do, PLUS:**
- View all projects across the portfolio
- Access Portfolio Timeline and Portfolio RAIDD dashboards
- Monitor cross-project resource allocation
- View financial summaries and project health metrics
- Generate portfolio-level status reports

**Cannot:**
- Create or manage invoices
- Approve expense reports
- Manage billing rates or system settings
- Administer user accounts

**Typical Users:** Program Managers, Portfolio Directors, Delivery Managers

### Billing Administrator (Tier 4)
**Everything Employee can do, PLUS:**
- Create and manage invoices
- Process reimbursement batches
- Approve expense reports
- Manage billing rates
- Export financial data

**Typical Users:** Finance Team, Accounting

### Executive (Tier 5)
**Everything Employee can do, PLUS:**
- Approve high-value expenses ($500+)
- View organization-wide reports
- Access cross-project analytics
- Monitor resource utilization
- View profitability by client/project

**Typical Users:** C-Level, Directors, VP

### Administrator (Tier 6)
**Everything, including:**
- Manage user accounts
- Configure system settings
- Set up vocabulary defaults
- Configure Microsoft 365 integration
- Manage SharePoint containers
- Access scheduled jobs monitoring
- Platform administration

**Typical Users:** IT Administrators, System Admins

---

## Common Workflows

### End-to-End Project Workflow

**1. Estimation Phase (PM)**
- Create client record
- Build detailed estimate with phases, roles, and hours
- Define assumptions and exclusions
- Generate estimate PDF for proposal
- Convert approved estimate to project

**2. Project Setup (PM)**
- Configure project stages and milestones
- Set up epics and activities
- Allocate team members with roles
- Define billing rates and pricing
- Upload SOW and contract documents
- (Optional) Create Microsoft Team and Planner

**3. Execution (All Team)**
- Team members log time daily or weekly
- Submit expenses with receipts
- Update assignment status
- PM monitors budget vs. actuals
- PM reviews and approves time/expenses

**4. Billing (Billing Admin)**
- Review unbilled time and expenses
- Create invoice batch
- Generate invoice PDFs
- Export to QuickBooks (if configured)
- Send invoices to clients
- Track payment status

**5. Project Close (PM)**
- Complete final time and expense entries
- Generate final invoices
- Archive project documents
- Mark project as closed
- Conduct lessons learned review

### Weekly Time Entry Workflow

**Employee Process:**
1. **Monday Morning**: Review assignments for the week
2. **Daily**: Log time at end of each day (or use timer)
3. **Friday EOD**: Review and submit all time for the week
4. **Following Week**: Address any PM feedback or rejections

**PM Review:**
1. **Monday**: Review team's submitted time from previous week
2. **Review Each Entry**: Verify project, role, and hours are accurate
3. **Approve or Reject**: Provide feedback on rejections
4. **Escalate Issues**: Contact team members if clarification needed

### Expense Reimbursement Workflow

**1. Employee Submission**
- Submit expenses within 30 days of incurrence
- Upload clear receipt images
- Categorize expenses correctly
- Mark as billable or non-billable
- Add detailed descriptions

**2. PM Approval**
- Review expense amount and category
- Verify receipt is clear and complete
- Confirm project allocation is correct
- Approve or reject with comments

**3. Executive Approval (if >$500)**
- Review high-value expenses
- Verify business justification
- Approve or escalate

**4. Reimbursement Processing**
- Billing Admin creates monthly reimbursement batch
- Export to accounting system
- Process ACH payments
- Update reimbursement status

---

## Microsoft 365 Integration

### Overview

Constellation integrates seamlessly with your Microsoft 365 environment to enhance collaboration and reduce duplicate data entry.

### Features

**Azure AD Authentication (SSO)**
- Single sign-on with Microsoft credentials
- Automatic user provisioning
- Role mapping from Azure AD groups (configurable)

**Microsoft Teams Integration**
- Automatic Team creation for new clients
- Dedicated channels for each project
- Team member management based on assignments
- SharePoint site provisioned with Team

**Microsoft Planner Integration**
- Automatic Planner plan creation per project
- Tasks created from project assignments
- Bidirectional sync (coming soon)
- Stage-based buckets for organization
- Assignment status synchronization

**SharePoint Embedded Document Storage**
- Enterprise-grade document storage powered by SharePoint Embedded (SPE)
- Per-tenant isolated containers with Azure AD scoping
- Project document repository for SOW, contracts, receipts, and invoices
- Smart storage layer automatically directs files to SPE or Object Storage based on tenant configuration
- Intelligent document type inference from folder paths (e.g., receipts, invoices, contracts)
- File Repository page with metadata panel, statistics dashboard, and document type breakdown
- Direct file downloads via Microsoft Graph API for reliable receipt and invoice retrieval
- File reorganization tools for organizing documents into proper folder structures
- Container management interface for administrators
- Metadata tagging for easy retrieval and version control

### Enabling M365 Integration

**For Administrators:**
1. Navigate to Admin Settings → Microsoft 365
2. Configure Azure AD app registration
3. Set Graph API permissions
4. Enable desired integration features
5. Test connection with sample project

**For Project Managers:**
1. When creating a project, check "Create Microsoft Team"
2. Select "Create Planner" for task management
3. Enable "Auto-sync assignments to Planner"
4. Team and Planner are created automatically

### Troubleshooting M365 Integration

**Issue**: Microsoft SSO not working
- Verify Azure AD app registration is complete
- Check that tenant admin has granted consent
- Ensure user has active Microsoft 365 license
- Try clearing browser cache and cookies

**Issue**: Planner sync not working
- Verify Outlook is connected first (prerequisite)
- Check that Graph API permissions include Tasks.ReadWrite
- Ensure project has "Sync Enabled" toggled on
- Review scheduled jobs log for error messages

---

## HubSpot CRM Integration

### Overview

Constellation integrates with HubSpot CRM to bridge the gap between sales pipeline and project delivery. This integration allows you to view CRM deals, import contacts, and link deals to Constellation projects.

### CRM Deals Page

The CRM Deals page (`/crm/deals`) provides a unified view of your HubSpot pipeline within Constellation.

**Accessing CRM Deals:**
1. Navigate to **CRM Deals** from the sidebar (available to Project Managers, Executives, and Administrators)
2. View all active deals from your HubSpot pipeline
3. Filter deals by stage, owner, or amount

**Deal Information Displayed:**
- Deal name and pipeline stage
- Deal amount and close date
- Associated contacts and company
- Deal owner and last activity date
- Link to the full deal in HubSpot

### Contact Import

Import HubSpot contacts as Constellation client contacts to avoid duplicate data entry.

**Importing Contacts:**
1. Open a deal on the CRM Deals page
2. Click **Import Contacts** to pull associated contacts from HubSpot
3. Review and confirm the contact details
4. Contacts are added to the linked Constellation client record

### Deal-to-Project Linking

Link HubSpot deals to Constellation projects for end-to-end visibility from sales to delivery.

**Linking a Deal:**
1. Navigate to CRM Deals
2. Select a deal from the list
3. Click **Link to Project** and choose an existing Constellation project (or create a new one)
4. Once linked, the project detail page shows the associated deal information
5. Deal stage changes in HubSpot are reflected in Constellation

### Configuration

**For Administrators:**
1. Navigate to **Admin Settings → Integrations**
2. Enter your HubSpot API key or connect via OAuth
3. Configure sync frequency and field mappings
4. Test the connection with a sample deal pull
5. Enable the CRM Deals sidebar item for appropriate roles

---

## QuickBooks Online Integration

### Overview

Constellation connects to QuickBooks Online (QBO) so your accounting stays in sync without manual re-keying. The integration is two-way and transaction-level: Constellation pushes invoices, contractor/vendor bills, and payroll accounting into QuickBooks, pulls payment status back, and surfaces core financial reports inside the app. Each tenant connects its own QuickBooks company; Synozur administrators do not see your books.

Set up and most actions require **Administrator** or **Billing Admin** access; payroll posting and reports are also available to **Executives**.

### Connecting QuickBooks

1. Go to **Organization Settings → Integrations → QuickBooks Online**.
2. Click **Connect to QuickBooks** and sign in to your QuickBooks company. (Toggle **Sandbox** first if you are connecting to a QuickBooks test company.)
3. After connecting, turn on **Enable QuickBooks Sync**, then choose the default **Item** used for invoice lines and the default **expense account** used for vendor/contractor bill lines.
4. Under **Customer Mappings**, link your Constellation clients to QuickBooks customers (or let Constellation create them on first push).

### Invoicing (Accounts Receivable)

Push a finalized invoice batch to QuickBooks as a real Invoice — taxes, currency, and any billed-amount adjustments carry over. Constellation records the QuickBooks invoice number and pulls **payment status** back automatically, so paid invoices update in Constellation without manual marking. Use **Cancel & Reissue** on a batch to void the QuickBooks invoice and unlock the batch for correction. The legacy CSV export remains available as a fallback.

### Contractor & Vendor Bills (Accounts Payable)

Approved vendor and contractor invoices push to QuickBooks as **Bills**, matching or creating the vendor automatically. If a bill needs correcting, cancel it to remove it from QuickBooks and re-push.

### Payroll GL Posting

When a payroll run is **finalized**, post its accounting impact to QuickBooks as a single balanced **Journal Entry** — open the run and click **Post GL to QuickBooks**. The journal uses your existing payroll GL accounts and category mappings (the same ones behind the GL CSV export): wages and employer taxes as debits; taxes withheld, deductions, garnishments, and net-pay clearing as credits.

- **Account matching:** Constellation matches each payroll GL account to a QuickBooks account by **account number**. If any account isn't found, the push tells you exactly which numbers to align in QuickBooks, then retry.
- **One per run:** each run posts a single journal entry. To correct one, click **Remove QBO Journal** — this deletes it in QuickBooks and unlocks the run so you can re-post.
- Constellation's payroll engine still owns all computation, tax forms, and direct-deposit files; QuickBooks is the GL book of record only.

### Financial Reports

The QuickBooks card on **Organization Settings** can pull live, read-only reports straight from QuickBooks Online so you don't have to switch apps:

- **A/R Aging Summary** — outstanding customer balances by age.
- **A/P Aging Summary** — what you owe vendors by age.
- **Profit & Loss** — choose a start and end date.

Pick a report, set a date range if applicable, and click **Run report**.

### Ask Constellation (Finance Q&A)

If your organization is connected to QuickBooks and you are an Administrator, Billing Admin, or Executive, the built-in help assistant can answer live finance questions in plain language — for example:

- "Which invoices are overdue?"
- "What's our A/R aging look like?"
- "Show me this quarter's profit and loss."

Open it from the **Ask Constellation** button in the top header (or the floating Help button), and type your question. The assistant reads aging, profit & loss, open invoices, and open bills directly from QuickBooks. It is **read-only** — it never changes anything in QuickBooks; creating or editing invoices, bills, and payroll is always done through Constellation's own screens.

---

## Settings & Preferences

### User Profile Settings

**Personal Information:**
- Name and email address
- Phone number
- Job title and department
- Time zone preference

**Notification Preferences (Coming Soon):**
- Email notification settings
- In-app notification preferences
- Digest frequency (daily, weekly)
- Notification types to receive

**Display Preferences:**
- Theme (light/dark mode)
- Language preference
- Date and time format
- Default dashboard view

### Organization Settings (Administrators)

**Vocabulary Configuration:**
- Set organization-wide terminology
- Define custom labels for all modules
- Configure industry-specific terminology
- Preview vocabulary changes before applying

**Billing Rates:**
- Standard rates by role
- Client-specific rate overrides
- Project-specific rate overrides
- Effective date management
- Rate history and auditing

**System Settings:**
- Company name and branding
- Fiscal year configuration
- Expense approval thresholds
- Time entry requirements
- Invoice numbering format

---

## Tips & Best Practices

### For All Users

**Time Entry Best Practices:**
- Log time daily for accuracy (don't wait until Friday!)
- Provide detailed descriptions of work performed
- Use consistent activity names for better reporting
- Review time entries before submitting
- Keep track of non-billable admin time

**Expense Management Tips:**
- Take clear photos of receipts immediately
- Submit expenses within 30 days
- Categorize expenses accurately
- Include project codes for billable expenses
- Save digital copies of all receipts

**Communication:**
- Use Microsoft Teams for project collaboration
- Tag team members in Planner tasks
- Update assignment status regularly
- Notify PM of any blockers or issues early
- Participate in project retrospectives

### For Project Managers

**Project Setup:**
- Define clear stages and milestones upfront
- Assign team members with realistic allocations
- Set up vocabulary at the client level for consistency
- Configure Microsoft Teams integration early
- Upload SOW and contract documents immediately

**Resource Management:**
- Monitor team capacity and utilization weekly
- Avoid over-allocating team members (>100%)
- Balance workload across the team
- Identify and address resource conflicts early
- Use cross-project resource view regularly

**Budget Monitoring:**
- Review budget vs. actuals weekly
- Address variances promptly
- Communicate budget concerns to stakeholders early
- Track change orders separately
- Use estimate accuracy to improve future estimates

**Time & Expense Approval:**
- Review and approve time weekly (don't let it pile up)
- Provide constructive feedback on rejections
- Follow up on missing time entries
- Spot check billable vs. non-billable classifications
- Address expense issues within 48 hours

### For Billing Administrators

**Invoice Generation:**
- Review unbilled time/expenses before creating batches
- Verify billing rates are correct
- Check for client-specific billing requirements
- Preview invoices before finalizing
- Export to QBO immediately after creation

**Month-End Close:**
- Generate all invoices by the 5th of the month
- Process reimbursement batches by the 15th
- Reconcile payments received
- Archive invoice PDFs
- Run financial reports for leadership

### For Administrators

**System Maintenance:**
- Review scheduled jobs daily
- Monitor system performance
- Keep vocabulary definitions current
- Audit user permissions quarterly
- Update rate tables as needed

**User Management:**
- Provision new users within 24 hours of request
- Assign appropriate roles based on responsibilities
- Disable accounts promptly when employees leave
- Review user activity logs for security
- Provide onboarding training for new users

**Data Quality:**
- Archive completed projects regularly
- Clean up test data
- Verify client information is current
- Audit billing rates for accuracy
- Remove duplicate records

---

## Troubleshooting

### Common Issues

#### Login Problems

**Issue**: "Invalid credentials" error
- **Solution**: 
  - Verify email and password are correct
  - Check if caps lock is on
  - Try password reset (development mode only)
  - Contact IT admin if SSO is not working

**Issue**: Microsoft SSO not working
- **Solution**:
  - Verify your organization has enabled Microsoft SSO
  - Check with IT admin for Azure AD tenant consent
  - Clear browser cookies and cache
  - Try a different browser (Chrome or Edge recommended)
  - Ensure you have an active Microsoft 365 license

**Issue**: Account locked or disabled
- **Solution**:
  - Contact IT support at ITHelp@synozur.com
  - Verify employment status with HR
  - Check if account has "Can Login" enabled

#### Data Not Appearing

**Issue**: Projects or assignments not visible
- **Solution**:
  - Check filter settings (active vs. closed)
  - Verify you have permissions to view that data
  - Try refreshing the page (Ctrl+F5 or Cmd+Shift+R)
  - Clear browser cache if problem persists

**Issue**: Time entries not showing
- **Solution**:
  - Check date range filter
  - Verify project selection is correct
  - Ensure time entries were saved (check for error messages)
  - Contact PM if entries were rejected

**Issue**: Microsoft Planner tasks not syncing
- **Solution**:
  - Verify project has "Sync Enabled" toggled on
  - Check that Microsoft 365 connection is active in Settings
  - Review scheduled jobs log for sync errors
  - Try manual sync trigger in project settings
  - Ensure you have Planner license in Microsoft 365

#### Performance Issues

**Issue**: Application is slow or unresponsive
- **Solution**:
  - Check your internet connection speed
  - Close unnecessary browser tabs
  - Clear browser cache and cookies
  - Try a different browser
  - Disable browser extensions temporarily
  - Contact IT support if problem persists

**Issue**: Page not loading or white screen
- **Solution**:
  - Hard refresh the page (Ctrl+F5 or Cmd+Shift+R)
  - Check browser console for errors (F12)
  - Verify JavaScript is enabled
  - Try incognito/private mode
  - Contact IT support with error details

#### File Upload Issues

**Issue**: Receipt or document upload fails
- **Solution**:
  - Check file size (max 10MB per file)
  - Verify file format is supported (PDF, PNG, JPG, DOCX)
  - Try compressing large images
  - Ensure stable internet connection
  - Try uploading one file at a time

### Getting Help

#### Documentation Resources
- **This User Guide**: Overview and common tasks
- **[Detailed User Guide](/docs/user-guide/SCDP-User-Guide.md)**: Comprehensive feature documentation
- **[Administrator Guide](/docs/user-guide/SCDP-Administrator-Guide.md)**: System configuration and admin tasks
- **[Changelog](/changelog)**: Version history and release notes
- **[Roadmap](ROADMAP.md)**: Planned features and future direction

#### Support Channels

**IT Support:**
- Email: ITHelp@synozur.com
- Response time: Within 4 business hours
- For: Technical issues, account problems, system errors

**Your Project Manager:**
- For: Project-specific questions, assignment issues, time approval questions

**Your Administrator:**
- For: Access requests, permission issues, configuration questions

**Training Resources:**
- Onboarding guide for new users
- Video tutorials (coming soon)
- Monthly office hours (check with administrator)

#### Reporting Issues

When reporting problems, please include:
1. Your name and email
2. Version number (from About page)
3. Steps to reproduce the issue
4. Expected vs. actual behavior
5. Screenshots or error messages
6. Browser type and version
7. Date and time the issue occurred

---

## Detailed Documentation

This guide provides an overview of Constellation's key features and workflows. For more detailed information, refer to these comprehensive resources:

### Core Documentation

**[SCDP User Guide](/docs/user-guide/SCDP-User-Guide.md)**
- Complete feature-by-feature guide
- Detailed workflows with screenshots
- Role-specific instructions
- Advanced tips and tricks
- 3500+ lines of comprehensive documentation

**[SCDP Administrator Guide](/docs/user-guide/SCDP-Administrator-Guide.md)**
- System configuration and setup
- User and permission management
- Vocabulary and rate configuration
- Microsoft 365 integration setup
- SharePoint configuration
- Scheduled jobs monitoring
- Troubleshooting and maintenance

### Product Information

**[Changelog](CHANGELOG.md)**
- Complete version history
- Release notes for all versions
- New features and enhancements
- Bug fixes and improvements
- Upgrade notes and breaking changes

**[Roadmap](ROADMAP.md)**
- Product vision and strategy
- Planned features and enhancements
- Timeline and priorities
- Feature status updates
- How to provide feedback

### Technical Documentation

**Design Documents:**
- [Multi-Tenancy Design](design/multi-tenancy-design.md)
- [Microsoft 365 Integration](design/microsoft-365-project-integration.md)
- [Task Assignment Notifications](design/task-assignment-notifications.md)

**Operations:**
- Notification behavior and preferences are documented in this guide; future work is in the product roadmap.
- Storage retention and migration requirements are maintained in the repository's `docs/REPOSITORY_FILE_POLICY.md` (operator documentation, not a public download).

---

## Appendix: Glossary

**Assignment**: Allocation of a person to a project with a specific role, hours, and time period.

**Billable**: Time or expenses that can be invoiced to the client.

**Client**: Organization that purchases consulting services.

**Epic**: Large body of work within a project stage, typically comprising multiple activities.

**Estimate**: Preliminary project scope, timeline, and cost calculation created during the sales process.

**Program Estimate**: A specialized estimate type for large, multi-phase engagements with staffing blocks, Gantt visualization, and PM Wizard conversion.

**Invoice Batch**: Collection of time entries and expenses grouped together for client billing.

**Non-Billable**: Time or expenses that cannot be invoiced to the client (internal, administrative, or overhead).

**Project**: Defined body of work delivered for a client, including scope, timeline, team, and budget.

**Rack Rate**: Internal standard rate before discounts (hidden from non-admins).

**Reimbursement Batch**: Collection of approved expense reports processed together for employee payment.

**Vendor Invoice (Inbound)**: An invoice received *from* a subcontractor for services or expenses. Distinct from the outbound *Contractor Invoice* reimbursement PDF Constellation generates from an approved expense report. Ingested under Financial → Accounts Payable; posting one writes actual cost to project margin reports.

**Actual Cost**: The amount actually paid (or owed) to a contractor for time logged or expenses incurred, sourced from a posted vendor invoice. Replaces the rate-card cost estimate in margin calculations once known.

**Reconcile Status**: Per-line state on a vendor invoice indicating how well it ties back to logged time entries / expenses — one of `matched`, `partial`, `variance`, `unmatched`, or `overridden`.

**SOW (Statement of Work)**: Contract document defining project scope, deliverables, timeline, and terms.

**Stage**: Major phase of work within a project (e.g., Discovery, Design, Development, Deployment).

**Vocabulary**: Customizable terminology used throughout the platform (org, client, or project level).

---

*Last Updated: November 23, 2026*

*Version: 2.8*
*Maintained by: Synozur IT Team*  
*Questions? Contact ITHelp@synozur.com*
