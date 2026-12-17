// Run locally with: node --import tsx scripts/benchmark-alarm-diagnostics.ts
// A fresh host process runs the app's JS launch effect against synthetic adapters.
import assert from 'node:assert/strict';
import Module from 'node:module';
import { performance } from 'node:perf_hooks';
import { setImmediate } from 'node:timers/promises';

import type { StoredAlarmDefinition } from '../src/alarmStorage';

const data = new Map<string, string>();
const dayMs = 86_400_000;
let now = Date.UTC(2026, 0, 15, 6);
const realNow = Date.now;
let writes = 0;
let audioPlayRequests = 0;
let generatedToneBytes = 0;
let nextId = 0;
const queue = new Map<string, {
  identifier: string;
  content: unknown;
  trigger: { type: 'date'; value: number };
}>();
let onAppStateChange: ((state: string) => void) | undefined;
const effects: (() => unknown)[] = [];
const noop = () => {};
const adapters = new Map<string, unknown>([
  ['react', {
    useEffect: (effect: () => unknown) => effects.push(effect),
    useCallback: (callback: unknown) => callback,
    useRef: (current: unknown) => ({ current }),
    useState: (initial: unknown) => [
      typeof initial === 'function' ? initial() : initial,
      noop,
    ],
  }],
  ['react-native', {
    Platform: { OS: 'android', Version: 35 },
    AppState: {
      addEventListener: (event: string, listener: (state: string) => void) => {
        assert.equal(event, 'change');
        onAppStateChange = listener;
        return { remove: () => { onAppStateChange = undefined; } };
      },
    },
  }],
  ['@react-native-async-storage/async-storage', {
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      writes += 1;
      data.set(key, value);
    },
    removeItem: async (key: string) => void data.delete(key),
  }],
  ['expo-notifications', {
    AndroidNotificationPriority: { MAX: 'max', DEFAULT: 'default' },
    AndroidImportance: { MAX: 7, DEFAULT: 5 },
    AndroidAudioUsage: { ALARM: 4 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    setNotificationHandler: noop,
    setNotificationCategoryAsync: async () => {},
    setNotificationChannelAsync: async () => {},
    getPermissionsAsync: async () => ({ status: 'granted', granted: true }),
    scheduleNotificationAsync: async (request: {
      identifier?: string;
      content: unknown;
      trigger: { date: number };
    }) => {
      const identifier = request.identifier ?? `synthetic-${++nextId}`;
      queue.set(identifier, {
        identifier,
        content: request.content,
        trigger: { type: 'date', value: request.trigger.date },
      });
      return identifier;
    },
    getAllScheduledNotificationsAsync: async () =>
      [...queue.values()].filter((request) => request.trigger.value > now),
    cancelScheduledNotificationAsync: async (id: string) => void queue.delete(id),
  }],
  ['expo-audio', {
    setAudioModeAsync: async () => {},
    createAudioPlayer: () => ({
      play: () => { audioPlayRequests += 1; },
      pause: noop,
      release: noop,
    }),
  }],
  ['expo-file-system', {
    Paths: { cache: 'synthetic' },
    File: class {
      uri = 'synthetic-tone';
      exists = false;
      create() {}
      write(bytes: Uint8Array) { generatedToneBytes = bytes.length; }
    },
  }],
]);

// tsx loads the app's TypeScript as CommonJS. Replace only external edges
// for this process so the same lifecycle, coordinators and storage run.
type Load = (request: string, ...args: unknown[]) => unknown;
const loader = Module as typeof Module & { _load: Load };
const originalLoad = loader._load;
const elapsed = (start: number, end = performance.now()) => Number((end - start).toFixed(3));

async function run() {
  Date.now = () => now;
  process.env.TZ = 'UTC';
  loader._load = function (request, ...args) {
    return adapters.has(request) ? adapters.get(request) : originalLoad.call(this, request, ...args);
  };

  const { ALARM_DEFINITIONS_STORAGE_KEY, loadAlarmDefinitions,
    saveMonitoringCycleStepCount } = require('../src/alarmStorage') as typeof import('../src/alarmStorage');
  const { makeAlarmRepeat } = require('../src/alarmSchedule') as typeof import('../src/alarmSchedule');
  const { getMissedCycles } = require('../src/missedAlarms') as typeof import('../src/missedAlarms');
  const { createTextContext, DEFAULT_LOCALE_SETTINGS } = require('../src/i18n') as typeof import('../src/i18n');

  const syntheticDefinition = {
    id: 'synthetic-alarm',
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('daily', now),
    enabled: true,
    createdAtMs: now,
    cycles: [],
  };
  data.set(ALARM_DEFINITIONS_STORAGE_KEY, JSON.stringify({ version: 2, alarms: [syntheticDefinition] }));

  const started = performance.now();
  const { useAlarmLifecycle } = require('../src/app/useAlarmLifecycle') as typeof import('../src/app/useAlarmLifecycle');
  const { useScheduleCoordination } = require('../src/app/useScheduleCoordination') as typeof import('../src/app/useScheduleCoordination');
  const textRef = { current: createTextContext(DEFAULT_LOCALE_SETTINGS) };
  const alarmsRef = { current: [] as StoredAlarmDefinition[] };
  let lastAlarmUpdate = 0;
  const app = {
    textRef,
    messagesNow: () => textRef.current.messages,
    setNotice: noop,
    setCurrentAlarms: (alarms: StoredAlarmDefinition[]) => {
      alarmsRef.current = alarms;
      lastAlarmUpdate = performance.now();
    },
  };
  const schedule = useScheduleCoordination(app);
  let loadFailed = false;
  const lifecycleInput = {
    ...app,
    ...schedule,
    alarmsRef,
    setSuppressionWarning: noop,
    setLoadFailed: () => { loadFailed = true; },
    setLoadFailureCode: noop,
    setIsComposerOpen: noop,
    refreshNotificationDelivery: async () => {},
  };
  const mountEffects = effects.length;
  let releaseRepair!: () => void;
  const pendingRepair = new Promise<void>((release) => { releaseRepair = release; });
  let repairStarted = false;
  let loadedAt = 0;
  useAlarmLifecycle({
    ...lifecycleInput,
    isLoaded: false,
    setIsLoaded: () => { loadedAt = performance.now(); },
    reconcileWithQueue: async (...args) => {
      repairStarted = true;
      await pendingRepair;
      return schedule.reconcileWithQueue(...args);
    },
  });
  const unmountStartup = effects[mountEffects]();
  effects[mountEffects + 1]();
  await setImmediate();
  assert.equal(loadFailed, false);
  assert.ok(repairStarted);
  const publishedBeforeRepair = loadedAt > 0 && lastAlarmUpdate > 0 &&
    alarmsRef.current.length === 1 && alarmsRef.current[0].cycles.length === 0;
  assert.ok(publishedBeforeRepair, 'publish the list while queue reconciliation is pending');
  const coldLaunchMs = elapsed(started, loadedAt);
  releaseRepair();
  await setImmediate();
  const launchWithMaintenanceMs = elapsed(started);
  const first = alarmsRef.current[0]?.cycles[0];
  assert.ok(first, 'launch must refill the synthetic alarm');

  const { startForegroundAlarmSound, stopForegroundAlarmSound } =
    require('../src/alarmSound') as typeof import('../src/alarmSound');
  const audioStart = performance.now();
  await startForegroundAlarmSound();
  const audioRequestMs = elapsed(audioStart);
  stopForegroundAlarmSound();
  assert.equal(audioPlayRequests, 1);
  assert.ok(generatedToneBytes > 44);

  const stepWrites = 100;
  const writesBefore = writes;
  const stepsStart = performance.now();
  for (let index = 0; index < stepWrites; index += 1) {
    const result = await saveMonitoringCycleStepCount(first.alarmId, first.cycleId, index, now);
    assert.equal(result.status, 'updated');
  }
  const stepWritesMs = elapsed(stepsStart);
  const definitionWrites = writes - writesBefore;
  assert.equal(definitionWrites, stepWrites);

  // Only the subscription effect changes dependencies when loading finishes.
  const loadedEffects = effects.length;
  useAlarmLifecycle({ ...lifecycleInput, isLoaded: true, setIsLoaded: noop });
  const unsubscribe = effects[loadedEffects + 1]();
  assert.ok(onAppStateChange, 'loaded lifecycle must subscribe to AppState');

  const { useClockTick } = require('../src/app/useClockTick') as typeof import('../src/app/useClockTick');
  let ticks = 0;
  useClockTick({
    ...app,
    alarmsRef,
    setNowMs: () => { ticks += 1; },
    setDeletionPending: noop,
  });
  const realSetInterval = globalThis.setInterval;
  let tick: (() => void) | undefined;
  try {
    globalThis.setInterval = ((callback: () => void, delay: number) => {
      assert.equal(delay, 1_000);
      tick = callback;
    }) as unknown as typeof setInterval;
    effects.at(-1)?.();
  } finally {
    globalThis.setInterval = realSetInterval;
  }
  assert.ok(tick, 'clock effect must register the one-second callback');

  const missedHistory = [];
  for (let night = 1; night <= 30; night += 1) {
    now += dayMs;
    for (const [id, request] of queue) {
      if (request.trigger.value <= now) queue.delete(id);
    }
    const writesBeforeResume = writes;
    const resumeStart = performance.now();
    onAppStateChange('active');
    // The callback is fire-and-forget. Synthetic adapters settle via promises.
    await setImmediate();
    assert.ok(lastAlarmUpdate >= resumeStart);
    const resumeMs = elapsed(resumeStart, lastAlarmUpdate);
    const missed = getMissedCycles(await loadAlarmDefinitions()).length;
    assert.equal(missed, night);
    assert.ok(writes > writesBeforeResume);
    assert.ok(alarmsRef.current[0].cycles.some((cycle) =>
      cycle.phase === 'armed' && cycle.dueAtMs > now));

    if (night === 1 || night === 7 || night === 30) {
      const tickStart = performance.now();
      tick();
      const tickMs = elapsed(tickStart);
      assert.equal(ticks, missedHistory.length + 1);
      missedHistory.push({
        simulatedNights: night,
        missed,
        definitionBytes: Buffer.byteLength(data.get(ALARM_DEFINITIONS_STORAGE_KEY) ?? ''),
        resumeMs,
        tickMs,
      });
    }
  }

  if (typeof unsubscribe === 'function') unsubscribe();
  if (typeof unmountStartup === 'function') unmountStartup();

  console.log(JSON.stringify({
    environment: 'synthetic-host',
    coldLaunchMs, launchWithMaintenanceMs, publishedBeforeRepair,
    audioRequestMs,
    stepWrites: { definitionWrites, totalMs: stepWritesMs },
    missedHistory,
  }, null, 2));
}

void run().finally(() => {
  loader._load = originalLoad;
  Date.now = realNow;
});
