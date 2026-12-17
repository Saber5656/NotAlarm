/// <reference types="node" />

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test, { type TestContext } from 'node:test';

import type { StoredAlarmDefinition } from '../src/alarmStorage';
import { createTextContext, DEFAULT_LOCALE_SETTINGS } from '../src/i18n';
import type { AlarmMutationsInput } from '../src/app/useAlarmMutations';

const require = createRequire(import.meta.url);
const text = createTextContext(DEFAULT_LOCALE_SETTINGS);

function loadMutations(stubs: Record<string, object>) {
  const hookPath = require.resolve('../src/app/useAlarmMutations');
  const saved = new Map(
    [...Object.keys(stubs).map((path) => require.resolve(path)), hookPath]
      .map((path) => [path, require.cache[path]] as const),
  );
  try {
    for (const [path, exports] of Object.entries(stubs)) {
      const id = require.resolve(path);
      require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
    }
    return require(hookPath) as typeof import('../src/app/useAlarmMutations');
  } finally {
    for (const [id, entry] of saved) {
      if (entry) require.cache[id] = entry;
      else delete require.cache[id];
    }
  }
}

function setup(
  t: TestContext,
  dueAtMs: number,
  repeatKind: 'today' | 'daily',
  options: {
    permissionMs?: number;
    afterPermission?: () => void;
    scheduleMs?: number;
    persistenceMs?: number;
    releaseMs?: number;
    failLaterMain?: boolean;
  },
) {
  let now = dueAtMs - 11_000;
  t.mock.method(Date, 'now', () => now);
  const mainDueTimes: number[] = [];
  const cancelled: string[] = [];
  let committed: StoredAlarmDefinition[] = [];
  let visible: StoredAlarmDefinition[] = [];
  const notices: Parameters<AlarmMutationsInput['setNotice']>[0][] = [];

  const { useAlarmMutations } = loadMutations({
    react: { useCallback: (callback: unknown) => callback },
    'react-native': {},
    '@react-native-async-storage/async-storage': {},
    '../src/app/platform/alarmServices': {},
    '../src/app/platform/gateways': {
      schedulingGateway: {
        async releaseProvisional() { now += options.releaseMs ?? 0; },
        abandonProvisional() {},
        async scheduleMain(input: { dueAtMs: number }) {
          mainDueTimes.push(input.dueAtMs);
          if (mainDueTimes.length === 1) now += options.scheduleMs ?? 0;
          if (options.failLaterMain && mainDueTimes.length === 2) throw new Error();
          return `main-${mainDueTimes.length}`;
        },
        async scheduleCheckIn() {
          return `check-${mainDueTimes.length}`;
        },
      },
      cancellationGateway: {
        async cancelScheduled(id: string) { cancelled.push(id); },
      },
    },
    '../src/alarmStorage': {
      async mutateAlarmDefinitions(mutate: (current: StoredAlarmDefinition[]) => Promise<StoredAlarmDefinition[]>) {
        committed = await mutate(committed);
        now += options.persistenceMs ?? 0;
        return committed;
      },
    },
    '../src/notificationService': {
      async prepareNotifications() {
        now += options.permissionMs ?? 0;
        options.afterPermission?.();
      },
    },
  });
  const actions = useAlarmMutations({
    text,
    textRef: { current: text },
    messagesNow: () => text.messages,
    isBusy: false,
    setIsBusy() {},
    composer: {
      repeatKind,
      selectedTime: new Date(dueAtMs),
      setIsComposerOpen() {},
    },
    setNotice: (notice: Parameters<AlarmMutationsInput['setNotice']>[0]) => notices.push(notice),
    reportResetPending: () => false,
    recordRefill() {},
    clearQueueStatus() {},
    setCurrentAlarms(next: StoredAlarmDefinition[]) { visible = next; },
    async refreshNotificationDelivery() {},
  } as unknown as AlarmMutationsInput);
  return { ...actions, mainDueTimes, cancelled, notices, committed: () => committed, visible: () => visible };
}

test('rejects a today alarm after the permission prompt crosses its minute', async (t) => {
  const alarm = setup(t, new Date(2026, 9, 15, 7, 0).getTime(), 'today', { permissionMs: 15_000 });
  await alarm.addAlarm();
  assert.deepEqual(alarm.mainDueTimes, []);
  assert.deepEqual(alarm.committed(), []);
  assert.equal(alarm.notices.at(-1)?.code, 'TIME_PAST_TODAY');
});

test('rejects a daily alarm after the permission prompt crosses its midnight target', async (t) => {
  const alarm = setup(t, new Date(2026, 9, 16, 0, 0).getTime(), 'daily', { permissionMs: 15_000 });
  await alarm.addAlarm();
  assert.deepEqual(alarm.mainDueTimes, []);
  assert.deepEqual(alarm.committed(), []);
  assert.equal(alarm.notices.at(-1)?.code, 'TIME_UNCOMPUTABLE');
});

test('rejects a future alarm when the prompt consumes the minimum lead', async (t) => {
  const alarm = setup(t, new Date(2026, 9, 15, 7, 0).getTime(), 'today', { permissionMs: 2_000 });
  await alarm.addAlarm();
  assert.deepEqual(alarm.mainDueTimes, []);
  assert.deepEqual(alarm.committed(), []);
  assert.equal(alarm.notices.at(-1)?.code, 'TIME_PAST_TODAY');
});

test('rolls back both notifications when scheduling consumes the remaining time', async (t) => {
  const dueAtMs = new Date(2026, 9, 15, 7, 0).getTime();
  const alarm = setup(t, dueAtMs, 'today', { scheduleMs: 11_000 });
  await alarm.addAlarm();
  assert.deepEqual(alarm.mainDueTimes, [dueAtMs]);
  assert.deepEqual(alarm.committed(), []);
  assert.deepEqual(alarm.cancelled, ['check-1', 'main-1']);
  assert.equal(alarm.notices.at(-1)?.code, 'TIME_PAST_TODAY');
});

test('keeps the original future cycle when a later recurring registration fails', async (t) => {
  const dueAtMs = new Date(2026, 9, 15, 7, 0).getTime();
  const alarm = setup(t, dueAtMs, 'daily', {
    permissionMs: 1_000,
    scheduleMs: 9_999,
    failLaterMain: true,
  });
  await alarm.addAlarm();
  assert.equal(alarm.mainDueTimes.length, 2);
  assert.deepEqual(alarm.committed()[0]?.cycles.map((cycle) => cycle.dueAtMs), [dueAtMs]);
  assert.deepEqual(alarm.cancelled, []);
});

test('does not register an earlier occurrence after the clock moves back during permission', async (t) => {
  const dueAtMs = new Date(2026, 9, 15, 7, 0).getTime();
  const alarm = setup(t, dueAtMs, 'daily', { permissionMs: -48 * 60 * 60 * 1000 });
  await alarm.addAlarm();
  assert.deepEqual(alarm.mainDueTimes, []);
  assert.deepEqual(alarm.committed(), []);
  assert.equal(alarm.notices.at(-1)?.code, 'TIME_UNCOMPUTABLE');
});

test('does not reinterpret the chosen hour after a timezone change during permission', async (t) => {
  const originalZone = process.env.TZ;
  t.after(() => {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  });
  process.env.TZ = 'UTC';
  const dueAtMs = new Date(2026, 9, 15, 7, 0).getTime();
  const alarm = setup(t, dueAtMs, 'daily', {
    afterPermission: () => { process.env.TZ = 'Asia/Tokyo'; },
  });
  await alarm.addAlarm();
  assert.deepEqual(alarm.mainDueTimes, []);
  assert.deepEqual(alarm.committed(), []);
  assert.equal(alarm.notices.at(-1)?.code, 'TIME_UNCOMPUTABLE');
});

for (const delay of ['persistenceMs', 'releaseMs'] as const) {
  test(`shows the saved alarm and an error when the target expires during ${delay === 'persistenceMs' ? 'persistence' : 'provisional release'}`, async (t) => {
    const dueAtMs = new Date(2026, 9, 15, 7, 0).getTime();
    const alarm = setup(t, dueAtMs, 'today', { scheduleMs: 10_999, [delay]: 1 });
    await alarm.addAlarm();
    assert.deepEqual(alarm.mainDueTimes, [dueAtMs]);
    assert.equal(alarm.committed()[0]?.cycles[0]?.dueAtMs, dueAtMs);
    assert.deepEqual(alarm.visible(), alarm.committed());
    assert.deepEqual(alarm.cancelled, []);
    assert.equal(alarm.notices.at(-1)?.code, 'TIME_PAST_TODAY');
  });
}
