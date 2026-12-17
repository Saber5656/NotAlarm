export const STEP_THRESHOLD = 100;
export const CHECK_IN_LEAD_MS = 60_000;
export const MIN_ARM_LEAD_MS = 10_000;
/** Steps count as wake evidence only from this long before the due time. */
export const STEP_WINDOW_LEAD_MS = 60 * 60_000;

/**
 * The minimum immutable identity and timing data needed to decide whether a
 * scheduled alarm may be cancelled.
 */
export interface AlarmRecord {
  cycleId: string;
  mainAlarmId: string;
  checkInNotificationId?: string;
  armedAtMs: number;
  dueAtMs: number;
  /**
   * The stored start of this cycle's step window. It only moves later, for
   * example when another suppression already used the steps before it.
   */
  stepCountFromMs?: number;
}

export interface ExplicitAwakeConfirmation {
  kind: "EXPLICIT_AWAKE_CONFIRMATION";
  cycleId: string;
  mainAlarmId: string;
  checkInNotificationId: string;
  confirmedAtMs: number;
}

/**
 * The user explicitly chose to skip exactly one occurrence from inside the app.
 * It carries the occurrence it was shown for, so a stale dialog can never be
 * applied to a different cycle. It is not a notification check-in and carries
 * no step data.
 */
export interface UserSkipEvidence {
  kind: "USER_SKIP_THIS_OCCURRENCE";
  cycleId: string;
  mainAlarmId: string;
  dueAtMs: number;
  requestedAtMs: number;
}

export type StepEvidence =
  | {
      kind: "STEP_MONITORING";
      observedAtMs: number;
      steps: number;
      /** The instant from which `steps` was counted. */
      countedFromMs: number;
    }
  | {
      kind: "STEP_THRESHOLD_REACHED";
      observedAtMs: number;
      steps: number;
      /** The instant from which `steps` was counted. */
      countedFromMs: number;
    }
  | {
      kind: "ERROR";
      reason: "INVALID_STEP_SAMPLE";
    };

export type WakeEvidence =
  | ExplicitAwakeConfirmation
  | UserSkipEvidence
  | StepEvidence
  | { kind: "UNKNOWN" }
  | { kind: "ERROR"; reason: string };

export interface SuppressionWindow {
  readonly evidenceAtMs: number;
  readonly dueAtMs: number;
}

export function suppressionTimeRejection(
  window: SuppressionWindow,
  nowMs: number,
): SuppressionRejectionReason | undefined {
  if (
    !Number.isFinite(nowMs) ||
    !Number.isFinite(window.dueAtMs) ||
    !Number.isFinite(window.evidenceAtMs)
  ) {
    return "INVALID_PROCESSING_TIME";
  }
  if (nowMs >= window.dueAtMs) return "ALARM_DUE_OR_PAST";
  if (nowMs < window.evidenceAtMs) return "CONFIRMATION_IN_FUTURE";
  return undefined;
}

export type SuppressionRejectionReason =
  | "INVALID_ALARM_RECORD"
  | "INVALID_PROCESSING_TIME"
  | "ALARM_DUE_OR_PAST"
  | "NOT_EXPLICIT_CONFIRMATION"
  | "INVALID_STEP_TIME"
  | "STALE_STEP_EVIDENCE"
  | "STEP_AT_OR_AFTER_DUE"
  | "STEP_COUNT_OUTSIDE_WINDOW"
  | "WRONG_CYCLE"
  | "WRONG_MAIN_ALARM"
  | "WRONG_CHECK_IN"
  | "INVALID_CONFIRMATION_TIME"
  | "STALE_CONFIRMATION"
  | "CONFIRMATION_BEFORE_CHECK_IN_WINDOW"
  | "CONFIRMATION_AT_OR_AFTER_DUE"
  | "CONFIRMATION_IN_FUTURE"
  | "WRONG_OCCURRENCE"
  | "SKIP_BEFORE_WINDOW";

export type SuppressionDecision =
  | { canSuppress: true; reason: "CONFIRMED_AWAKE" | "STEP_THRESHOLD_REACHED" | "USER_SKIPPED" }
  | { canSuppress: false; reason: SuppressionRejectionReason };

export type SuppressionOutcome = "SUPPRESSED" | "ALARM_REMAINS_ARMED";

/**
 * Converts pedometer output into wake evidence. Reaching 100 steps is treated
 * as sufficient wake evidence for the active alarm cycle, provided the total
 * was counted inside that cycle's window (checked by `canSuppressAlarm`).
 */
export function classifyStepEvidence(
  steps: number,
  observedAtMs: number,
  countedFromMs: number,
): StepEvidence {
  if (
    !Number.isFinite(steps) ||
    steps < 0 ||
    !Number.isFinite(observedAtMs) ||
    !Number.isFinite(countedFromMs) ||
    observedAtMs < countedFromMs
  ) {
    return { kind: "ERROR", reason: "INVALID_STEP_SAMPLE" };
  }

  return {
    kind: steps >= STEP_THRESHOLD ? "STEP_THRESHOLD_REACHED" : "STEP_MONITORING",
    observedAtMs,
    steps,
    countedFromMs,
  };
}

/**
 * Returns the desired time for the single pre-alarm awake check-in.
 */
export function getCheckInAtMs(dueAtMs: number, armedAtMs: number): number {
  const availableLeadMs = dueAtMs - armedAtMs;
  const leadMs = Math.min(CHECK_IN_LEAD_MS, Math.floor(availableLeadMs / 2));
  return dueAtMs - leadMs;
}

/**
 * Fail-closed cancellation policy.
 *
 * A 100-step threshold observation counted inside the cycle's step window, or
 * an explicit confirmation for the exact active cycle, may authorize
 * cancellation. Unknown/error/stale evidence leaves the alarm armed.
 */
export function canSuppressAlarm(
  record: AlarmRecord,
  confirmation: WakeEvidence,
  nowMs: number,
): SuppressionDecision {
  if (!isValidAlarmRecord(record)) {
    return { canSuppress: false, reason: "INVALID_ALARM_RECORD" };
  }

  if (!Number.isFinite(nowMs)) {
    return { canSuppress: false, reason: "INVALID_PROCESSING_TIME" };
  }

  // The due-time race is intentionally won by the alarm.
  if (nowMs >= record.dueAtMs) {
    return { canSuppress: false, reason: "ALARM_DUE_OR_PAST" };
  }

  if (confirmation.kind === "STEP_THRESHOLD_REACHED") {
    if (
      !Number.isFinite(confirmation.observedAtMs) ||
      !Number.isFinite(confirmation.steps)
    ) {
      return { canSuppress: false, reason: "INVALID_STEP_TIME" };
    }
    if (confirmation.observedAtMs < record.armedAtMs) {
      return { canSuppress: false, reason: "STALE_STEP_EVIDENCE" };
    }
    if (confirmation.observedAtMs >= record.dueAtMs) {
      return { canSuppress: false, reason: "STEP_AT_OR_AFTER_DUE" };
    }
    if (confirmation.observedAtMs > nowMs) {
      return { canSuppress: false, reason: "CONFIRMATION_IN_FUTURE" };
    }
    if (!isCountedInsideStepWindow(record, confirmation)) {
      return { canSuppress: false, reason: "STEP_COUNT_OUTSIDE_WINDOW" };
    }
    if (confirmation.steps < STEP_THRESHOLD) {
      return { canSuppress: false, reason: "NOT_EXPLICIT_CONFIRMATION" };
    }
    return { canSuppress: true, reason: "STEP_THRESHOLD_REACHED" };
  }

  if (confirmation.kind === "USER_SKIP_THIS_OCCURRENCE") {
    if (confirmation.cycleId !== record.cycleId) {
      return { canSuppress: false, reason: "WRONG_CYCLE" };
    }
    if (confirmation.mainAlarmId !== record.mainAlarmId) {
      return { canSuppress: false, reason: "WRONG_MAIN_ALARM" };
    }
    if (confirmation.dueAtMs !== record.dueAtMs) {
      return { canSuppress: false, reason: "WRONG_OCCURRENCE" };
    }
    if (!Number.isFinite(confirmation.requestedAtMs)) {
      return { canSuppress: false, reason: "INVALID_CONFIRMATION_TIME" };
    }
    if (
      confirmation.requestedAtMs < record.dueAtMs - STEP_WINDOW_LEAD_MS ||
      confirmation.requestedAtMs < record.armedAtMs
    ) {
      return { canSuppress: false, reason: "SKIP_BEFORE_WINDOW" };
    }
    if (confirmation.requestedAtMs >= record.dueAtMs) {
      return { canSuppress: false, reason: "ALARM_DUE_OR_PAST" };
    }
    if (confirmation.requestedAtMs > nowMs) {
      return { canSuppress: false, reason: "CONFIRMATION_IN_FUTURE" };
    }
    return { canSuppress: true, reason: "USER_SKIPPED" };
  }

  if (confirmation.kind !== "EXPLICIT_AWAKE_CONFIRMATION") {
    return { canSuppress: false, reason: "NOT_EXPLICIT_CONFIRMATION" };
  }

  if (confirmation.cycleId !== record.cycleId) {
    return { canSuppress: false, reason: "WRONG_CYCLE" };
  }

  if (confirmation.mainAlarmId !== record.mainAlarmId) {
    return { canSuppress: false, reason: "WRONG_MAIN_ALARM" };
  }

  if (
    typeof record.checkInNotificationId !== "string" ||
    confirmation.checkInNotificationId !== record.checkInNotificationId
  ) {
    return { canSuppress: false, reason: "WRONG_CHECK_IN" };
  }

  if (!Number.isFinite(confirmation.confirmedAtMs)) {
    return { canSuppress: false, reason: "INVALID_CONFIRMATION_TIME" };
  }

  if (confirmation.confirmedAtMs < record.armedAtMs) {
    return { canSuppress: false, reason: "STALE_CONFIRMATION" };
  }

  if (
    confirmation.confirmedAtMs <
    getCheckInAtMs(record.dueAtMs, record.armedAtMs)
  ) {
    return {
      canSuppress: false,
      reason: "CONFIRMATION_BEFORE_CHECK_IN_WINDOW",
    };
  }

  if (confirmation.confirmedAtMs >= record.dueAtMs) {
    return {
      canSuppress: false,
      reason: "CONFIRMATION_AT_OR_AFTER_DUE",
    };
  }

  if (confirmation.confirmedAtMs > nowMs) {
    return { canSuppress: false, reason: "CONFIRMATION_IN_FUTURE" };
  }

  return { canSuppress: true, reason: "CONFIRMED_AWAKE" };
}

/**
 * An authorized attempt is not a successful suppression until cancellation is
 * confirmed. Errors and false/unknown results keep the alarm armed.
 */
export function finalizeSuppression(
  decision: SuppressionDecision,
  cancellationSucceeded: boolean | undefined,
): SuppressionOutcome {
  return decision.canSuppress && cancellationSucceeded === true
    ? "SUPPRESSED"
    : "ALARM_REMAINS_ARMED";
}

/**
 * Steps walked before the window (for example the previous evening, or for an
 * earlier occurrence) or already used for another suppression (before the
 * stored `stepCountFromMs`) must never count toward this cycle's threshold.
 */
function isCountedInsideStepWindow(
  record: AlarmRecord,
  evidence: { observedAtMs: number; countedFromMs?: unknown },
): boolean {
  const { countedFromMs } = evidence;
  return (
    typeof countedFromMs === "number" &&
    Number.isFinite(countedFromMs) &&
    countedFromMs >= record.dueAtMs - STEP_WINDOW_LEAD_MS &&
    countedFromMs >= record.armedAtMs &&
    (record.stepCountFromMs === undefined ||
      (Number.isFinite(record.stepCountFromMs) &&
        countedFromMs >= record.stepCountFromMs)) &&
    evidence.observedAtMs >= countedFromMs
  );
}

function isValidAlarmRecord(record: AlarmRecord): boolean {
  return (
    typeof record.cycleId === "string" &&
    record.cycleId.length > 0 &&
    typeof record.mainAlarmId === "string" &&
    record.mainAlarmId.length > 0 &&
    Number.isFinite(record.armedAtMs) &&
    Number.isFinite(record.dueAtMs) &&
    record.dueAtMs - record.armedAtMs >= MIN_ARM_LEAD_MS
  );
}
