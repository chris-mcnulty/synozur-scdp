import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/payroll-format";
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCircle2,
  Eye,
  Loader2,
  Mail,
  Send,
  Users,
} from "lucide-react";

export interface UnpaidAgencyItem {
  agencyBucket: string;
  shortName: string;
  jurisdiction: "federal" | "state";
  formReference: string;
  balanceCents: number;
}

export interface TaxReminderRecipient {
  name: string;
  email: string;
  role: string;
}

export interface TaxReminderStatusResponse {
  taxYear: number;
  quarter: number;
  dueDate: string;
  daysUntilDue: number;
  inReminderWindow: boolean;
  stage: string | null;
  hasUnpaidObligations: boolean;
  federalUnpaidBalanceCents: number;
  stateUnpaidBalanceCents: number;
  totalUnpaidBalanceCents: number;
  unpaidAgencies: UnpaidAgencyItem[];
  recipientCount: number;
  recipients?: TaxReminderRecipient[];
  lastSentAt: string | null;
  lastSentDetails: {
    triggeredBy?: string;
    stage?: string;
    recipientCount?: number;
    emailsSent?: number;
    recipientEmails?: string[];
  } | null;
}

interface TenantReminderOutcome {
  tenantId: string;
  tenantName: string;
  status: "sent" | "dry_run" | "skipped" | "error";
  reason?: string;
  recipientCount: number;
  emailsSent: number;
  federalUnpaidBalanceCents?: number;
  stateUnpaidBalanceCents?: number;
  totalUnpaidBalanceCents?: number;
}

interface TaxReminderSendResponse {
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

interface Props {
  activeYear?: string;
  activeQuarter?: string;
  onJumpToQuarter?: (year: string, quarter: string) => void;
}

function getUrgencyMeta(daysUntilDue: number) {
  if (daysUntilDue < 0) {
    const overdue = Math.abs(daysUntilDue);
    return {
      containerClass:
        "border-red-300 bg-red-50/70 dark:border-red-900 dark:bg-red-950/30",
      iconClass: "text-red-600 dark:text-red-400",
      badgeClass:
        "bg-red-100 text-red-800 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-800",
      label: `Overdue by ${overdue} ${overdue === 1 ? "day" : "days"}`,
      isUrgent: true,
    };
  }
  if (daysUntilDue === 0) {
    return {
      containerClass:
        "border-red-300 bg-red-50/70 dark:border-red-900 dark:bg-red-950/30",
      iconClass: "text-red-600 dark:text-red-400",
      badgeClass:
        "bg-red-100 text-red-800 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-800",
      label: "Due today",
      isUrgent: true,
    };
  }
  if (daysUntilDue <= 14) {
    return {
      containerClass:
        "border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30",
      iconClass: "text-amber-600 dark:text-amber-400",
      badgeClass:
        "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800",
      label: `Due in ${daysUntilDue} ${daysUntilDue === 1 ? "day" : "days"}`,
      isUrgent: true,
    };
  }
  return {
    containerClass:
      "border-blue-200 bg-blue-50/60 dark:border-blue-900 dark:bg-blue-950/30",
    iconClass: "text-blue-600 dark:text-blue-400",
    badgeClass:
      "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800",
    label: `Due in ${daysUntilDue} days`,
    isUrgent: false,
  };
}

export function TaxDeadlineBanner({
  activeYear,
  activeQuarter,
  onJumpToQuarter,
}: Props) {
  const { toast } = useToast();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewResult, setPreviewResult] = useState<TaxReminderSendResponse | null>(null);

  const { data: status } = useQuery<TaxReminderStatusResponse>({
    queryKey: ["/api/payroll/tax-reminders/status"],
  });

  const previewMutation = useMutation({
    mutationFn: async () => {
      if (!status) throw new Error("Reminder status not loaded");
      return apiRequest("/api/payroll/tax-reminders/send", {
        method: "POST",
        body: JSON.stringify({
          year: status.taxYear,
          quarter: status.quarter,
          dryRun: true,
        }),
      }) as Promise<TaxReminderSendResponse>;
    },
    onSuccess: (data) => {
      setPreviewResult(data);
      setPreviewOpen(true);
    },
    onError: (err: any) => {
      toast({
        title: "Could not load reminder preview",
        description: err?.message || "Unexpected error",
        variant: "destructive",
      });
    },
  });

  const sendMutation = useMutation({
    mutationFn: async () => {
      if (!status) throw new Error("Reminder status not loaded");
      return apiRequest("/api/payroll/tax-reminders/send", {
        method: "POST",
        body: JSON.stringify({
          year: status.taxYear,
          quarter: status.quarter,
          dryRun: false,
        }),
      }) as Promise<TaxReminderSendResponse>;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({
        queryKey: ["/api/payroll/tax-reminders/status"],
      });
      const outcome = data.outcomes?.[0];
      if (outcome?.status === "sent") {
        toast({
          title: `Q${data.quarter} ${data.taxYear} tax reminder sent`,
          description: `Notified ${outcome.recipientCount} payroll ${outcome.recipientCount === 1 ? "admin" : "admins"} (${outcome.emailsSent} ${outcome.emailsSent === 1 ? "email" : "emails"} delivered).`,
        });
        setPreviewOpen(false);
      } else if (outcome?.status === "skipped") {
        toast({
          title: "Reminder skipped",
          description: outcome.reason || "No reminder was sent.",
        });
      } else {
        toast({
          title: "Reminder could not be delivered",
          description: outcome?.reason || data.reason || "Delivery failed.",
          variant: "destructive",
        });
      }
    },
    onError: (err: any) => {
      toast({
        title: "Failed to send tax reminder",
        description: err?.message || "Unexpected error",
        variant: "destructive",
      });
    },
  });

  if (!status || !status.hasUnpaidObligations) {
    return null;
  }

  const urgency = getUrgencyMeta(status.daysUntilDue);
  const alreadyViewingTarget =
    activeYear === String(status.taxYear) &&
    activeQuarter === String(status.quarter);
  const noRecipients = status.recipientCount === 0;
  const triggerLabel =
    status.lastSentDetails?.triggeredBy === "manual"
      ? "manual"
      : status.lastSentDetails?.triggeredBy === "scheduled"
        ? "scheduled"
        : null;
  const previewOutcome = previewResult?.outcomes?.[0];

  return (
    <>
      <div
        className={`rounded-lg border p-4 space-y-3 ${urgency.containerClass}`}
        role="status"
        data-testid="banner-tax-deadline"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className={`mt-0.5 shrink-0 ${urgency.iconClass}`}>
              {urgency.isUrgent ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <CalendarClock className="h-5 w-5" />
              )}
            </div>
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  Q{status.quarter} {status.taxYear} Payroll Tax Deadline —{" "}
                  {fmtDate(status.dueDate)}
                </h2>
                <Badge
                  variant="outline"
                  className={urgency.badgeClass}
                  data-testid="badge-tax-deadline-urgency"
                >
                  {urgency.label}
                </Badge>
                {status.inReminderWindow && (
                  <Badge variant="secondary" className="text-[11px] gap-1">
                    <Bell className="h-3 w-3" />
                    Auto-reminders active
                  </Badge>
                )}
              </div>

              <div className="text-sm text-foreground/90 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                <span>
                  Remaining unpaid:{" "}
                  <strong data-testid="text-tax-deadline-total-unpaid">
                    {fmtMoney(status.totalUnpaidBalanceCents)}
                  </strong>
                </span>
                {status.federalUnpaidBalanceCents > 0 && (
                  <span className="text-xs text-muted-foreground">
                    Federal: {fmtMoney(status.federalUnpaidBalanceCents)}
                  </span>
                )}
                {status.stateUnpaidBalanceCents > 0 && (
                  <span className="text-xs text-muted-foreground">
                    State: {fmtMoney(status.stateUnpaidBalanceCents)}
                  </span>
                )}
              </div>

              {status.unpaidAgencies.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {status.unpaidAgencies.map((agency) => (
                    <span
                      key={agency.agencyBucket}
                      className="inline-flex items-center gap-1 rounded bg-background/80 border px-2 py-0.5 text-xs tabular-nums"
                    >
                      <span className="font-medium">{agency.shortName}</span>
                      <span className="text-muted-foreground">
                        {fmtMoney(agency.balanceCents)}
                      </span>
                    </span>
                  ))}
                </div>
              )}

              <div
                className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-0.5"
                data-testid="text-tax-reminder-last-sent"
              >
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3.5 w-3.5" />
                  {status.lastSentAt ? (
                    <>
                      Last reminder sent{" "}
                      <span className="font-medium text-foreground/80">
                        {fmtDateTime(status.lastSentAt)}
                      </span>
                      {triggerLabel ? ` (${triggerLabel})` : ""}
                    </>
                  ) : (
                    <>No reminder sent yet for Q{status.quarter} {status.taxYear}</>
                  )}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" />
                  {status.recipientCount}{" "}
                  {status.recipientCount === 1 ? "payroll admin" : "payroll admins"}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onJumpToQuarter && !alreadyViewingTarget && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onJumpToQuarter(String(status.taxYear), String(status.quarter))
                }
                data-testid="btn-jump-prior-quarter"
              >
                View Q{status.quarter} {status.taxYear}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={previewMutation.isPending || sendMutation.isPending}
              onClick={() => previewMutation.mutate()}
              data-testid="btn-preview-tax-reminder"
            >
              {previewMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Eye className="h-3.5 w-3.5 mr-1.5" />
              )}
              Preview Reminder
            </Button>
            <Button
              size="sm"
              disabled={
                noRecipients ||
                sendMutation.isPending ||
                previewMutation.isPending
              }
              onClick={() => sendMutation.mutate()}
              data-testid="btn-send-tax-reminder"
            >
              {sendMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5 mr-1.5" />
              )}
              Send Reminder
            </Button>
          </div>
        </div>
      </div>

      {/* Reminder Preview & Send Confirmation Dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent
          className="sm:max-w-lg"
          data-testid="dialog-tax-reminder-preview"
        >
          <DialogHeader>
            <DialogTitle>
              Q{status.quarter} {status.taxYear} Tax Deadline Reminder Preview
            </DialogTitle>
            <DialogDescription>
              Dry-run check for the {fmtDate(status.dueDate)} filing and deposit
              deadline. No email has been sent yet.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1 text-sm">
            {previewOutcome?.status === "dry_run" ? (
              <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Ready to send to {previewOutcome.recipientCount} payroll{" "}
                  {previewOutcome.recipientCount === 1 ? "admin" : "admins"} (
                  {previewOutcome.tenantName}).
                </span>
              </div>
            ) : previewOutcome?.status === "skipped" ? (
              <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{previewOutcome.reason || "Reminder would be skipped."}</span>
              </div>
            ) : null}

            {/* Unpaid agency breakdown */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">
                Unpaid agency obligations included in reminder
              </div>
              <div className="rounded-md border divide-y">
                {status.unpaidAgencies.map((agency) => (
                  <div
                    key={agency.agencyBucket}
                    className="flex items-center justify-between px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-medium text-foreground">
                        {agency.shortName}{" "}
                        <span className="text-muted-foreground font-normal">
                          ({agency.jurisdiction === "federal" ? "Federal" : "State"})
                        </span>
                      </div>
                      <div className="text-muted-foreground">
                        {agency.formReference}
                      </div>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {fmtMoney(agency.balanceCents)}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between px-3 py-2 bg-muted/40 text-xs font-semibold">
                  <span>Total Remaining Balance</span>
                  <span className="tabular-nums">
                    {fmtMoney(
                      previewOutcome?.totalUnpaidBalanceCents ??
                        status.totalUnpaidBalanceCents,
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Recipients */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">
                Recipients ({status.recipientCount})
              </div>
              {status.recipients && status.recipients.length > 0 ? (
                <div className="rounded-md border divide-y max-h-40 overflow-y-auto">
                  {status.recipients.map((r) => (
                    <div
                      key={r.email}
                      className="flex items-center justify-between px-3 py-1.5 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-foreground">
                          {r.name}
                        </span>{" "}
                        <span className="text-muted-foreground">
                          &lt;{r.email}&gt;
                        </span>
                      </div>
                      <Badge variant="secondary" className="text-[10px] shrink-0 ml-2">
                        {r.role}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                  No active payroll admins with email addresses found.
                </div>
              )}
            </div>

            {/* Last sent */}
            <div className="text-xs text-muted-foreground">
              {status.lastSentAt ? (
                <>
                  Last sent: <strong className="text-foreground">{fmtDateTime(status.lastSentAt)}</strong>
                  {triggerLabel ? ` (${triggerLabel})` : ""}
                </>
              ) : (
                <>No prior reminder has been sent for Q{status.quarter} {status.taxYear}.</>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setPreviewOpen(false)}
              disabled={sendMutation.isPending}
            >
              Close
            </Button>
            <Button
              disabled={
                noRecipients ||
                sendMutation.isPending ||
                previewOutcome?.status === "skipped"
              }
              onClick={() => sendMutation.mutate()}
              data-testid="btn-confirm-send-tax-reminder"
            >
              {sendMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
              ) : (
                <Send className="h-4 w-4 mr-1.5" />
              )}
              Send Reminder Now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
