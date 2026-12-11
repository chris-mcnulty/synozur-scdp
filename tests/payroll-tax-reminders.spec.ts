import { describe, it, expect } from "./_harness.js";
import {
  buildTaxRequirementsReport,
  extractUnpaidTaxObligations,
  getPriorCompletedQuarter,
  getQuarterlyDueDate,
  getReminderStageForDaysUntilDue,
  renderTaxDueReminderEmail,
  type RawFinalizedRunItem,
} from "../server/services/payroll-tax-requirements.js";
import {
  runPayrollTaxReminders,
  type PayrollTaxReminderDeps,
} from "../server/services/payroll-tax-reminder-scheduler.js";
import { getExpectedPayrollTaxReminderRun } from "../server/services/job-catchup-service.js";

const sampleQ1RunItems: RawFinalizedRunItem[] = [
  {
    runId: "run-q1-1",
    payDate: "2026-02-15",
    periodStart: "2026-02-01",
    periodEnd: "2026-02-15",
    runType: "regular",
    employeeId: "emp-1",
    employeeType: "w2",
    grossCents: 1000000,
    breakdown: {
      lines: [
        { category: "employee_tax", label: "Federal income tax", amountCents: -150000 },
        { category: "employee_tax", label: "Social Security", amountCents: -62000 },
        { category: "employer_tax", label: "Employer SS", amountCents: 62000 },
        { category: "employer_tax", label: "FUTA", amountCents: 4200 },
        { category: "employee_tax", label: "Washington Paid Family & Medical Leave (US-WA-PFML)", amountCents: -6500 },
        { category: "employer_tax", label: "Washington SUTA (new employer) SUTA", amountCents: 21000 },
      ],
    },
  },
];

describe("payroll tax reminders — due dates & lead windows", () => {
  it("computes statutory quarterly due dates for Q1–Q4 (Apr 30, Jul 31, Oct 31, Jan 31)", () => {
    expect(getQuarterlyDueDate(2026, 1)).toBe("2026-04-30");
    expect(getQuarterlyDueDate(2026, 2)).toBe("2026-07-31");
    expect(getQuarterlyDueDate(2026, 3)).toBe("2026-10-31");
    expect(getQuarterlyDueDate(2026, 4)).toBe("2027-01-31");
  });

  it("identifies the prior completed quarter and reminder stages across all four deadlines", () => {
    const q1 = getPriorCompletedQuarter("2026-04-16");
    expect(q1.taxYear).toBe(2026);
    expect(q1.quarter).toBe(1);
    expect(q1.dueDate).toBe("2026-04-30");
    expect(q1.daysUntilDue).toBe(14);
    expect(q1.stage).toBe("14d");

    const q2 = getPriorCompletedQuarter("2026-07-24");
    expect(q2.taxYear).toBe(2026);
    expect(q2.quarter).toBe(2);
    expect(q2.dueDate).toBe("2026-07-31");
    expect(q2.daysUntilDue).toBe(7);
    expect(q2.stage).toBe("7d");

    const q3 = getPriorCompletedQuarter("2026-10-28");
    expect(q3.taxYear).toBe(2026);
    expect(q3.quarter).toBe(3);
    expect(q3.dueDate).toBe("2026-10-31");
    expect(q3.daysUntilDue).toBe(3);
    expect(q3.stage).toBe("3d");

    const q4 = getPriorCompletedQuarter("2027-01-31");
    expect(q4.taxYear).toBe(2026);
    expect(q4.quarter).toBe(4);
    expect(q4.dueDate).toBe("2027-01-31");
    expect(q4.daysUntilDue).toBe(0);
    expect(q4.stage).toBe("3d");
  });

  it("returns null stage outside the 0..14 day pre-deadline window", () => {
    expect(getReminderStageForDaysUntilDue(15)).toBe(null);
    expect(getReminderStageForDaysUntilDue(14)).toBe("14d");
    expect(getReminderStageForDaysUntilDue(8)).toBe("14d");
    expect(getReminderStageForDaysUntilDue(7)).toBe("7d");
    expect(getReminderStageForDaysUntilDue(4)).toBe("7d");
    expect(getReminderStageForDaysUntilDue(3)).toBe("3d");
    expect(getReminderStageForDaysUntilDue(0)).toBe("3d");
    expect(getReminderStageForDaysUntilDue(-1)).toBe(null);

    expect(getPriorCompletedQuarter("2026-04-05").stage).toBe(null);
    expect(getPriorCompletedQuarter("2026-05-01").stage).toBe(null);
  });
});

describe("payroll tax reminders — unpaid obligation extraction & email rendering", () => {
  it("returns null when there are no finalized runs in the quarter", () => {
    const report = buildTaxRequirementsReport({
      year: 2026,
      quarter: 1,
      runItems: [],
      remittances: [],
    });
    expect(extractUnpaidTaxObligations(report)).toBe(null);
  });

  it("excludes paid and verified agencies and sums remaining Federal vs State unpaid balances", () => {
    const report = buildTaxRequirementsReport({
      year: 2026,
      quarter: 1,
      runItems: sampleQ1RunItems,
      remittances: [
        {
          id: "rem-1",
          tenantId: "t1",
          taxYear: 2026,
          quarter: 1,
          agencyBucket: "irs-941",
          status: "verified",
          amountPaidCents: 274000,
          paymentDate: "2026-03-05",
          confirmationReference: "EFTPS-1",
          notes: null,
          recordedBy: "u1",
          verifiedBy: "u1",
          verifiedAt: new Date("2026-03-06T00:00:00Z"),
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    });

    const summary = extractUnpaidTaxObligations(report);
    expect(summary !== null).toBe(true);
    expect(summary!.unpaidRows.map(r => r.agencyBucket)).toEqual(["irs-futa", "wa-esd"]);
    expect(summary!.federalUnpaidBalanceCents).toBe(4200);
    expect(summary!.stateUnpaidBalanceCents).toBe(27500);
    expect(summary!.totalUnpaidBalanceCents).toBe(31700);
  });

  it("returns null once all agencies in the quarter are marked paid or verified", () => {
    const report = buildTaxRequirementsReport({
      year: 2026,
      quarter: 1,
      runItems: sampleQ1RunItems,
      remittances: [
        {
          id: "r1", tenantId: "t1", taxYear: 2026, quarter: 1, agencyBucket: "irs-941",
          status: "paid", amountPaidCents: 274000, paymentDate: "2026-04-10",
          confirmationReference: "EFTPS-1", notes: null, recordedBy: "u1", verifiedBy: null, verifiedAt: null,
          createdAt: new Date(), updatedAt: new Date(),
        },
        {
          id: "r2", tenantId: "t1", taxYear: 2026, quarter: 1, agencyBucket: "irs-futa",
          status: "verified", amountPaidCents: 4200, paymentDate: "2026-04-10",
          confirmationReference: "EFTPS-2", notes: null, recordedBy: "u1", verifiedBy: "u1", verifiedAt: new Date(),
          createdAt: new Date(), updatedAt: new Date(),
        },
        {
          id: "r3", tenantId: "t1", taxYear: 2026, quarter: 1, agencyBucket: "wa-esd",
          status: "paid", amountPaidCents: 27500, paymentDate: "2026-04-10",
          confirmationReference: "ESD-1", notes: null, recordedBy: "u1", verifiedBy: null, verifiedAt: null,
          createdAt: new Date(), updatedAt: new Date(),
        },
      ],
    });
    expect(extractUnpaidTaxObligations(report)).toBe(null);
  });

  it("renders reminder email with Federal/State balances, agency rows, and Tax Forms link", () => {
    const report = buildTaxRequirementsReport({
      year: 2026,
      quarter: 1,
      runItems: sampleQ1RunItems,
      remittances: [],
    });
    const summary = extractUnpaidTaxObligations(report)!;
    const email = renderTaxDueReminderEmail({
      tenantName: "Acme <Consulting> & Co",
      recipientName: "Alex Admin",
      summary,
      dueDate: "2026-04-30",
      daysUntilDue: 7,
      taxFormsUrl: "https://app.example.com/payroll/tax-forms?year=2026&quarter=1",
    });

    expect(email.subject).toContain("2026 Q1");
    expect(email.subject).toContain("April 30, 2026");
    expect(email.html).toContain("Acme &lt;Consulting&gt; &amp; Co");
    expect(email.html).toContain("$2,782.00"); // Federal: 2740 + 42
    expect(email.html).toContain("$275.00");   // State: 65 + 210
    expect(email.html).toContain("$3,057.00"); // Combined
    expect(email.html).toContain("https://app.example.com/payroll/tax-forms?year=2026&amp;quarter=1");
    expect(email.html).toContain("IRS 941");
    expect(email.html).toContain("WA ESD");
  });
});

describe("payroll tax reminders — scheduler orchestration & deduplication", () => {
  function makeMockDeps(overrides: Partial<PayrollTaxReminderDeps> = {}) {
    const sentEmails: Array<{ to: { email: string; name: string }; subject: string; body: string }> = [];
    const sentNotifications: Array<any> = [];
    const auditKeys = new Set<string>();
    const jobRuns: Array<any> = [];

    const report = buildTaxRequirementsReport({
      year: 2026,
      quarter: 1,
      runItems: sampleQ1RunItems,
      remittances: [],
    });

    const deps: PayrollTaxReminderDeps = {
      getSystemSettingValue: async (_k, def) => def,
      createScheduledJobRun: async (data) => {
        const row = { id: `job-${jobRuns.length + 1}`, ...data };
        jobRuns.push(row);
        return row;
      },
      updateScheduledJobRun: async () => undefined,
      getTenant: async (id) => ({ id, name: "Synozur LLC" }),
      listTenantsWithFinalizedRunsInPeriod: async () => [
        { tenantId: "tenant-1", tenantName: "Synozur LLC" },
      ],
      getTaxRequirements: async () => report,
      getAchOriginator: async () => ({ companyName: "Synozur Consulting LLC" }),
      listPayrollAdminRecipients: async () => [
        { userId: "u-admin", name: "Pat Admin", email: "pat@example.com", role: "admin" },
        { userId: "u-billing", name: "Sam Billing", email: "sam@example.com", role: "billing-admin" },
      ],
      hasTaxReminderBeenSent: async (tid, y, q, stage) => auditKeys.has(`${tid}:${y}-Q${q}:${stage}`),
      recordTaxReminderSent: async (tid, y, q, stage) => {
        auditKeys.add(`${tid}:${y}-Q${q}:${stage}`);
        return { id: "audit-1" };
      },
      notifyUser: async (params) => {
        sentNotifications.push(params);
        if (params.emailFn) await params.emailFn();
      },
      sendEmail: async (params) => {
        sentEmails.push(params);
      },
      getAppUrl: () => "https://constellation.synozur.com",
      ...overrides,
    };

    return { deps, sentEmails, sentNotifications, auditKeys, jobRuns };
  }

  it("skips when outside the 14-day pre-deadline window on scheduled runs", async () => {
    const { deps, sentEmails } = makeMockDeps();
    const res = await runPayrollTaxReminders({ asOfDate: "2026-04-05" }, deps);
    expect(res.remindersSent).toBe(0);
    expect(res.tenantsChecked).toBe(0);
    expect(sentEmails.length).toBe(0);
    expect(res.stage).toBe("outside_window");
  });

  it("emails all payroll admins once per stage and deduplicates repeat runs", async () => {
    const { deps, sentEmails, sentNotifications, auditKeys } = makeMockDeps();

    // First run 14 days before April 30 → sends stage '14d' to both payroll admins
    const first = await runPayrollTaxReminders({ asOfDate: "2026-04-16" }, deps);
    expect(first.stage).toBe("14d");
    expect(first.remindersSent).toBe(1);
    expect(first.emailsSent).toBe(2);
    expect(sentEmails.length).toBe(2);
    expect(sentNotifications[0].link).toBe("/payroll/tax-forms?year=2026&quarter=1");
    expect(auditKeys.has("tenant-1:2026-Q1:14d")).toBe(true);

    // Next day (13 days before April 30, still stage '14d') → deduplicated
    const repeat = await runPayrollTaxReminders({ asOfDate: "2026-04-17" }, deps);
    expect(repeat.stage).toBe("14d");
    expect(repeat.remindersSent).toBe(0);
    expect(repeat.skipped).toBe(1);
    expect(sentEmails.length).toBe(2);

    // 7 days before April 30 → transitions to stage '7d' and sends again
    const weekOut = await runPayrollTaxReminders({ asOfDate: "2026-04-23" }, deps);
    expect(weekOut.stage).toBe("7d");
    expect(weekOut.remindersSent).toBe(1);
    expect(weekOut.emailsSent).toBe(2);
    expect(sentEmails.length).toBe(4);
    expect(auditKeys.has("tenant-1:2026-Q1:7d")).toBe(true);
  });

  it("does not record dedup audit entry if all deliveries fail", async () => {
    const { deps, auditKeys } = makeMockDeps({
      notifyUser: async () => {
        throw new Error("SMTP unavailable");
      },
    });
    const res = await runPayrollTaxReminders({ asOfDate: "2026-04-28" }, deps);
    expect(res.remindersSent).toBe(0);
    expect(res.errors).toBe(2);
    expect(auditKeys.size).toBe(0);
  });

  it("supports dryRun without sending emails or writing audit logs", async () => {
    const { deps, sentEmails, auditKeys } = makeMockDeps();
    const res = await runPayrollTaxReminders(
      { asOfDate: "2026-04-05", tenantId: "tenant-1", force: true, dryRun: true },
      deps,
    );
    expect(res.outcomes.length).toBe(1);
    expect(res.outcomes[0].status).toBe("dry_run");
    expect(res.outcomes[0].federalUnpaidBalanceCents).toBe(278200);
    expect(res.outcomes[0].stateUnpaidBalanceCents).toBe(27500);
    expect(sentEmails.length).toBe(0);
    expect(auditKeys.size).toBe(0);
  });

  it("records a tenant-scoped scheduled_job_runs row only when recordJobRun is enabled", async () => {
    const first = makeMockDeps();
    await runPayrollTaxReminders(
      { asOfDate: "2026-04-16", tenantId: "tenant-1", triggeredBy: "manual", triggeredByUserId: "u-admin" },
      first.deps,
    );
    expect(first.jobRuns.length).toBe(0);

    const second = makeMockDeps();
    await runPayrollTaxReminders(
      {
        asOfDate: "2026-04-16",
        tenantId: "tenant-1",
        recordJobRun: true,
        triggeredBy: "manual",
        triggeredByUserId: "u-admin",
      },
      second.deps,
    );
    expect(second.jobRuns.length).toBe(1);
    expect(second.jobRuns[0].tenantId).toBe("tenant-1");
    expect(second.jobRuns[0].jobType).toBe("payroll_tax_reminder");
    expect(second.jobRuns[0].triggeredBy).toBe("manual");
  });
});

describe("payroll tax reminders — missed-job catch-up window", () => {
  it("returns null outside the 14-day filing window", () => {
    // April 5, 2026 is 25 days before Apr 30 (outside window)
    expect(getExpectedPayrollTaxReminderRun(new Date("2026-04-05T15:00:00Z"))).toBe(null);
    // May 1, 2026 is after Apr 30 (outside window)
    expect(getExpectedPayrollTaxReminderRun(new Date("2026-05-01T15:00:00Z"))).toBe(null);
  });

  it("returns today's 08:30 AM EDT slot after 08:35 AM EDT during Q1 filing window", () => {
    // 2026-04-16 10:00 AM EDT = 14:00 UTC -> expects 08:30 AM EDT = 12:30 UTC
    const expected = getExpectedPayrollTaxReminderRun(new Date("2026-04-16T14:00:00Z"));
    expect(expected?.toISOString()).toBe("2026-04-16T12:30:00.000Z");
  });

  it("returns yesterday's 08:30 AM EDT slot before 08:35 AM EDT during Q1 filing window", () => {
    // 2026-04-16 08:00 AM EDT = 12:00 UTC -> expects yesterday 08:30 AM EDT = 2026-04-15T12:30:00.000Z
    const expected = getExpectedPayrollTaxReminderRun(new Date("2026-04-16T12:00:00Z"));
    expect(expected?.toISOString()).toBe("2026-04-15T12:30:00.000Z");
  });

  it("handles EST (UTC-5) accurately during the Q4 January filing window", () => {
    // 2027-01-20 10:00 AM EST = 15:00 UTC -> expects 08:30 AM EST = 13:30 UTC
    const expected = getExpectedPayrollTaxReminderRun(new Date("2027-01-20T15:00:00Z"));
    expect(expected?.toISOString()).toBe("2027-01-20T13:30:00.000Z");
  });
});
