import type { StoredAlarmDefinition } from './alarmStorage';

interface AlarmDiagnosticObservation {
  native: boolean;
  queueSafeToRefill?: boolean;
  journalRecovery: 'complete' | 'incomplete' | 'reset_pending' | 'failed';
  snoozeRecoveryComplete?: boolean;
  nowMs?: number;
  alarms?: readonly Pick<StoredAlarmDefinition, 'enabled' | 'cycles'>[];
}

export function summarizeAlarmDiagnostics(
  development: boolean,
  optIn: string | undefined,
  observation: AlarmDiagnosticObservation,
) {
  if (!development || optIn !== '1') {
    return null;
  }

  const { alarms, nowMs } = observation;
  const enabled = alarms?.filter((alarm) => alarm.enabled);
  const storedCoverage = !enabled || nowMs === undefined
    ? 'unknown'
    : enabled.length === 0
      ? 'off'
      : enabled.every((alarm) => alarm.cycles.some((cycle) =>
        (cycle.phase === 'armed' || cycle.phase === 'step_candidate') &&
        cycle.dueAtMs > nowMs))
        ? 'present'
        : 'gap';

  return {
    notificationQueueCapability: observation.native ? 'native_api' : 'unavailable',
    storedCoverage,
    refillGate: observation.queueSafeToRefill === undefined
      ? 'unchecked'
      : observation.queueSafeToRefill ? 'open' : 'blocked',
    journalRecovery: observation.journalRecovery === 'complete' &&
      observation.snoozeRecoveryComplete === false
      ? 'incomplete'
      : observation.journalRecovery,
  };
}
