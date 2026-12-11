import { storage } from '../storage.js';
import { getPriorCompletedQuarter } from './payroll-tax-requirements.js';
import { getEasternDateString } from './payroll-tax-reminder-scheduler.js';

interface CatchupResult {
  jobType: string;
  wasOverdue: boolean;
  lastRun: Date | null;
  expectedRunTime: Date | null;
  triggered: boolean;
  error?: string;
}

export async function checkAndRunMissedJobs(): Promise<CatchupResult[]> {
  console.log('[JOB-CATCHUP] Checking for missed scheduled jobs on startup...');
  const results: CatchupResult[] = [];
  const now = new Date();

  try {
    const jobConfigs = [
      {
        jobType: 'expense_reminder',
        getExpectedRun: getExpectedWeeklyRun,
        runJob: async () => {
          const { runAllExpenseReminders } = await import('./expense-reminder-scheduler.js');
          await runAllExpenseReminders('catchup');
        }
      },
      {
        jobType: 'time_reminder',
        getExpectedRun: getExpectedWeeklyRun,
        runJob: async () => {
          const { runTimeReminders } = await import('./time-reminder-scheduler.js');
          await runTimeReminders('catchup');
        }
      },
      {
        jobType: 'planner_sync',
        getExpectedRun: getExpectedPlannerSyncRun,
        runJob: async () => {
          const { runPlannerSyncJob } = await import('./planner-sync-scheduler.js');
          await runPlannerSyncJob('catchup');
        }
      },
      {
        jobType: 'plan_expiration',
        getExpectedRun: getExpectedDailyRun,
        runJob: async () => {
          const { runPlanExpirationCheck } = await import('./plan-expiration-scheduler.js');
          await runPlanExpirationCheck('catchup');
        }
      },
      {
        jobType: 'weekly_digest',
        getExpectedRun: getExpectedWeeklyDigestRun,
        runJob: async () => {
          const { runWeeklyDigestsForAllTenants } = await import('./weekly-digest-scheduler.js');
          await runWeeklyDigestsForAllTenants('catchup');
        }
      },
      {
        jobType: 'payroll_tax_reminder',
        getExpectedRun: getExpectedPayrollTaxReminderRun,
        runJob: async () => {
          const { runPayrollTaxReminders } = await import('./payroll-tax-reminder-scheduler.js');
          await runPayrollTaxReminders({ triggeredBy: 'catchup' });
        }
      }
    ];

    for (const config of jobConfigs) {
      const result: CatchupResult = {
        jobType: config.jobType,
        wasOverdue: false,
        lastRun: null,
        expectedRunTime: null,
        triggered: false
      };

      try {
        const recentRuns = await storage.getScheduledJobRuns({
          jobType: config.jobType,
          limit: 1
        });

        const lastRun = recentRuns[0];
        result.lastRun = lastRun?.startedAt || null;

        const expectedRun = config.getExpectedRun(now, config.jobType);
        result.expectedRunTime = expectedRun;

        if (expectedRun && (!lastRun || lastRun.startedAt < expectedRun)) {
          result.wasOverdue = true;
          
          const overdueMinutes = lastRun 
            ? Math.floor((now.getTime() - expectedRun.getTime()) / 60000)
            : 'never run';
          
          console.log(`[JOB-CATCHUP] ${config.jobType} is overdue (last run: ${lastRun?.startedAt?.toISOString() || 'never'}, expected: ${expectedRun.toISOString()}, overdue by: ${overdueMinutes} minutes)`);
          
          try {
            await config.runJob();
            result.triggered = true;
            console.log(`[JOB-CATCHUP] Successfully triggered catch-up run for ${config.jobType}`);
          } catch (runError: any) {
            result.error = runError.message;
            console.error(`[JOB-CATCHUP] Failed to run ${config.jobType}:`, runError.message);
          }
        } else {
          console.log(`[JOB-CATCHUP] ${config.jobType} is up to date (last run: ${lastRun?.startedAt?.toISOString() || 'never'})`);
        }
      } catch (checkError: any) {
        result.error = checkError.message;
        console.error(`[JOB-CATCHUP] Error checking ${config.jobType}:`, checkError.message);
      }

      results.push(result);
    }
  } catch (err: any) {
    console.error('[JOB-CATCHUP] Fatal error during catch-up check:', err.message);
  }

  const triggered = results.filter(r => r.triggered).length;
  console.log(`[JOB-CATCHUP] Catch-up check complete. Triggered ${triggered} job(s).`);
  
  return results;
}

function getExpectedWeeklyRun(now: Date, jobType: string): Date | null {
  // For weekly jobs (expense/time reminders), we use a conservative approach:
  // Only trigger catch-up if no successful run in the last 8 days
  // This ensures we don't interfere with tenant-specific schedules but still
  // catch cases where the server was down for an extended period
  
  if (jobType !== 'expense_reminder' && jobType !== 'time_reminder') {
    return null;
  }
  
  // Return a date 8 days ago - if the last run is older than this,
  // we'll trigger a catch-up run
  const eightDaysAgo = new Date(now.getTime() - (8 * 24 * 60 * 60 * 1000));
  return eightDaysAgo;
}

function getExpectedDailyRun(now: Date, _jobType: string): Date | null {
  const oneDayAgo = new Date(now.getTime() - (25 * 60 * 60 * 1000));
  return oneDayAgo;
}

function getExpectedPlannerSyncRun(now: Date, _jobType: string): Date | null {
  // Planner sync runs every 30 minutes
  // Return the expected run time as 35 minutes ago (30 min interval + 5 min buffer)
  // The comparison logic checks if lastRun < expectedRun, so we need expectedRun to be
  // the time when a run should have happened if we're overdue
  const intervalWithBuffer = 35 * 60 * 1000; // 35 minutes
  const expectedRun = new Date(now.getTime() - intervalWithBuffer);
  return expectedRun;
}

function getExpectedWeeklyDigestRun(now: Date, _jobType: string): Date | null {
  // Weekly digest: trigger catch-up if no successful run in the last 8 days
  const eightDaysAgo = new Date(now.getTime() - (8 * 24 * 60 * 60 * 1000));
  return eightDaysAgo;
}

function getEasternSlotUtc(year: number, month: number, day: number, hour: number, minute: number): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(guess);
  const gy = Number(parts.find(p => p.type === 'year')?.value);
  const gm = Number(parts.find(p => p.type === 'month')?.value);
  const gd = Number(parts.find(p => p.type === 'day')?.value);
  const gh = Number(parts.find(p => p.type === 'hour')?.value) % 24;
  const gmin = Number(parts.find(p => p.type === 'minute')?.value);
  const offsetMs = guess.getTime() - Date.UTC(gy, gm - 1, gd, gh, gmin);
  return new Date(Date.UTC(year, month - 1, day, hour, minute) + offsetMs);
}

/**
 * Quarterly payroll tax reminders run daily at 08:30 AM America/New_York during
 * the 14-day filing window ahead of Apr 30, Jul 31, Oct 31, and Jan 31.
 * Outside the 14-day window, returns null so startup catch-up is skipped.
 */
export function getExpectedPayrollTaxReminderRun(now: Date, _jobType: string = 'payroll_tax_reminder'): Date | null {
  const easternDate = getEasternDateString(now);
  const target = getPriorCompletedQuarter(easternDate);
  if (!target.stage) {
    return null;
  }

  const [y, m, d] = easternDate.split('-').map(Number);
  const todaySlot = getEasternSlotUtc(y, m, d, 8, 30);
  const fiveMinBufferMs = 5 * 60 * 1000;

  if (now.getTime() >= todaySlot.getTime() + fiveMinBufferMs) {
    return todaySlot;
  }

  // Before today's 08:30 AM ET slot (plus 5-min buffer): check against yesterday's slot.
  return new Date(todaySlot.getTime() - 24 * 60 * 60 * 1000);
}
