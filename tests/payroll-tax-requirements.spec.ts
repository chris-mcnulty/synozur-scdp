import { describe, it, expect } from "./_harness.js";
import {
  classifyTaxBucket,
  deriveRemittanceStatus,
  extractTaxBreakdownLines,
  buildTaxRequirementsReport,
  renderTaxRequirementsCsv,
  renderTaxRequirementsHtml,
  type RawFinalizedRunItem,
} from "../server/services/payroll-tax-requirements.js";
import { render941Html } from "../server/services/tax-forms.js";
import { parseContentDispositionFilename } from "../client/src/lib/authenticated-download.js";

describe("payroll tax requirements — classification & extraction", () => {
  it("classifies Federal 941 (including curly/straight Additional Medicare), FUTA, WA ESD, and other state lines", () => {
    expect(classifyTaxBucket("Federal income tax")).toBe("irs-941");
    expect(classifyTaxBucket("Social Security")).toBe("irs-941");
    expect(classifyTaxBucket("Employer SS")).toBe("irs-941");
    expect(classifyTaxBucket("Medicare")).toBe("irs-941");
    expect(classifyTaxBucket("Employer Medicare")).toBe("irs-941");
    expect(classifyTaxBucket("Add\u2019l Medicare")).toBe("irs-941");
    expect(classifyTaxBucket("Add'l Medicare")).toBe("irs-941");
    expect(classifyTaxBucket("Additional Medicare")).toBe("irs-941");
    expect(classifyTaxBucket("FUTA")).toBe("irs-futa");
    expect(classifyTaxBucket("Washington Paid Family & Medical Leave (US-WA-PFML)")).toBe("wa-esd");
    expect(classifyTaxBucket("Washington Paid Family & Medical Leave (employer)")).toBe("wa-esd");
    expect(classifyTaxBucket("Washington Cares Fund (US-WA-CARES)")).toBe("wa-esd");
    expect(classifyTaxBucket("Washington SUTA (new employer) SUTA")).toBe("wa-esd");
    expect(classifyTaxBucket("California SUTA (new employer) SUTA")).toBe("state-other");
    expect(classifyTaxBucket("California Income Tax (US-CA)")).toBe("state-other");
  });

  it("extracts positive tax lines for regular runs and negated lines for reversal runs", () => {
    const breakdown = {
      lines: [
        { category: "earning", label: "Salary", amountCents: 500000 },
        { category: "employee_tax", label: "Federal income tax", amountCents: -80000 },
        { category: "employer_tax", label: "Employer SS", amountCents: 31000 },
      ],
    };
    const regular = extractTaxBreakdownLines(breakdown, "regular");
    expect(regular.length).toBe(2);
    expect(regular[0].amountCents).toBe(80000);
    expect(regular[0].side).toBe("employee");
    expect(regular[1].amountCents).toBe(31000);
    expect(regular[1].side).toBe("employer");

    const reversal = extractTaxBreakdownLines({ reversalOf: "run-1", original: breakdown }, "reversal");
    expect(reversal.length).toBe(2);
    expect(reversal[0].amountCents).toBe(-80000);
    expect(reversal[1].amountCents).toBe(-31000);
  });
});

describe("payroll tax requirements — quarterly & YTD reconciliation", () => {
  const sampleItems: RawFinalizedRunItem[] = [
    {
      runId: "run-q1-1",
      payDate: "2026-01-31",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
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
      // 1099 contractor in same run should not add payroll tax rows
      runId: "run-q1-1",
      payDate: "2026-01-31",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      runType: "regular",
      employeeId: "con-1",
      employeeType: "1099",
      grossCents: 500000,
      breakdown: { lines: [{ category: "earning", label: "Contractor fee", amountCents: 500000 }] },
    },
    {
      runId: "run-q2-1",
      payDate: "2026-04-30",
      periodStart: "2026-04-01",
      periodEnd: "2026-04-30",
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

  const sampleRemittances: any[] = [
    {
      id: "rem-1",
      tenantId: "t-1",
      taxYear: 2026,
      quarter: 1,
      agencyBucket: "irs-941",
      status: "verified",
      amountPaidCents: 312000,
      paymentDate: "2026-02-15",
      confirmationReference: "EFTPS-12345",
      notes: "=SUM(A1:A2) verified by CPA",
      recordedBy: "u-1",
      verifiedBy: "u-1",
      verifiedAt: new Date("2026-02-16T00:00:00Z"),
      createdAt: new Date("2026-02-15T00:00:00Z"),
      updatedAt: new Date("2026-02-16T00:00:00Z"),
    },
  ];

  it("computes quarterly and YTD totals, balances, and pay-date breakdowns accurately", () => {
    const q1Report = buildTaxRequirementsReport({
      year: 2026,
      quarter: 1,
      runItems: sampleItems,
      remittances: sampleRemittances,
    });

    // Q1 IRS 941: EE = 150000+62000+14500+9000 = 235500, ER = 62000+14500 = 76500, total = 312000
    const irs941 = q1Report.agencyRows.find(r => r.quarter === 1 && r.agencyBucket === "irs-941")!;
    expect(irs941.employeeCents).toBe(235500);
    expect(irs941.employerCents).toBe(76500);
    expect(irs941.totalReservedCents).toBe(312000);
    expect(irs941.status).toBe("verified");
    expect(irs941.amountPaidCents).toBe(312000);
    expect(irs941.balanceCents).toBe(0);

    // Q1 WA ESD: EE = 6573+5800 = 12373, ER = 2627+21000 = 23627, total = 36000
    const waEsd = q1Report.agencyRows.find(r => r.quarter === 1 && r.agencyBucket === "wa-esd")!;
    expect(waEsd.employeeCents).toBe(12373);
    expect(waEsd.employerCents).toBe(23627);
    expect(waEsd.totalReservedCents).toBe(36000);
    expect(waEsd.status).toBe("unpaid");
    expect(waEsd.balanceCents).toBe(36000);

    // Period only has Q1 pay-date run, while YTD includes Q1 + Q2
    expect(q1Report.payDateRows.length).toBe(1);
    expect(q1Report.payDateRows[0].employeeCount).toBe(1); // 1099 excluded
    expect(q1Report.periodSummary.federal.reservedCents).toBe(316200); // 312000 + 4200 FUTA
    expect(q1Report.ytdSummary.federal.reservedCents).toBe(316200 + 212000); // + Q2 941 (150k + 62k)
    expect(q1Report.ytdSummary.federal.paidCents).toBe(312000);
    expect(q1Report.ytdSummary.federal.balanceCents).toBe(4200 + 212000);
    expect(q1Report.ytdSummary.remittanceCounts.verified).toBe(1);
  });

  it("renders spreadsheet-safe CSV and HTML accountant packet", () => {
    const report = buildTaxRequirementsReport({
      year: 2026,
      quarter: null,
      runItems: sampleItems,
      remittances: sampleRemittances,
    });
    const csv = renderTaxRequirementsCsv(report, { tenantName: "Synozur <LLC>", generatedAt: "2026-05-01" });
    expect(csv.includes("SECTION 1 — PERIOD RECONCILIATION SUMMARY")).toBe(true);
    expect(csv.includes("SECTION 4 — PAY-DATE BREAKDOWN")).toBe(true);
    expect(csv.includes("EFTPS-12345")).toBe(true);
    // Formula injection neutralized in notes
    expect(csv.includes("'=SUM(A1:A2) verified by CPA")).toBe(true);

    const html = renderTaxRequirementsHtml(report, { tenantName: "Synozur <LLC>", ein: "12-3456789", generatedAt: "2026-05-01" });
    expect(html.includes("Synozur &lt;LLC&gt;")).toBe(true);
    expect(html.includes("EFTPS-12345")).toBe(true);
    expect(html.includes("WA ESD")).toBe(true);
  });
});

describe("Form 941 Line 13 recorded deposits & Content-Disposition parsing", () => {
  const base941 = {
    tenantName: "Acme Corp",
    quarter: 1,
    year: 2026,
    totals: {
      fedIncomeTaxWithheldCents: 100000,
      ssWagesCents: 1000000,
      medicareWagesCents: 1000000,
      employerSsCents: 62000,
      employerMedicareCents: 14500,
    },
    w2EmployeeCount: 2,
  };

  it("reflects recorded deposits on Line 13 and shows Line 14 balance due when partially paid", () => {
    const html = render941Html({
      ...base941,
      recordedDepositsCents: 200000,
      remittanceStatus: "paid",
      confirmationReference: "EFTPS-999",
    });
    // Total taxes = 100000 + 124000 + 29000 = 253000 ($2530.00), deposited = $2000.00, balance due = $530.00
    expect(html.includes("Total deposits this quarter (recorded, ref EFTPS-999)")).toBe(true);
    expect(html.includes("$2000.00")).toBe(true);
    expect(html.includes("Balance due")).toBe(true);
    expect(html.includes("$530.00")).toBe(true);
  });

  it("falls back to assumed full deposit when no payment is logged", () => {
    const html = render941Html({ ...base941, recordedDepositsCents: null });
    expect(html.includes("assumed — no payment logged")).toBe(true);
    expect(html.includes("Balance due")).toBe(false);
  });

  it("parses Content-Disposition filenames accurately", () => {
    expect(parseContentDispositionFilename('attachment; filename="941-2026-Q1.pdf"')).toBe("941-2026-Q1.pdf");
    expect(parseContentDispositionFilename("attachment; filename=w2-2026.csv")).toBe("w2-2026.csv");
    expect(parseContentDispositionFilename("attachment; filename*=UTF-8''payroll-tax-requirements-2026-Q1.pdf")).toBe("payroll-tax-requirements-2026-Q1.pdf");
    expect(parseContentDispositionFilename(null)).toBe(null);
  });

  it("sums multiple individual monthly deposits on Form 941 Line 13 and lists them in the deposit table", () => {
    const html = render941Html({
      ...base941,
      remittanceStatus: "partially_paid",
      deposits: [
        { paymentDate: "2026-02-15", amountCents: 100000, confirmationReference: "EFTPS-JAN", notes: "Jan deposit" },
        { paymentDate: "2026-03-15", amountCents: 100000, confirmationReference: "EFTPS-FEB", notes: "Feb deposit" },
      ],
    });
    // Total taxes = $2530.00, 2 deposits sum to $2000.00 -> balance due $530.00
    expect(html.includes("Total deposits this quarter (recorded, 2 deposits — partially paid)")).toBe(true);
    expect(html.includes("$2000.00")).toBe(true);
    expect(html.includes("Balance due")).toBe(true);
    expect(html.includes("$530.00")).toBe(true);
    expect(html.includes("Recorded Federal 941 Deposits")).toBe(true);
    expect(html.includes("EFTPS-JAN")).toBe(true);
    expect(html.includes("EFTPS-FEB")).toBe(true);
    expect(html.includes("Total recorded deposits (2)")).toBe(true);
  });
});

describe("multiple partial tax deposits & status transitions", () => {
  it("derives unpaid -> partially_paid -> paid -> verified transitions cleanly", () => {
    expect(deriveRemittanceStatus({ totalReservedCents: 300000, amountPaidCents: 0, storedStatus: null })).toBe("unpaid");
    expect(deriveRemittanceStatus({ totalReservedCents: 300000, amountPaidCents: 100000, storedStatus: "paid" })).toBe("partially_paid");
    expect(deriveRemittanceStatus({ totalReservedCents: 300000, amountPaidCents: 100000, storedStatus: "verified" })).toBe("partially_paid");
    expect(deriveRemittanceStatus({ totalReservedCents: 300000, amountPaidCents: 300000, storedStatus: "partially_paid" })).toBe("paid");
    expect(deriveRemittanceStatus({ totalReservedCents: 300000, amountPaidCents: 300000, storedStatus: "verified" })).toBe("verified");
    expect(deriveRemittanceStatus({ totalReservedCents: 300000, amountPaidCents: 310000, storedStatus: "paid" })).toBe("paid");
    expect(deriveRemittanceStatus({ totalReservedCents: 300000, amountPaidCents: 0, storedStatus: "verified" })).toBe("unpaid");
  });

  const q1RunItems: RawFinalizedRunItem[] = [
    {
      runId: "run-q1-jan",
      payDate: "2026-01-31",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      runType: "regular",
      employeeId: "emp-1",
      employeeType: "w2",
      grossCents: 1000000,
      breakdown: {
        lines: [
          { category: "employee_tax", label: "Federal income tax", amountCents: -100000 },
          { category: "employer_tax", label: "Employer SS", amountCents: 50000 },
        ],
      },
    },
    {
      runId: "run-q1-feb",
      payDate: "2026-02-28",
      periodStart: "2026-02-01",
      periodEnd: "2026-02-28",
      runType: "regular",
      employeeId: "emp-1",
      employeeType: "w2",
      grossCents: 1000000,
      breakdown: {
        lines: [
          { category: "employee_tax", label: "Federal income tax", amountCents: -100000 },
          { category: "employer_tax", label: "Employer SS", amountCents: 50000 },
        ],
      },
    },
  ];

  const baseRemittance: any = {
    id: "rem-q1-941",
    tenantId: "t-1",
    taxYear: 2026,
    quarter: 1,
    agencyBucket: "irs-941",
    status: "partially_paid",
    amountPaidCents: 0,
    paymentDate: null,
    confirmationReference: null,
    notes: "Monthly depositor",
    recordedBy: "u-1",
    verifiedBy: null,
    verifiedAt: null,
    createdAt: new Date("2026-02-15T00:00:00Z"),
    updatedAt: new Date("2026-02-15T00:00:00Z"),
  };

  it("sums partial deposits, marks partially_paid, then transitions to paid and verified when covered", () => {
    const dep1: any = {
      id: "dep-1",
      tenantId: "t-1",
      remittanceId: "rem-q1-941",
      amountCents: 150000,
      paymentDate: "2026-02-15",
      confirmationReference: "EFTPS-2026-0215",
      notes: "=Jan deposit",
      recordedBy: "u-1",
      createdAt: new Date("2026-02-15T12:00:00Z"),
      updatedAt: new Date("2026-02-15T12:00:00Z"),
    };
    const dep2: any = {
      id: "dep-2",
      tenantId: "t-1",
      remittanceId: "rem-q1-941",
      amountCents: 150000,
      paymentDate: "2026-03-15",
      confirmationReference: "EFTPS-2026-0315",
      notes: "Feb deposit",
      recordedBy: "u-1",
      createdAt: new Date("2026-03-15T12:00:00Z"),
      updatedAt: new Date("2026-03-15T12:00:00Z"),
    };

    // After 1st deposit ($1,500 of $3,000 reserved) -> partially_paid
    const partialReport = buildTaxRequirementsReport({
      year: 2026,
      quarter: 1,
      runItems: q1RunItems,
      remittances: [baseRemittance],
      deposits: [dep1],
    });
    const partialRow = partialReport.agencyRows.find(r => r.agencyBucket === "irs-941")!;
    expect(partialRow.totalReservedCents).toBe(300000);
    expect(partialRow.amountPaidCents).toBe(150000);
    expect(partialRow.balanceCents).toBe(150000);
    expect(partialRow.status).toBe("partially_paid");
    expect(partialRow.deposits.length).toBe(1);
    expect(partialReport.ytdSummary.remittanceCounts.partiallyPaid).toBe(1);

    // After 2nd deposit ($3,000 of $3,000 reserved) -> paid
    const paidReport = buildTaxRequirementsReport({
      year: 2026,
      quarter: 1,
      runItems: q1RunItems,
      remittances: [baseRemittance],
      deposits: [dep2, dep1], // intentionally unsorted to test chronological sort
    });
    const paidRow = paidReport.agencyRows.find(r => r.agencyBucket === "irs-941")!;
    expect(paidRow.amountPaidCents).toBe(300000);
    expect(paidRow.balanceCents).toBe(0);
    expect(paidRow.status).toBe("paid");
    expect(paidRow.deposits.map(d => d.id)).toEqual(["dep-1", "dep-2"]);
    expect(paidReport.ytdSummary.remittanceCounts.paid).toBe(1);
    expect(paidReport.ytdSummary.remittanceCounts.partiallyPaid).toBe(0);

    // After verification -> verified
    const verifiedReport = buildTaxRequirementsReport({
      year: 2026,
      quarter: 1,
      runItems: q1RunItems,
      remittances: [{ ...baseRemittance, status: "verified" }],
      deposits: [dep1, dep2],
    });
    const verifiedRow = verifiedReport.agencyRows.find(r => r.agencyBucket === "irs-941")!;
    expect(verifiedRow.status).toBe("verified");
    expect(verifiedReport.ytdSummary.remittanceCounts.verified).toBe(1);

    // CSV & HTML exports include individual deposit ledger and formula neutralization
    const csv = renderTaxRequirementsCsv(partialReport, { tenantName: "Acme", generatedAt: "2026-03-01" });
    expect(csv.includes("Partially Paid")).toBe(true);
    expect(csv.includes("SECTION 2B — INDIVIDUAL TAX DEPOSIT LEDGER")).toBe(true);
    expect(csv.includes("'=Jan deposit")).toBe(true);

    const html = renderTaxRequirementsHtml(paidReport, { tenantName: "Acme", generatedAt: "2026-03-20" });
    expect(html.includes("2 deposits")).toBe(true);
    expect(html.includes("EFTPS-2026-0215")).toBe(true);
    expect(html.includes("EFTPS-2026-0315")).toBe(true);
  });
});
