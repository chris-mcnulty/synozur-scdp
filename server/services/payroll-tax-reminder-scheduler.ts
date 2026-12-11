/**
 * Quarterly Payroll Tax Due-Date Reminder Scheduler
 *
 * Runs daily and checks whether we are within the 14-day advance reminder window
 * ahead of the quarterly Federal (Form 941 / FUTA) and State (WA ESD / state)
 * payroll tax filing & deposit deadlines:
 *   - Q1 (Jan–Mar) → due April 30
 *   - Q2 (Apr–Jun) → due July 31
 *   - Q3 (Jul–Sep) → due October 31
 *   - Q4 (Oct–Dec) → due January 31
 *
 * For each tenant with finalized payroll runs in the prior completed quarter
 * whose agency obligations are still marked `unpaid` (with positive balance),
 * sends an email + in-app notification to the tenant's payroll admins
 * ('admin', 'billing-admin', 'executive') summarizing remaining Federal and
 * State balances and linking directly to /payroll/tax-forms.
 *
 * Deduplication: reminders fire at most once per (tenant, taxYear, quarter, stage)
 * where stage is '14d' (8–14 days out), '7d' (4–7 days out), or '3d' (0–3 days out).
 * Sent reminders are recorded in `payroll_audit_log` so admins also have a clear
 * audit trail and paid/verified obligations automatically stop receiving reminders.
 */

import * as cron from 'node-cron';
import { payrollStorage } from '../storage/payroll.js';
import { storage } from '../storage.js';
import { emailService } from './email-notification.js';
import { notify } from './notification-service.js';
import {
  extractUnpaidTaxObligations,
  getPriorCompletedQuarter,
  getQuarterlyDueDate,
  quarterDateWindow,
  renderTaxDueReminderEmail,
  type TaxRequirementsReport,
  type UnpaidTaxObligationsSummary,
} from './payroll-tax-requirements.js';

export interface PayrollTaxReminderRunOptions {
  /** Override current date (YYYY-MM-DD) for testing or backfills. Defaults to today in America/New_York. */
  asOfDate?: string;
  /** Restrict evaluation to a single tenant (e.g. manual send from Payroll UI). */
  tenantId?: string;
  /** Explicit tax year (must be paired with quarter). Defaults to prior completed quarter. */
  taxYear?: number;
  /** Explicit quarter 1..4 (must be paired with taxYear). */
  quarter?: number;
  /** Bypass the 14-day lead window and stage deduplication (for manual sends). */
  force?: boolean;
  /** Evaluate and return what would be sent without sending emails or logging audit rows. */
  dryRun?: boolean;
  /** Explicitly record a scheduled_job_runs row even when tenantId is provided (e.g. tenant-admin Scheduled Jobs run). */
  recordJobRun?: boolean;
  triggeredBy?: 'scheduled' | 'manual' | 'catchup';
  triggeredByUserId?: string;
}

export interface TenantReminderOutcome {
  tenantId: string;
  tenantName: string;
  status: 'sent' | 'dry_run' | 'skipped' | 'error';
  reason?: string;
  recipientCount: number;
  emailsSent: number;
  federalUnpaidBalanceCents?: number;
  stateUnpaidBalanceCents?: number;
  totalUnpaidBalanceCents?: number;
}

export interface PayrollTaxReminderRunResult {
  taxYear: number;
  quarter: number;
  dueDate: string;
  daysUntilDue: number;
  stage: string;
  tenantsChecked: number;
  remindersSent: number;
  emailsSent: number;
  skipped: number;
  errors: number;
  reason?: string;
  outcomes: TenantReminderOutcome[];
}

export interface PayrollTaxReminderDeps {
  getSystemSettingValue: (key: string, defaultValue: string) => Promise<string>;
  createScheduledJobRun: (data: any) => Promise<{ id: string }>;
  updateScheduledJobRun: (id: string, data: any) => Promise<any>;
  getTenant: (tenantId: string) => Promise<{ id: string; name: string } | undefined>;
  listTenantsWithFinalizedRunsInPeriod: (startDate: string, endDate: string) => Promise<Array<{ tenantId: string; tenantName: string }>>;
  getTaxRequirements: (tenantId: string, year: number, quarter: number) => Promise<TaxRequirementsReport>;
  getAchOriginator: (tenantId: string) => Promise<{ companyName?: string | null } | undefined>;
  listPayrollAdminRecipients: (tenantId: string) => Promise<Array<{ userId: string; name: string; email: string; role: string }>>;
  hasTaxReminderBeenSent: (tenantId: string, taxYear: number, quarter: number, stage: string) => Promise<boolean>;
  recordTaxReminderSent: (
    tenantId: string,
    taxYear: number,
    quarter: number,
    stage: string,
    details: Record<string, any>,
    actorUserId?: string | null,
  ) => Promise<any>;
  notifyUser: typeof notify;
  sendEmail: (params: { to: { email: string; name: string }; subject: string; body: string }) => Promise<void>;
  getAppUrl: () => string;
}

let scheduledTask: cron.ScheduledTask | null = null;

export function getEasternDateString(date: Date = new Date()): string {
  // Format a calendar date in America/New_York as YYYY-MM-DD so the
  // 8:30 AM ET cron and catch-up checks match US tax filing dates cleanly.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find(p => p.type === 'year')?.value;
  const m = parts.find(p => p.type === 'month')?.value;
  const d = parts.find(p => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

function getTodayEasternDate(): string {
  return getEasternDateString(new Date());
}

function defaultGetAppUrl(): string {
  return process.env.APP_URL
    || (process.env.REPLIT_DEPLOYMENT === '1' ? 'https://constellation.synozur.com' : '')
    || (process.env.REPLIT_DOMAINS ? `https://${process.env.REPLIT_DOMAINS.split(',')[0]}` : '')
    || (process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : '')
    || 'https://constellation.synozur.com';
}

function defaultDeps(): PayrollTaxReminderDeps {
  return {
    getSystemSettingValue: (key, def) => storage.getSystemSettingValue(key, def),
    createScheduledJobRun: (data) => storage.createScheduledJobRun(data),
    updateScheduledJobRun: (id, data) => storage.updateScheduledJobRun(id, data),
    getTenant: (tenantId) => storage.getTenant(tenantId),
    listTenantsWithFinalizedRunsInPeriod: (s, e) => payrollStorage.listTenantsWithFinalizedRunsInPeriod(s, e),
    getTaxRequirements: (tid, y, q) => payrollStorage.getTaxRequirements(tid, y, q),
    getAchOriginator: (tid) => payrollStorage.getAchOriginator(tid),
    listPayrollAdminRecipients: (tid) => payrollStorage.listPayrollAdminRecipients(tid),
    hasTaxReminderBeenSent: (tid, y, q, stage) => payrollStorage.hasTaxReminderBeenSent(tid, y, q, stage),
    recordTaxReminderSent: (tid, y, q, stage, details, actorId) =>
      payrollStorage.recordTaxReminderSent(tid, y, q, stage, details, actorId),
    notifyUser: notify,
    sendEmail: (params) => emailService.sendEmail(params),
    getAppUrl: defaultGetAppUrl,
  };
}

function computeDaysUntil(asOfDate: string, dueDate: string): number {
  const parse = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((parse(dueDate) - parse(asOfDate)) / 86_400_000);
}

/**
 * Evaluate unpaid prior-quarter payroll tax obligations and email payroll admins.
 * Accepts optional dependency overrides so unit tests can exercise the full
 * orchestration flow without a live database or SMTP server.
 */
export async function runPayrollTaxReminders(
  options: PayrollTaxReminderRunOptions = {},
  depsOverride?: Partial<PayrollTaxReminderDeps>,
): Promise<PayrollTaxReminderRunResult> {
  const deps: PayrollTaxReminderDeps = { ...defaultDeps(), ...depsOverride };
  const triggeredBy = options.triggeredBy ?? 'scheduled';
  const asOfDate = options.asOfDate ?? getTodayEasternDate();
  const force = Boolean(options.force);
  const dryRun = Boolean(options.dryRun);

  let taxYear: number;
  let quarter: number;
  let dueDate: string;
  let daysUntilDue: number;
  let stage: string | null;

  if (options.taxYear != null && options.quarter != null) {
    taxYear = options.taxYear;
    quarter = options.quarter;
    dueDate = getQuarterlyDueDate(taxYear, quarter);
    daysUntilDue = computeDaysUntil(asOfDate, dueDate);
    stage = force ? 'manual' : getPriorCompletedQuarter(asOfDate).stage;
  } else {
    const target = getPriorCompletedQuarter(asOfDate);
    taxYear = target.taxYear;
    quarter = target.quarter;
    dueDate = target.dueDate;
    daysUntilDue = target.daysUntilDue;
    stage = force ? 'manual' : target.stage;
  }

  const effectiveStage = stage ?? 'outside_window';
  const baseResult: PayrollTaxReminderRunResult = {
    taxYear,
    quarter,
    dueDate,
    daysUntilDue,
    stage: effectiveStage,
    tenantsChecked: 0,
    remindersSent: 0,
    emailsSent: 0,
    skipped: 0,
    errors: 0,
    outcomes: [],
  };

  // Track system-wide scheduled runs (and explicit admin Scheduled Jobs runs) in scheduled_job_runs.
  let jobRunId: string | null = null;
  if (!dryRun && (!options.tenantId || options.recordJobRun)) {
    try {
      const jobRun = await deps.createScheduledJobRun({
        tenantId: options.tenantId ?? null,
        jobType: 'payroll_tax_reminder',
        status: 'running',
        triggeredBy,
        triggeredByUserId: options.triggeredByUserId ?? null,
      });
      jobRunId = jobRun.id;
    } catch (err) {
      console.warn('[PAYROLL-TAX-REMINDERS] Unable to create scheduled_job_runs record:', err);
    }
  }

  const finishJobRun = async (status: 'completed' | 'failed', summary: Record<string, any>, errorMessage?: string) => {
    if (!jobRunId) return;
    try {
      await deps.updateScheduledJobRun(jobRunId, {
        status,
        completedAt: new Date(),
        resultSummary: summary,
        ...(errorMessage ? { errorMessage } : {}),
      });
    } catch (err) {
      console.warn('[PAYROLL-TAX-REMINDERS] Unable to update scheduled_job_runs record:', err);
    }
  };

  try {
    if (!force && !options.tenantId) {
      const enabled = await deps.getSystemSettingValue('PAYROLL_TAX_REMINDERS_ENABLED', 'true');
      if (enabled !== 'true') {
        const res = { ...baseResult, reason: 'Reminders disabled' };
        await finishJobRun('completed', {
          taxYear, quarter, dueDate, daysUntilDue, stage: effectiveStage,
          remindersSent: 0, emailsSent: 0, reason: res.reason,
        });
        return res;
      }
    }

    if (!force && !stage) {
      const res = {
        ...baseResult,
        reason: `Outside 14-day reminder window (${daysUntilDue} days until ${dueDate})`,
      };
      await finishJobRun('completed', {
        taxYear, quarter, dueDate, daysUntilDue, stage: effectiveStage,
        remindersSent: 0, emailsSent: 0, reason: res.reason,
      });
      return res;
    }

    const { startDate, endDate } = quarterDateWindow(taxYear, quarter);
    let candidateTenants: Array<{ tenantId: string; tenantName: string }>;
    if (options.tenantId) {
      const tenant = await deps.getTenant(options.tenantId);
      candidateTenants = [{
        tenantId: options.tenantId,
        tenantName: tenant?.name || 'Employer',
      }];
    } else {
      candidateTenants = await deps.listTenantsWithFinalizedRunsInPeriod(startDate, endDate);
    }

    baseResult.tenantsChecked = candidateTenants.length;
    const appUrl = deps.getAppUrl().replace(/\/+$/, '');
    const taxFormsPath = `/payroll/tax-forms?year=${taxYear}&quarter=${quarter}`;
    const taxFormsUrl = `${appUrl}${taxFormsPath}`;

    for (const tenant of candidateTenants) {
      try {
        if (!force && stage) {
          const alreadySent = await deps.hasTaxReminderBeenSent(tenant.tenantId, taxYear, quarter, stage);
          if (alreadySent) {
            baseResult.skipped++;
            baseResult.outcomes.push({
              tenantId: tenant.tenantId,
              tenantName: tenant.tenantName,
              status: 'skipped',
              reason: `Reminder already sent for stage ${stage}`,
              recipientCount: 0,
              emailsSent: 0,
            });
            continue;
          }
        }

        const report = await deps.getTaxRequirements(tenant.tenantId, taxYear, quarter);
        const summary: UnpaidTaxObligationsSummary | null = extractUnpaidTaxObligations(report);
        if (!summary) {
          baseResult.skipped++;
          baseResult.outcomes.push({
            tenantId: tenant.tenantId,
            tenantName: tenant.tenantName,
            status: 'skipped',
            reason: 'No unpaid quarterly tax obligations',
            recipientCount: 0,
            emailsSent: 0,
          });
          continue;
        }

        const recipients = await deps.listPayrollAdminRecipients(tenant.tenantId);
        if (recipients.length === 0) {
          baseResult.skipped++;
          baseResult.outcomes.push({
            tenantId: tenant.tenantId,
            tenantName: tenant.tenantName,
            status: 'skipped',
            reason: 'No active payroll admins with email addresses',
            recipientCount: 0,
            emailsSent: 0,
            federalUnpaidBalanceCents: summary.federalUnpaidBalanceCents,
            stateUnpaidBalanceCents: summary.stateUnpaidBalanceCents,
            totalUnpaidBalanceCents: summary.totalUnpaidBalanceCents,
          });
          continue;
        }

        const ach = await deps.getAchOriginator(tenant.tenantId).catch(() => undefined);
        const displayTenantName = ach?.companyName || tenant.tenantName || 'Employer';

        if (dryRun) {
          baseResult.outcomes.push({
            tenantId: tenant.tenantId,
            tenantName: displayTenantName,
            status: 'dry_run',
            recipientCount: recipients.length,
            emailsSent: 0,
            federalUnpaidBalanceCents: summary.federalUnpaidBalanceCents,
            stateUnpaidBalanceCents: summary.stateUnpaidBalanceCents,
            totalUnpaidBalanceCents: summary.totalUnpaidBalanceCents,
          });
          continue;
        }

        let tenantEmailsSent = 0;
        let deliveredToAny = false;
        const entityRef = `payroll_tax:${taxYear}-Q${quarter}:${effectiveStage}`;

        for (const recipient of recipients) {
          try {
            const email = renderTaxDueReminderEmail({
              tenantName: displayTenantName,
              recipientName: recipient.name,
              summary,
              dueDate,
              daysUntilDue,
              taxFormsUrl,
            });

            await deps.notifyUser({
              userId: recipient.userId,
              tenantId: tenant.tenantId,
              type: 'payroll_tax_reminder',
              title: email.subject,
              body: email.textSummary,
              entityRef,
              link: taxFormsPath,
              emailFn: async () => {
                await deps.sendEmail({
                  to: { email: recipient.email, name: recipient.name },
                  subject: email.subject,
                  body: email.html,
                });
                tenantEmailsSent++;
              },
            });
            deliveredToAny = true;
          } catch (notifyErr) {
            baseResult.errors++;
            console.error(
              `[PAYROLL-TAX-REMINDERS] Failed to notify ${recipient.email} (tenant ${tenant.tenantId}):`,
              notifyErr,
            );
          }
        }

        if (!deliveredToAny) {
          baseResult.skipped++;
          baseResult.outcomes.push({
            tenantId: tenant.tenantId,
            tenantName: displayTenantName,
            status: 'error',
            reason: 'All recipient notifications failed',
            recipientCount: recipients.length,
            emailsSent: 0,
            federalUnpaidBalanceCents: summary.federalUnpaidBalanceCents,
            stateUnpaidBalanceCents: summary.stateUnpaidBalanceCents,
            totalUnpaidBalanceCents: summary.totalUnpaidBalanceCents,
          });
          continue;
        }

        await deps.recordTaxReminderSent(
          tenant.tenantId,
          taxYear,
          quarter,
          effectiveStage,
          {
            taxYear,
            quarter,
            dueDate,
            daysUntilDue,
            stage: effectiveStage,
            triggeredBy,
            recipientCount: recipients.length,
            emailsSent: tenantEmailsSent,
            recipientEmails: recipients.map(r => r.email),
            federalUnpaidBalanceCents: summary.federalUnpaidBalanceCents,
            stateUnpaidBalanceCents: summary.stateUnpaidBalanceCents,
            totalUnpaidBalanceCents: summary.totalUnpaidBalanceCents,
            unpaidAgencies: summary.unpaidRows.map(r => ({
              bucket: r.agencyBucket,
              shortName: r.shortName,
              balanceCents: r.balanceCents,
            })),
          },
          options.triggeredByUserId ?? null,
        );

        baseResult.remindersSent++;
        baseResult.emailsSent += tenantEmailsSent;
        baseResult.outcomes.push({
          tenantId: tenant.tenantId,
          tenantName: displayTenantName,
          status: 'sent',
          recipientCount: recipients.length,
          emailsSent: tenantEmailsSent,
          federalUnpaidBalanceCents: summary.federalUnpaidBalanceCents,
          stateUnpaidBalanceCents: summary.stateUnpaidBalanceCents,
          totalUnpaidBalanceCents: summary.totalUnpaidBalanceCents,
        });
      } catch (tenantErr) {
        baseResult.errors++;
        console.error(
          `[PAYROLL-TAX-REMINDERS] Error processing tenant ${tenant.tenantId}:`,
          tenantErr,
        );
        baseResult.outcomes.push({
          tenantId: tenant.tenantId,
          tenantName: tenant.tenantName,
          status: 'error',
          reason: tenantErr instanceof Error ? tenantErr.message : String(tenantErr),
          recipientCount: 0,
          emailsSent: 0,
        });
      }
    }

    await finishJobRun(
      baseResult.errors > 0 && baseResult.remindersSent === 0 ? 'failed' : 'completed',
      {
        taxYear,
        quarter,
        dueDate,
        daysUntilDue,
        stage: effectiveStage,
        tenantsChecked: baseResult.tenantsChecked,
        remindersSent: baseResult.remindersSent,
        emailsSent: baseResult.emailsSent,
        skipped: baseResult.skipped,
        errors: baseResult.errors,
      },
    );

    return baseResult;
  } catch (err: any) {
    console.error('[PAYROLL-TAX-REMINDERS] Job failed:', err);
    await finishJobRun(
      'failed',
      { taxYear, quarter, dueDate, daysUntilDue, stage: effectiveStage },
      err?.message || 'Unknown error',
    );
    return { ...baseResult, errors: baseResult.errors + 1 };
  }
}

/**
 * Start the daily quarterly payroll tax due-date reminder scheduler.
 * Runs daily at 08:30 AM America/New_York; only sends reminders during the
 * 14-day window preceding April 30, July 31, October 31, and January 31.
 */
export async function startPayrollTaxReminderScheduler(): Promise<void> {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }

  scheduledTask = cron.schedule(
    '30 8 * * *',
    async () => {
      console.log('[PAYROLL-TAX-REMINDERS] Daily check triggered');
      const result = await runPayrollTaxReminders({ triggeredBy: 'scheduled' });
      console.log(
        `[PAYROLL-TAX-REMINDERS] Complete (${result.taxYear} Q${result.quarter}, due ${result.dueDate}, stage=${result.stage}): ` +
        `checked=${result.tenantsChecked}, sent=${result.remindersSent}, emails=${result.emailsSent}, skipped=${result.skipped}, errors=${result.errors}`,
      );
    },
    { timezone: 'America/New_York' },
  );

  console.log('[PAYROLL-TAX-REMINDERS] Scheduler started (runs daily at 08:30 ET)');
}

export function stopPayrollTaxReminderScheduler(): void {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
    console.log('[PAYROLL-TAX-REMINDERS] Scheduler stopped');
  }
}
