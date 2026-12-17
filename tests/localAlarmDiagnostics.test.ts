import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import test from 'node:test';

import { summarizeAlarmDiagnostics } from '../src/localAlarmDiagnostics';

test('diagnostics require both development and explicit opt-in', () => {
  const observation = {
    native: true,
    queueSafeToRefill: true,
    journalRecovery: 'complete' as const,
  };
  assert.equal(summarizeAlarmDiagnostics(false, '1', observation), null);
  assert.equal(summarizeAlarmDiagnostics(true, undefined, observation), null);
  assert.equal(summarizeAlarmDiagnostics(true, 'true', observation), null);
});

test('diagnostics project statuses without copying private fields', () => {
  const observation = {
    native: true,
    queueSafeToRefill: false,
    journalRecovery: 'incomplete' as const,
    nowMs: 100,
    alarms: [{
      enabled: true,
      cycles: [{ phase: 'armed' as const, dueAtMs: 50, cycleId: 'private-id', stepCount: 712,
        alarmId: 'private-alarm', mainAlarmId: 'private-main', armedAtMs: 1,
        stepCandidateRecorded: false }],
    }],
    location: 'private-location',
    payload: 'private-payload',
  };
  assert.deepEqual(summarizeAlarmDiagnostics(true, '1', observation), {
    notificationQueueCapability: 'native_api',
    storedCoverage: 'gap',
    refillGate: 'blocked',
    journalRecovery: 'incomplete',
  });
});

test('snooze recovery failure makes otherwise complete recovery incomplete', () => {
  const observation = {
    native: true,
    queueSafeToRefill: true,
    journalRecovery: 'complete' as const,
    snoozeRecoveryComplete: false,
  };
  assert.equal(summarizeAlarmDiagnostics(true, '1', observation)?.journalRecovery, 'incomplete');
});

test('synthetic benchmark measures resume and clock tick at each history checkpoint', () => {
  const output = execFileSync(process.execPath, [
    '--import', 'tsx', 'scripts/benchmark-alarm-diagnostics.ts',
  ], { encoding: 'utf8' });
  const { missedHistory, publishedBeforeRepair, launchWithMaintenanceMs, coldLaunchMs } = JSON.parse(output);
  assert.equal(publishedBeforeRepair, true);
  assert.ok(launchWithMaintenanceMs >= coldLaunchMs);
  assert.deepEqual(missedHistory.map((entry: { missed: number }) => entry.missed), [1, 7, 30]);
  for (const entry of missedHistory) {
    assert.ok(Number.isFinite(entry.resumeMs), 'expected a foreground resume measurement');
    assert.ok(Number.isFinite(entry.tickMs), 'expected a clock tick measurement');
  }
});
