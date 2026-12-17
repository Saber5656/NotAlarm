/// <reference types="node" />

import assert from 'node:assert/strict';
import test from 'node:test';

import { ALREADY_UP_OWNER, CHECK_IN_KIND, MAIN_ALARM_KIND } from '../src/alarmContracts';
import { withMainVerification } from '../src/mainAlarmVerification';
import type { QueueEntry, QueueInspection } from '../src/queueInspection';
import { fillAlarmDefinitionSchedule } from '../src/alarmScheduling';
import { withScheduledNotificationRollback } from '../src/alarmScheduleRollback';
import { makeAlarmRepeat } from '../src/alarmSchedule';
import type { StoredAlarmDefinition } from '../src/alarmStorage';
import {
  createRefillCoordinator,
  type RefillCoordinatorDeps,
  type ScheduleRefillResult,
} from '../src/app/core/refillCoordinator';
import { en, ja } from '../src/i18n';
import { relocalizeNotice } from '../src/i18n/localizedNotice';
import type { AppNotice } from '../src/ui/NoticeBanner';
import { EN_TEXT, JA_TEXT } from './support/text';
import {
  advanceStorageEpoch,
  stampStorageResult,
} from '../src/storageResetGate';

const NOW = new Date(2026, 7, 20, 6, 0, 0).getTime();

function alarm(id: string, enabled = true): StoredAlarmDefinition {
  return {
    id,
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('daily', NOW),
    enabled,
    createdAtMs: NOW,
    cycles: [],
  };
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

interface Options {
  pendingCount?: number;
  readQueue?(entries: QueueEntry[]): QueueInspection;
  corruptCheckInFor?: string;
  corruptMainFor?: string;
  corruptMainOnCheckIn?: 'missing' | 'foreign';
  isSupported?: boolean;
  stored?: StoredAlarmDefinition[];
  granted?: boolean;
  pendingCancellations?: string[];
  pendingEdits?: string[];
  suppressionIntents?: string[] | Error;
  resetPending?: boolean;
  failMain?: boolean;
  failCheckpoint?: boolean;
  failCheckInCleanup?: boolean;
  prepare?: () => Promise<unknown>;
  mutate?: RefillCoordinatorDeps['storage']['mutate'];
}

function harness(options: Options = {}) {
  const calls: string[] = [];
  let stored = options.stored ?? [alarm('a'), alarm('b')];
  let sequence = 0;
  const queue = new Map<string, QueueEntry>();
  for (let index = 0; index < (options.pendingCount ?? 0); index += 1) {
    const id = `foreign-${index}`;
    queue.set(id, { id, owned: null, trigger: { kind: 'unknown' } });
  }
  const journal = new Set<string>();
  const mainIds = new Map<string, string>();
  const scheduling = {
    scheduleMain: async ({ alarmId, cycleId, dueAtMs, identifier }: Parameters<RefillCoordinatorDeps['scheduling']['scheduleMain']>[0]) => {
      calls.push(`main:${alarmId}`);
      if (options.failMain) throw new Error('os refused');
      const id = identifier ?? `main-${++sequence}`;
      mainIds.set(alarmId, id);
      queue.set(id, {
        id,
        owned: { owner: ALREADY_UP_OWNER, kind: MAIN_ALARM_KIND, alarmId, cycleId },
        trigger: { kind: 'date', atMs: dueAtMs },
      });
      return id;
    },
    scheduleCheckIn: async ({ alarmId, cycleId, mainAlarmId, checkInAtMs }: Parameters<RefillCoordinatorDeps['scheduling']['scheduleCheckIn']>[0]) => {
      calls.push(`check:${alarmId}`);
      const id = `check-${cycleId}`;
      const corruptMain = !options.corruptMainFor || options.corruptMainFor === alarmId;
      if (corruptMain && options.corruptMainOnCheckIn === 'missing') {
        queue.delete(mainAlarmId);
      } else if (corruptMain && options.corruptMainOnCheckIn === 'foreign') {
        queue.set(mainAlarmId, {
          id: mainAlarmId, owned: null, trigger: { kind: 'unknown' },
        });
      }
      queue.set(id, {
        id,
        owned: { owner: ALREADY_UP_OWNER, kind: CHECK_IN_KIND, alarmId, cycleId, mainAlarmId },
        trigger: { kind: 'date', atMs: checkInAtMs + (options.corruptCheckInFor === alarmId ? 60_000 : 0) },
      });
      return id;
    },
    cancelScheduled: async (id: string) => {
      calls.push(`cancel:${id}`);
      if (options.failCheckInCleanup && id.startsWith('check-')) throw new Error('cancel failed');
      queue.delete(id);
    },
    readQueue: async (): Promise<QueueInspection> => {
      const entries = [...queue.values()];
      return options.readQueue?.(entries) ?? { kind: 'known', entries };
    },
  };
  const deps: RefillCoordinatorDeps = {
    isSupported: options.isSupported ?? true,
    nowMs: () => NOW,
    scheduling: withMainVerification(scheduling, async () => new Set(queue.keys()), {
      orphans: {
        load: async () => [...journal],
        add: async (ids) => ids.forEach((id) => journal.add(id)),
        remove: async (ids) => ids.forEach((id) => journal.delete(id)),
      },
    }),
    cancellation: {
      cancelScheduled: async (id) => {
        calls.push(`cancel:${id}`);
        if (id) queue.delete(id);
      },
    },
    orphans: { add: async (ids) => ids.forEach((id) => journal.add(id)) },
    storage: {
      mutate:
        options.mutate ??
        (async (mutator) => {
          calls.push('mutate');
          const next = await mutator(stored);
          if (options.failCheckpoint) {
            calls.push('checkpoint failed');
            throw new Error('checkpoint failed');
          }
          stored = stampStorageResult(next);
          return stored;
        }),
    },
    prepareNotifications: async () => {
      calls.push('prepare');
      await options.prepare?.();
    },
    prepareNotificationsIfGranted: async () => {
      calls.push('prepareIfGranted');
      return options.granted ?? true;
    },
    loadPendingAlarmCancellations: async () =>
      (options.pendingCancellations ?? []).map((alarmId) => ({ alarmId })),
    loadPendingAlarmEdits: async () =>
      (options.pendingEdits ?? []).map((alarmId) => ({ alarmId })),
    loadSuppressionIntents: async () => {
      if (options.suppressionIntents instanceof Error) {
        throw options.suppressionIntents;
      }
      return (options.suppressionIntents ?? []).map((alarmId) => ({ alarmId }));
    },
    hasPendingReset: async () => options.resetPending ?? false,
    loadPlanningZone: async () => null,
  };
  const coordinator = createRefillCoordinator(deps);
  const applied: ScheduleRefillResult[] = [];
  const run = (trigger: 'startup' | 'foreground' = 'startup') =>
    coordinator.refill(trigger, stored, en, (result) => {
      applied.push(result);
    });
  return {
    calls, applied, run, queue, journal, mainIds, deps, stored: () => stored, coordinator,
  };
}

test('startup may prompt for permission; foreground only refills when it is already granted', async () => {
  const startup = harness();
  await startup.run('startup');
  assert.ok(startup.calls.includes('prepare'));
  assert.ok(!startup.calls.includes('prepareIfGranted'));

  const denied = harness({ granted: false });
  assert.equal(await denied.run('foreground'), null);
  assert.deepEqual(denied.calls, ['prepareIfGranted']);
  assert.deepEqual(denied.applied, []);
});

test('the web build never refills and touches nothing', async () => {
  const web = harness({ isSupported: false });
  assert.equal(await web.run(), null);
  assert.deepEqual(web.calls, []);
});

test('concurrent refills coalesce: the second is dropped while the first is in flight', async () => {
  const gate = deferred();
  const h = harness({ prepare: () => gate.promise });

  const first = h.run();
  const second = await h.run();
  assert.equal(second, null);
  assert.equal(h.calls.filter((call) => call === 'prepare').length, 1);

  gate.resolve();
  const alarms = await first;
  assert.equal(alarms?.length, 2);
  assert.equal(h.applied.length, 1);
});

test('the flight stays held while the caller applies the result, then it is released for a retry', async () => {
  const h = harness();
  let reentered: unknown = 'not called';
  const first = await h.coordinator.refill('startup', h.stored(), en, () => {
    // Runs inside the flight: a second refill must still be refused here.
    void h.coordinator
      .refill('startup', h.stored(), en, () => undefined)
      .then((value) => {
        reentered = value;
      });
  });
  assert.ok(first);
  await Promise.resolve();
  assert.equal(reentered, null);

  const retry = await h.run();
  assert.ok(retry, 'a settled refill does not block the next one');
});

test('a failure reports REFILL_FAILED with the known alarms skipped, releases the flight, and a retry works', async () => {
  let fail = true;
  const h = harness({
    prepare: async () => {
      if (fail) throw new Error('prompt crashed');
    },
  });

  const known = h.stored();
  const failed = await h.coordinator.refill('startup', known, en, (result) => {
    h.applied.push(result);
  });
  assert.equal(failed, null, 'nothing was saved');
  assert.equal(h.applied.length, 1);
  assert.equal(h.applied[0].alarms, null);
  assert.deepEqual(h.applied[0].problemKeys, ['refill_failed:REFILL_FAILED']);
  assert.ok(h.applied[0].notice);
  assert.deepEqual(h.applied[0].attempt.skippedAlarmIds, ['a', 'b']);
  assert.ok(!h.calls.includes('mutate'));

  fail = false;
  const retried = await h.run();
  assert.equal(retried?.length, 2);
  assert.deepEqual(h.applied[1].problemKeys, []);
});

test('alarms with an unfinished cancel, stop or edit are not refilled and are reported skipped', async () => {
  const h = harness({
    stored: [alarm('a'), alarm('b'), alarm('c'), alarm('d')],
    pendingCancellations: ['a'],
    suppressionIntents: ['b'],
    pendingEdits: ['c'],
  });
  await h.run();

  const reserved = h.calls
    .filter((call) => call.startsWith('main:'))
    .map((call) => call.slice('main:'.length));
  assert.ok(reserved.length > 0);
  assert.ok(reserved.every((id) => id === 'd'), `only d may be refilled: ${reserved}`);
  assert.deepEqual([...(h.applied[0].attempt.skippedAlarmIds ?? [])].sort(), ['a', 'b', 'c']);
});

test('an unreadable suppression journal fails closed: no reservation is made', async () => {
  const h = harness({ suppressionIntents: new Error('journal unreadable') });
  assert.equal(await h.run(), null);
  assert.ok(!h.calls.some((call) => call.startsWith('main:')));
  assert.ok(!h.calls.includes('mutate'));
  assert.deepEqual(h.applied[0].problemKeys, ['refill_failed:REFILL_FAILED']);
});

test('an unfinished deletion keeps the stored list and reserves nothing', async () => {
  const h = harness({ resetPending: true });
  const alarms = await h.run();
  assert.equal(alarms?.length, 2);
  assert.ok(!h.calls.some((call) => call.startsWith('main:')));
  assert.deepEqual(h.applied[0].attempt.attemptedAlarmIds, []);
});

test('a result read before a finished deletion is dropped, never applied', async () => {
  const h = harness({
    mutate: async (mutator) => {
      const next = stampStorageResult(await mutator([alarm('a')]));
      advanceStorageEpoch();
      return next;
    },
  });
  assert.equal(await h.run(), null);
  assert.deepEqual(h.applied, []);
  // The flight was released even though the result was discarded.
  const again = await h.run();
  assert.equal(again, null);
});

test('a refill notice for failed reservations is rewritten in a new language with its code and tone', async () => {
  const h = harness({ failMain: true });
  await h.run();

  const before = h.applied[0].notice;
  assert.ok(before, 'the failed reservation is reported');
  const after = relocalizeNotice(before, JA_TEXT);

  assert.equal(after?.tone, before.tone);
  assert.equal(after?.code, before.code);
  assert.notEqual(after?.text, before.text);
  assert.ok(after?.text.includes(ja.scheduleIssue.incomplete));
});

test('a REFILL_FAILED notice also follows the language', async () => {
  const h = harness({
    prepare: async () => {
      throw new Error('prompt crashed');
    },
  });
  await h.run();

  const before = h.applied[0].notice;
  const after = relocalizeNotice(before, JA_TEXT);
  assert.equal(after?.code, 'REFILL_FAILED');
  assert.ok(after?.text.includes(ja.errors.REFILL_FAILED.message));
  assert.notEqual(after?.text, before?.text);
});

test('a refill started in English applies a notice rebuilt in the language current at completion', async () => {
  const gate = deferred();
  const h = harness({ prepare: () => gate.promise, failMain: true });
  let currentText = EN_TEXT;
  let shown: AppNotice | undefined;
  let built: AppNotice | null = null;

  const pending = h.coordinator.refill('startup', h.stored(), en, (result) => {
    built = result.notice;
    shown = relocalizeNotice(result.notice, currentText) ?? result.notice ?? undefined;
  });
  currentText = JA_TEXT;
  gate.resolve();
  await pending;

  const english = built as AppNotice | null;
  assert.ok(english && shown);
  assert.doesNotMatch(english.text, /[぀-ヿ一-龯]/);
  assert.match(shown.text, /[぀-ヿ一-龯]/);
  assert.equal(shown.code, english.code);
  assert.equal(shown.tone, english.tone);
});

test('62 occupied slots go to the two earliest mains across definitions', async () => {
  const h = harness({ pendingCount: 62, stored: [{ ...alarm('later'), hour: 8 }, alarm('earlier')] });
  await h.run();
  assert.deepEqual(h.calls.filter((call) => /^(main|check):/.test(call)), [
    'main:earlier', 'main:later',
  ]);
  assert.equal(h.queue.size, 64);
  assert.deepEqual(h.stored().map(({ cycles }) => cycles.length), [1, 1]);
  assert.equal(h.applied[0].notice?.tone, 'danger');
  assert.equal(h.journal.size, 0);
});

test('63 occupied slots allow one main even when the OS accepts more than 64', async () => {
  const h = harness({ pendingCount: 63, stored: [alarm('a')] });
  await h.run();
  assert.deepEqual(h.calls.filter((call) => /^(main|check):/.test(call)), ['main:a']);
  assert.equal(h.queue.size, 64);
  assert.equal(h.stored()[0].cycles.length, 1);
  assert.equal(h.applied[0].notice?.tone, 'danger');

  const add = harness({ pendingCount: 63, stored: [] });
  const { scheduling, cancellation, orphans } = add.deps;
  const filled = await withScheduledNotificationRollback(
    (track) => fillAlarmDefinitionSchedule(
      alarm('new'), NOW, scheduling, undefined, undefined, undefined, track,
    ),
    cancellation,
    orphans,
    scheduling,
  );
  assert.deepEqual(add.calls.filter((call) => /^(main|check):/.test(call)), ['main:new']);
  assert.equal(add.queue.size, 64);
  assert.equal(filled.scheduledCycles.length, 1);
  assert.ok(filled.issues.some(({ kind }) => kind === 'main_schedule_failed'));
  assert.equal(add.journal.size, 0);
});

test('a full or unreadable notification queue allows no new reservations', async () => {
  for (const h of [
    harness({ pendingCount: 64, stored: [alarm('a')] }),
    harness({ readQueue: () => ({ kind: 'unknown' }), stored: [alarm('a')] }),
  ]) {
    await h.run();
    assert.ok(!h.calls.some((call) => /^(main|check|cancel):/.test(call)));
    assert.equal(h.applied[0].notice?.tone, 'danger');
    assert.equal(h.stored()[0].cycles.length, 0);
  }
});

test('final queue corruption leaves foreign entries alone when all new mains fail', async () => {
  for (const corruptMainOnCheckIn of ['missing', 'foreign'] as const) {
    const h = harness({ pendingCount: 2, corruptMainOnCheckIn });
    await h.run();
    assert.ok(h.queue.has('foreign-0') && h.queue.has('foreign-1'));
    assert.equal(h.queue.size, corruptMainOnCheckIn === 'missing' ? 2 : 8);
    assert.ok([...h.queue.values()].every(({ owned }) => owned === null));
    assert.deepEqual(h.stored().map(({ cycles }) => cycles.length), [0, 0]);
    assert.equal(h.applied[0].notice?.tone, 'danger');
    assert.equal(h.journal.size, 0);
  }
});

for (const corruption of ['missing', 'foreign'] as const) {
  test(`final readback preserves a verified main beside a ${corruption} main`, async () => {
    const h = harness({
      stored: ['a', 'b'].map((id) => ({
        ...alarm(id), repeat: makeAlarmRepeat('today', NOW),
      })),
      corruptMainFor: 'a',
      corruptMainOnCheckIn: corruption,
    });
    await h.run();
    const [a, b] = h.stored();
    assert.equal(a.cycles.length, 0);
    assert.equal(b.cycles.length, 1);
    const [cycle] = b.cycles;
    assert.equal(h.queue.get(cycle.mainAlarmId)?.owned?.alarmId, 'b');
    assert.deepEqual(h.queue.get(cycle.mainAlarmId)?.trigger, {
      kind: 'date', atMs: cycle.dueAtMs,
    });
    assert.ok(cycle.checkInNotificationId && h.queue.has(cycle.checkInNotificationId));
    assert.equal(h.queue.size, corruption === 'missing' ? 2 : 3);
    assert.ok(!h.calls.includes(`cancel:${h.mainIds.get('a')}`));
    assert.equal(h.applied[0].notice?.tone, 'danger');
    assert.deepEqual(h.applied[0].attempt.issues.map(({ alarmId, kind }) => [alarmId, kind]), [
      ['a', 'main_schedule_failed'],
    ]);
    assert.equal(h.journal.size, 0);
  });
}

test('checkpoint failure still rolls back verified reservations and leaves foreign entries alone', async () => {
  const h = harness({
    stored: ['a', 'b'].map((id) => ({
      ...alarm(id), repeat: makeAlarmRepeat('today', NOW),
    })),
    corruptMainFor: 'a',
    corruptMainOnCheckIn: 'foreign',
    failCheckpoint: true,
  });
  await h.run();
  assert.deepEqual(h.stored().map(({ cycles }) => cycles.length), [0, 0]);
  assert.ok(h.calls.includes('checkpoint failed'));
  assert.deepEqual([...h.queue.keys()], [h.mainIds.get('a')]);
  assert.ok(h.calls.includes(`cancel:${h.mainIds.get('b')}`));
  assert.ok(!h.calls.includes(`cancel:${h.mainIds.get('a')}`));
  assert.equal(h.journal.size, 0);
});

test('failed check-in cleanup for a missing main stays journaled beside the saved valid main', async () => {
  const h = harness({
    stored: ['a', 'b'].map((id) => ({
      ...alarm(id), repeat: makeAlarmRepeat('today', NOW),
    })),
    corruptMainFor: 'a',
    corruptMainOnCheckIn: 'missing',
    failCheckInCleanup: true,
  });
  await h.run();
  assert.deepEqual(h.stored().map(({ cycles }) => cycles.length), [0, 1]);
  const orphan = [...h.queue.values()].find(({ owned }) => owned?.alarmId === 'a');
  assert.ok(orphan && orphan.owned?.kind === CHECK_IN_KIND);
  assert.deepEqual([...h.journal], [orphan.id]);
  assert.equal(h.applied[0].notice?.tone, 'danger');
});

test('an off-schedule optional reservation is removed without rolling back verified mains', async () => {
  const h = harness({
    pendingCount: 60,
    stored: [
      { ...alarm('a'), repeat: makeAlarmRepeat('today', NOW) },
      { ...alarm('b'), repeat: makeAlarmRepeat('today', NOW) },
    ],
    corruptCheckInFor: 'a',
  });
  await h.run();
  const [a, b] = h.stored().map(({ cycles }) => cycles[0]);
  assert.ok(a && b);
  assert.ok(h.queue.has(a.mainAlarmId) && h.queue.has(b.mainAlarmId));
  assert.equal(a.checkInNotificationId, undefined);
  assert.ok(b.checkInNotificationId && h.queue.has(b.checkInNotificationId));
  assert.equal(h.queue.size, 63);
  assert.equal(h.calls.filter((call) => call.startsWith('cancel:')).length, 1);
  assert.equal(h.applied[0].notice?.tone, 'warning');
  assert.equal(h.journal.size, 0);
});

test('an invalid check-in with failed cleanup is journaled separately from its valid main', async () => {
  const h = harness({
    stored: ['a', 'b'].map((id) => ({
      ...alarm(id), repeat: makeAlarmRepeat('today', NOW),
    })),
    corruptCheckInFor: 'a',
    failCheckInCleanup: true,
  });
  await h.run();
  const [a, b] = h.stored().map(({ cycles }) => cycles[0]);
  assert.ok(h.queue.has(a.mainAlarmId) && h.queue.has(b.mainAlarmId));
  const orphan = [...h.queue.values()].find(({ owned }) =>
    owned?.alarmId === 'a' && owned.kind === CHECK_IN_KIND);
  assert.ok(orphan);
  assert.equal(a.checkInNotificationId, undefined);
  assert.deepEqual([...h.journal], [orphan.id]);
  assert.ok(b.checkInNotificationId && h.queue.has(b.checkInNotificationId));
  assert.equal(h.applied[0].notice?.tone, 'warning');
});
