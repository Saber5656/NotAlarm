import { getSnoozeIds } from './snooze';
import type {
  AlarmCancellationCompletion,
  StoredAlarm,
  StoredAlarmDefinition,
} from './alarmStorage';
import { AppError } from './errorCatalog';

export interface AlarmCancellationGateway {
  cancelScheduled(notificationId: string | undefined): Promise<void>;
  dismissDelivered(notificationId: string | undefined): Promise<void>;
}

export type AlarmCancellationCheckpoint = (
  alarms: StoredAlarmDefinition[],
) => Promise<void>;

interface CancelAlarmDefinitionInput {
  alarms: StoredAlarmDefinition[];
  alarmId: string;
  completion: AlarmCancellationCompletion;
  targetCycleIds?: readonly string[];
  gateway: AlarmCancellationGateway;
  checkpoint: AlarmCancellationCheckpoint;
  recoveryNow?: () => number;
}

// A failed storage write must not erase what this process verified in the OS.
const confirmedRemovals = new WeakMap<AlarmCancellationGateway, Set<string>>();

function isUnhandledCycle(cycle: StoredAlarm): boolean {
  return (
    cycle.phase === 'armed' ||
    cycle.phase === 'step_candidate' ||
    cycle.phase === 'ringing' ||
    cycle.phase === 'snoozed' ||
    cycle.phase === 'missed'
  );
}

function updateTarget(
  alarms: StoredAlarmDefinition[],
  alarmId: string,
  update: (alarm: StoredAlarmDefinition) => StoredAlarmDefinition | null,
): StoredAlarmDefinition[] {
  return alarms.flatMap((alarm) => {
    if (alarm.id !== alarmId) {
      return [alarm];
    }
    const updated = update(alarm);
    return updated ? [updated] : [];
  });
}

async function dismissBestEffort(
  gateway: AlarmCancellationGateway,
  notificationId: string | undefined,
): Promise<void> {
  try {
    await gateway.dismissDelivered(notificationId);
  } catch {
    // Scheduled-notification truth is authoritative. A stale delivered banner
    // must not make a successfully cancelled alarm eligible for rescheduling.
  }
}

export async function cancelAlarmDefinitionWithCheckpoints({
  alarms,
  alarmId,
  completion,
  targetCycleIds,
  gateway,
  checkpoint,
  recoveryNow,
}: CancelAlarmDefinitionInput): Promise<StoredAlarmDefinition[]> {
  const target = alarms.find((alarm) => alarm.id === alarmId);
  if (!target) {
    throw new AppError('ALARM_NOT_FOUND');
  }

  let next = alarms;
  const cycleIds = targetCycleIds
    ? [...new Set(targetCycleIds)]
    : target.cycles.map((cycle) => cycle.cycleId);

  if (cycleIds.length === 0) {
    if (target.cycles.length > 0) {
      return next;
    }
    next = updateTarget(next, alarmId, (alarm) =>
      completion === 'delete'
        ? null
        : { ...alarm, enabled: false, cycles: [] },
    );
    await checkpoint(next);
    return next;
  }

  const hasMatchingCycle = target.cycles.some((cycle) =>
    cycleIds.includes(cycle.cycleId),
  );
  if (!hasMatchingCycle) {
    return next;
  }

  let confirmed = confirmedRemovals.get(gateway);
  if (!confirmed) {
    confirmed = new Set();
    confirmedRemovals.set(gateway, confirmed);
  }
  let uncertain = false;
  for (const cycleId of cycleIds) {
    const currentTarget = next.find((alarm) => alarm.id === alarmId);
    const cycle = currentTarget?.cycles.find(
      (candidate) => candidate.cycleId === cycleId,
    );
    if (!cycle) {
      continue;
    }

    const proofKey = JSON.stringify([alarmId, cycleId, cycle.mainAlarmId]);
    if (
      recoveryNow &&
      isUnhandledCycle(cycle) &&
      (cycle.snooze || !confirmed.has(proofKey))
    ) {
      // Once due, absence from the scheduled queue could mean delivery.
      // Leave the whole occurrence intact unless removal was already proven.
      if (cycle.dueAtMs <= recoveryNow()) {
        uncertain = true;
        continue;
      }
      await gateway.cancelScheduled(cycle.mainAlarmId);
      if (cycle.dueAtMs <= recoveryNow()) {
        uncertain = true;
        continue;
      }
      confirmed.add(proofKey);
    }

    if (cycle.checkInNotificationId) {
      await gateway.cancelScheduled(cycle.checkInNotificationId);
      next = updateTarget(next, alarmId, (alarm) => ({
        ...alarm,
        cycles: alarm.cycles.map((candidate) =>
          candidate.cycleId === cycleId
            ? { ...candidate, checkInNotificationId: undefined }
            : candidate,
        ),
      }));
      await checkpoint(next);
      await dismissBestEffort(gateway, cycle.checkInNotificationId);
    }

    const snoozeIds = getSnoozeIds(cycle);
    if (snoozeIds.length > 0) {
      // The snooze would otherwise ring for an alarm the user removed. Once
      // it is cancelled the occurrence must not look snoozed any more.
      for (const snoozeId of snoozeIds) {
        await gateway.cancelScheduled(snoozeId);
      }
      next = updateTarget(next, alarmId, (alarm) => ({
        ...alarm,
        cycles: alarm.cycles.map((candidate) => {
          if (candidate.cycleId !== cycleId) {
            return candidate;
          }
          const { snooze: _snooze, ...rest } = candidate;
          return { ...rest, phase: 'dismissed' as const };
        }),
      }));
      await checkpoint(next);
      for (const snoozeId of snoozeIds) {
        await dismissBestEffort(gateway, snoozeId);
      }
    }

    if (!confirmed.has(proofKey)) {
      await gateway.cancelScheduled(cycle.mainAlarmId);
      if (Date.now() < cycle.dueAtMs) {
        confirmed.add(proofKey);
      }
    }
    next = updateTarget(next, alarmId, (alarm) => {
      const remainingCycles = alarm.cycles.filter(
        (candidate) => candidate.cycleId !== cycleId,
      );
      if (remainingCycles.length > 0) {
        return { ...alarm, cycles: remainingCycles };
      }
      if (completion === 'delete') {
        return null;
      }
      return { ...alarm, enabled: false, cycles: [] };
    });
    await checkpoint(next);
    confirmed.delete(proofKey);
    await dismissBestEffort(gateway, cycle.mainAlarmId);
  }

  if (uncertain) {
    throw new AppError('CANCEL_RECOVERY_INCOMPLETE');
  }
  return next;
}
