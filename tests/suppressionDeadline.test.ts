import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

import { CHECK_IN_KIND, CONFIRM_AWAKE_ACTION } from '../src/alarmContracts';
import {
  processAwakeResponseFailSafe,
  processStepThresholdFailSafe,
  processUserSkipFailSafe,
} from '../src/alarmOrchestrator';
import type { StoredAlarm } from '../src/alarmStorage';

const alarm: StoredAlarm = {
  alarmId: 'alarm',
  cycleId: 'cycle',
  mainAlarmId: 'main',
  checkInNotificationId: 'check-in',
  armedAtMs: 1_000,
  dueAtMs: 100_000,
  phase: 'armed',
  stepCount: 0,
  stepCandidateRecorded: false,
};
const evidenceAtMs = 99_980;
const actions = {
  steps: (deps: Parameters<typeof processStepThresholdFailSafe>[0]) =>
    processStepThresholdFailSafe(deps, {
      steps: 100, observedAtMs: evidenceAtMs, countedFromMs: alarm.armedAtMs,
    }),
  skip: (deps: Parameters<typeof processUserSkipFailSafe>[0]) =>
    processUserSkipFailSafe(deps, alarm),
  notification: (deps: Parameters<typeof processAwakeResponseFailSafe>[0]) =>
    processAwakeResponseFailSafe(deps, {
      actionIdentifier: CONFIRM_AWAKE_ACTION,
      kind: CHECK_IN_KIND,
      cycleId: alarm.cycleId,
      mainAlarmId: alarm.mainAlarmId,
      checkInNotificationId: alarm.checkInNotificationId!,
      confirmedAtMs: evidenceAtMs,
    }),
};

test('native cancellation uses the clock after a delayed queue read', async (t) => {
  const require = createRequire(import.meta.url);
  let queue = [{ identifier: alarm.mainAlarmId }];
  let afterReadMs = 0;
  let now = 0;
  let cancelCalls = 0;
  let saveCalls = 0;
  t.mock.method(Date, 'now', () => now);

  const nativeModules = {
    'react-native': { Platform: { OS: 'ios' } },
    'expo-notifications': {
      getAllScheduledNotificationsAsync: async () => {
        await Promise.resolve();
        now = afterReadMs;
        return queue;
      },
      cancelScheduledNotificationAsync: async () => {
        cancelCalls += 1;
        queue = [];
      },
    },
  };

  for (const [name, exports] of Object.entries(nativeModules)) {
    const id = require.resolve(name);
    t.after(() => { delete require.cache[id]; });
    require.cache[id] = { exports } as NodeModule;
  }
  const { cancelScheduledNotification } = require('../src/notificationService') as
    typeof import('../src/notificationService');
  const deps = {
    loadAlarm: async () => alarm,
    saveAlarm: async () => { saveCalls += 1; },
    cancelScheduled: cancelScheduledNotification,
  };

  for (const [name, run] of Object.entries(actions)) {
    for (const [label, sampledAt] of [
      ['at deadline', alarm.dueAtMs],
      ['10 ms past deadline', alarm.dueAtMs + 10],
      ['after clock rollback', evidenceAtMs - 1],
      ['1 ms before deadline', alarm.dueAtMs - 1],
    ] as const) {
      await t.test(`${name} ${label}`, async () => {
        queue = [{ identifier: alarm.mainAlarmId }];
        now = evidenceAtMs;
        afterReadMs = sampledAt;
        cancelCalls = 0;
        saveCalls = 0;
        const canCancel = sampledAt >= evidenceAtMs && sampledAt < alarm.dueAtMs;
        const result = await run(deps);
        assert.equal(cancelCalls, canCancel ? 1 : 0);
        assert.equal(saveCalls, canCancel ? 1 : 0);
        assert.equal(result.status, canCancel ? 'suppressed' : 'alarm_remains');
      });
    }
  }

  await t.test('ordinary cancellation is not time limited', async () => {
    queue = [{ identifier: alarm.mainAlarmId }];
    afterReadMs = alarm.dueAtMs + 10;
    assert.equal(await cancelScheduledNotification(alarm.mainAlarmId), true);
    assert.deepEqual(queue, []);
  });
});
