/// <reference types="node" />

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  type AlarmScheduleIssue,
  fillAlarmDefinitionSchedule,
  getAlarmScheduleIssueKey,
  getAlarmScheduleIssueSeverity,
  getSkippedRefillAttempt,
  reconcileReportedScheduleProblems,
  recordRefillAttempt,
} from '../src/alarmScheduling';
import { makeAlarmRepeat } from '../src/alarmSchedule';
import { currentPlanningZone } from '../src/planningZone';
import { stampOccurrence } from '../src/occurrenceIdentity';
import type { AlarmSchedulingGateway } from '../src/alarmOrchestrator';
import type { StoredAlarmDefinition } from '../src/alarmStorage';

test('an enabled daily alarm receives three independent notification cycles', async () => {
  const now = new Date(2026, 7, 20, 6, 0, 0).getTime();
  const definition: StoredAlarmDefinition = {
    id: 'alarm-1',
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('daily', now),
    enabled: true,
    createdAtMs: now,
    cycles: [],
  };
  const calls: string[] = [];
  const gateway: AlarmSchedulingGateway = {
    scheduleMain: async ({ alarmId, cycleId, dueAtMs }) => {
      calls.push(`main:${alarmId}:${cycleId}:${dueAtMs}`);
      return `main-${cycleId}`;
    },
    scheduleCheckIn: async ({ alarmId, cycleId, mainAlarmId }) => {
      calls.push(`check:${alarmId}:${cycleId}:${mainAlarmId}`);
      return `check-${cycleId}`;
    },
  };
  let sequence = 0;

  const result = await fillAlarmDefinitionSchedule(
    definition,
    now,
    gateway,
    () => `cycle-${++sequence}`,
  );

  assert.equal(result.definition.cycles.length, 3);
  assert.deepEqual(
    result.definition.cycles.map((cycle) => cycle.dueAtMs),
    [
      new Date(2026, 7, 20, 7, 0, 0).getTime(),
      new Date(2026, 7, 21, 7, 0, 0).getTime(),
      new Date(2026, 7, 22, 7, 0, 0).getTime(),
    ],
  );
  assert.deepEqual(
    result.definition.cycles.map((cycle) => cycle.alarmId),
    ['alarm-1', 'alarm-1', 'alarm-1'],
  );
  assert.deepEqual(calls, [
    ...result.definition.cycles.map(({ cycleId, dueAtMs }) => `main:alarm-1:${cycleId}:${dueAtMs}`),
    ...result.definition.cycles.map(
      ({ cycleId, mainAlarmId }) => `check:alarm-1:${cycleId}:${mainAlarmId}`,
    ),
  ]);
});

test('refilling does not duplicate an existing occurrence', async () => {
  const now = new Date(2026, 7, 20, 6, 0, 0).getTime();
  const gateway: AlarmSchedulingGateway = {
    scheduleMain: async ({ cycleId }) => `main-${cycleId}`,
    scheduleCheckIn: async ({ cycleId }) => `check-${cycleId}`,
  };
  let sequence = 0;
  const definition: StoredAlarmDefinition = {
    id: 'alarm-1',
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('daily', now),
    enabled: true,
    createdAtMs: now,
    cycles: [],
  };

  const first = await fillAlarmDefinitionSchedule(
    definition,
    now,
    gateway,
    () => `cycle-${++sequence}`,
  );
  const second = await fillAlarmDefinitionSchedule(
    first.definition,
    now,
    gateway,
    () => `cycle-${++sequence}`,
  );

  assert.equal(second.definition.cycles.length, 3);
  assert.equal(sequence, 3);
});

test('check-in failure keeps the main cycle and reports a typed warning', async () => {
  const now = new Date(2026, 7, 20, 6, 0, 0).getTime();
  const definition: StoredAlarmDefinition = {
    id: 'alarm-1',
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('today', now),
    enabled: true,
    createdAtMs: now,
    cycles: [],
  };
  const gateway: AlarmSchedulingGateway = {
    scheduleMain: async () => 'main-1',
    scheduleCheckIn: async () => {
      throw new Error('check-in unavailable');
    },
  };

  const result = await fillAlarmDefinitionSchedule(
    definition,
    now,
    gateway,
    () => 'cycle-1',
  );

  assert.equal(result.definition.cycles[0]?.mainAlarmId, 'main-1');
  assert.equal(result.definition.cycles[0]?.checkInNotificationId, undefined);
  assert.deepEqual(result.issues, [
    {
      kind: 'check_in_schedule_failed',
      alarmId: 'alarm-1',
      cycleId: 'cycle-1',
      dueAtMs: new Date(2026, 7, 20, 7, 0, 0).getTime(),
      mainAlarmId: 'main-1',
      code: 'CHECKIN_REGISTER_FAILED',
    },
  ]);
  assert.equal(getAlarmScheduleIssueSeverity(result.issues), 'warning');
});

test('a later main failure keeps prior cycles but reports danger, not a check-in warning', async () => {
  const now = new Date(2026, 7, 20, 6, 0, 0).getTime();
  const definition: StoredAlarmDefinition = {
    id: 'alarm-1',
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('daily', now),
    enabled: true,
    createdAtMs: now,
    cycles: [],
  };
  let mainCalls = 0;
  const gateway: AlarmSchedulingGateway = {
    scheduleMain: async ({ cycleId }) => {
      mainCalls += 1;
      if (mainCalls === 2) {
        throw new Error('main unavailable');
      }
      return `main-${cycleId}`;
    },
    scheduleCheckIn: async ({ cycleId }) => `check-${cycleId}`,
  };
  let sequence = 0;

  const result = await fillAlarmDefinitionSchedule(
    definition,
    now,
    gateway,
    () => `cycle-${++sequence}`,
  );

  assert.equal(result.definition.cycles.length, 1);
  assert.equal(result.scheduledCycles.length, 1);
  assert.deepEqual(result.issues, [
    {
      kind: 'main_schedule_failed',
      alarmId: 'alarm-1',
      cycleId: 'cycle-2',
      dueAtMs: new Date(2026, 7, 21, 7, 0, 0).getTime(),
      code: 'MAIN_REGISTER_FAILED',
    },
  ]);
  assert.equal(getAlarmScheduleIssueSeverity(result.issues), 'danger');
});

test('an expired today-only alarm is disabled without creating tomorrow work', async () => {
  const createdAt = new Date(2026, 7, 20, 6, 0, 0).getTime();
  const now = new Date(2026, 7, 20, 8, 0, 0).getTime();
  const calls: string[] = [];
  const definition: StoredAlarmDefinition = {
    id: 'alarm-today',
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('today', createdAt),
    enabled: true,
    createdAtMs: createdAt,
    cycles: [],
  };
  const gateway: AlarmSchedulingGateway = {
    scheduleMain: async () => {
      calls.push('main');
      return 'main';
    },
    scheduleCheckIn: async () => {
      calls.push('check');
      return 'check';
    },
  };

  const result = await fillAlarmDefinitionSchedule(definition, now, gateway);

  assert.equal(result.definition.enabled, false);
  assert.deepEqual(result.definition.cycles, []);
  assert.deepEqual(calls, []);
});

test('a completed occurrence stays as day evidence until its day cannot recur, and the rolling window refills', async () => {
  const createdAt = new Date(2026, 7, 20, 6, 0, 0).getTime();
  const gateway: AlarmSchedulingGateway = {
    scheduleMain: async ({ cycleId }) => `main-${cycleId}`,
    scheduleCheckIn: async ({ cycleId }) => `check-${cycleId}`,
  };
  let sequence = 0;
  const definition: StoredAlarmDefinition = {
    id: 'alarm-daily',
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('daily', createdAt),
    enabled: true,
    createdAtMs: createdAt,
    cycles: [],
  };
  const initial = await fillAlarmDefinitionSchedule(
    definition,
    createdAt,
    gateway,
    () => `cycle-${++sequence}`,
  );
  const completed = {
    ...initial.definition,
    cycles: initial.definition.cycles.map((cycle, index) =>
      index === 0 ? { ...cycle, phase: 'suppressed' as const } : cycle,
    ),
  };
  const nextDay = new Date(2026, 7, 20, 8, 0, 0).getTime();

  const refilled = await fillAlarmDefinitionSchedule(
    completed,
    nextDay,
    gateway,
    () => `cycle-${++sequence}`,
  );

  // The stopped Aug 20 occurrence is kept: its day is still within reach.
  assert.equal(refilled.definition.cycles.length, 4);
  assert.deepEqual(
    refilled.definition.cycles.filter((c) => c.phase === 'armed').map((cycle) => cycle.dueAtMs),
    [
      new Date(2026, 7, 21, 7, 0, 0).getTime(),
      new Date(2026, 7, 22, 7, 0, 0).getTime(),
      new Date(2026, 7, 23, 7, 0, 0).getTime(),
    ],
  );
  assert.equal(sequence, 4);

  // Two days on, that day can no longer be the date of any slot ahead.
  const muchLater = new Date(2026, 7, 23, 8, 0, 0).getTime();
  const pruned = await fillAlarmDefinitionSchedule(
    {
      ...refilled.definition,
      cycles: refilled.definition.cycles.filter((c) => c.phase !== 'armed'),
    },
    muchLater,
    gateway,
    () => `cycle-${++sequence}`,
  );
  assert.ok(!pruned.definition.cycles.some((c) => c.phase === 'suppressed'));
  assert.equal(pruned.definition.cycles.length, 3);
});

test('refill retains an old dismissed cycle until its pending cleanup clears', async () => {
  const createdAt = new Date(2026, 7, 20, 6).getTime();
  const now = new Date(2026, 7, 23, 8).getTime();
  const gateway: AlarmSchedulingGateway = {
    scheduleMain: async ({ cycleId }) => `main-${cycleId}`,
    scheduleCheckIn: async ({ cycleId }) => `check-${cycleId}`,
  };
  let sequence = 0;
  const makeCycleId = () => `cycle-${++sequence}`;
  const initial = await fillAlarmDefinitionSchedule({
    id: 'alarm-daily',
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('daily', createdAt),
    enabled: true,
    createdAtMs: createdAt,
    cycles: [],
  }, createdAt, gateway, makeCycleId);
  const [first, second] = initial.definition.cycles;
  const dismissed = {
    ...first,
    phase: 'dismissed' as const,
    snooze: {
      count: 0,
      pending: { requestedId: 'pending-snooze', dueAtMs: first.dueAtMs + 300_000 },
    },
  };
  const refilled = await fillAlarmDefinitionSchedule({
    ...initial.definition,
    cycles: [dismissed, { ...second, phase: 'dismissed' }],
  }, now, gateway, makeCycleId);
  assert.deepEqual(refilled.definition.cycles.filter((cycle) => cycle.phase === 'dismissed'), [
    dismissed,
  ]);
  assert.equal(refilled.scheduledCycles.length, 3);

  const { snooze: _pending, ...cleaned } = dismissed;
  const nextRefill = await fillAlarmDefinitionSchedule({
    ...refilled.definition,
    cycles: refilled.definition.cycles.map((cycle) =>
      cycle.cycleId === cleaned.cycleId ? cleaned : cycle,
    ),
  }, now, gateway, makeCycleId);
  assert.equal(nextRefill.definition.cycles.some((cycle) => cycle.phase === 'dismissed'), false);
  assert.equal(nextRefill.scheduledCycles.length, 0);
});

test('suppression before due refills three still-active future occurrences', async () => {
  const now = new Date(2026, 7, 20, 6, 0, 0).getTime();
  const gateway: AlarmSchedulingGateway = {
    scheduleMain: async ({ cycleId }) => `main-${cycleId}`,
    scheduleCheckIn: async ({ cycleId }) => `check-${cycleId}`,
  };
  let sequence = 0;
  const initial = await fillAlarmDefinitionSchedule(
    {
      id: 'alarm-daily',
      hour: 7,
      minute: 0,
      repeat: makeAlarmRepeat('daily', now),
      enabled: true,
      createdAtMs: now,
      cycles: [],
    },
    now,
    gateway,
    () => `cycle-${++sequence}`,
  );
  const completed = {
    ...initial.definition,
    cycles: initial.definition.cycles.map((cycle, index) =>
      index === 0 ? { ...cycle, phase: 'suppressed' as const } : cycle,
    ),
  };

  const refilled = await fillAlarmDefinitionSchedule(
    completed,
    now + 1,
    gateway,
    () => `cycle-${++sequence}`,
  );

  assert.equal(
    refilled.definition.cycles.filter(
      (cycle) =>
        (cycle.phase === 'armed' || cycle.phase === 'step_candidate') &&
        cycle.dueAtMs > now + 1,
    ).length,
    3,
  );
  assert.equal(refilled.definition.cycles.length, 4);
  assert.equal(sequence, 4);
});

test('schedule issue keys ignore the regenerated cycle id and due time', () => {
  const first: AlarmScheduleIssue = {
    kind: 'main_schedule_failed',
    alarmId: 'alarm-1',
    cycleId: 'cycle-1',
    dueAtMs: 1_000,
    code: 'MAIN_REGISTER_FAILED',
  };
  const retried: AlarmScheduleIssue = {
    ...first,
    cycleId: 'cycle-2',
    dueAtMs: 2_000,
  };
  const checkIn: AlarmScheduleIssue = {
    kind: 'check_in_schedule_failed',
    alarmId: 'alarm-1',
    cycleId: 'cycle-3',
    dueAtMs: 3_000,
    mainAlarmId: 'main-3',
    code: 'MAIN_REGISTER_FAILED',
  };

  assert.equal(getAlarmScheduleIssueKey(first), getAlarmScheduleIssueKey(retried));
  assert.notEqual(getAlarmScheduleIssueKey(first), getAlarmScheduleIssueKey(checkIn));
  assert.notEqual(
    getAlarmScheduleIssueKey(first),
    getAlarmScheduleIssueKey({ ...first, alarmId: 'alarm-2' }),
  );
});

test('a refill reports a problem once until it goes away', () => {
  const first = reconcileReportedScheduleProblems(new Set(), ['main:alarm-1']);
  assert.equal(first.hasNew, true);
  assert.deepEqual([...first.reported], ['main:alarm-1']);

  const repeated = reconcileReportedScheduleProblems(first.reported, [
    'main:alarm-1',
  ]);
  assert.equal(repeated.hasNew, false);
  assert.deepEqual([...repeated.reported], ['main:alarm-1']);

  const another = reconcileReportedScheduleProblems(repeated.reported, [
    'main:alarm-1',
    'check:alarm-2',
  ]);
  assert.equal(another.hasNew, true);
  assert.deepEqual([...another.reported].sort(), [
    'check:alarm-2',
    'main:alarm-1',
  ]);

  const resolved = reconcileReportedScheduleProblems(another.reported, []);
  assert.equal(resolved.hasNew, false);
  assert.equal(resolved.reported.size, 0);

  const recurred = reconcileReportedScheduleProblems(resolved.reported, [
    'main:alarm-1',
  ]);
  assert.equal(recurred.hasNew, true);
});

test('the main notification is told whether the alarm repeats', async () => {
  const now = new Date(2026, 7, 20, 6, 0, 0).getTime();
  const cases = [
    { repeat: makeAlarmRepeat('today', now), repeats: false },
    { repeat: makeAlarmRepeat('daily', now), repeats: true },
    { repeat: makeAlarmRepeat('weekdays', now), repeats: true },
    { repeat: makeAlarmRepeat('custom', now, [1, 3]), repeats: true },
  ];

  for (const { repeat, repeats } of cases) {
    const seen: boolean[] = [];
    const gateway: AlarmSchedulingGateway = {
      scheduleMain: async (input) => {
        seen.push(input.repeats);
        return `main-${input.cycleId}`;
      },
      scheduleCheckIn: async ({ cycleId }) => `check-${cycleId}`,
    };
    let sequence = 0;

    await fillAlarmDefinitionSchedule(
      {
        id: 'alarm-1',
        hour: 7,
        minute: 0,
        repeat,
        enabled: true,
        createdAtMs: now,
        cycles: [],
      },
      now,
      gateway,
      () => `cycle-${++sequence}`,
    );

    assert.ok(seen.length > 0, repeat.kind);
    assert.deepEqual(
      seen,
      seen.map(() => repeats),
      repeat.kind,
    );
  }
});

function issue(
  kind: AlarmScheduleIssue['kind'],
  alarmId: string,
): AlarmScheduleIssue {
  return kind === 'main_schedule_failed'
    ? { kind, alarmId, cycleId: 'cycle', dueAtMs: 1_000, code: 'MAIN_REGISTER_FAILED' }
    : {
        kind,
        alarmId,
        cycleId: 'cycle',
        dueAtMs: 1_000,
        mainAlarmId: 'main',
        code: 'MAIN_REGISTER_FAILED',
      };
}

test('a refill attempt records the alarms it reported an issue for', () => {
  assert.deepEqual(
    recordRefillAttempt(new Set(), {
      attemptedAlarmIds: ['alarm-1', 'alarm-2', 'alarm-3'],
      issues: [
        issue('main_schedule_failed', 'alarm-1'),
        issue('check_in_schedule_failed', 'alarm-3'),
      ],
    }),
    new Set(['alarm-1', 'alarm-3']),
  );
});

test('a refill attempt records the alarms it skipped', () => {
  assert.deepEqual(
    recordRefillAttempt(new Set(), {
      attemptedAlarmIds: ['alarm-1', 'alarm-2'],
      issues: [],
      skippedAlarmIds: ['alarm-2'],
    }),
    new Set(['alarm-2']),
  );
});

test('a successful refill clears the alarms it covered and keeps the others', () => {
  const previous = new Set(['alarm-1', 'alarm-2']);

  const next = recordRefillAttempt(previous, {
    attemptedAlarmIds: ['alarm-1'],
    issues: [],
  });

  assert.deepEqual(next, new Set(['alarm-2']));
  assert.deepEqual(previous, new Set(['alarm-1', 'alarm-2']));
});

test('a refill attempt replaces the earlier result for the alarms it covered', () => {
  assert.deepEqual(
    recordRefillAttempt(new Set(['alarm-1']), {
      attemptedAlarmIds: ['alarm-1', 'alarm-2'],
      issues: [issue('main_schedule_failed', 'alarm-2')],
    }),
    new Set(['alarm-2']),
  );
});

test('a refill that cannot run leaves every enabled alarm short', () => {
  const now = new Date(2026, 7, 20, 6, 0, 0).getTime();
  const alarm = (id: string, enabled: boolean): StoredAlarmDefinition => ({
    id,
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('daily', now),
    enabled,
    createdAtMs: now,
    cycles: [],
  });

  const attempt = getSkippedRefillAttempt([
    alarm('alarm-on', true),
    alarm('alarm-off', false),
  ]);

  assert.deepEqual(
    recordRefillAttempt(new Set(['alarm-off']), attempt),
    new Set(['alarm-on']),
  );
});

test('cycles created by a fill are stamped with their logical date and zone', async () => {
  const now = new Date(2026, 7, 20, 6, 0, 0).getTime();
  const gateway: AlarmSchedulingGateway = {
    scheduleMain: async ({ cycleId }) => `main-${cycleId}`,
    scheduleCheckIn: async ({ cycleId }) => `check-${cycleId}`,
  };
  const definition: StoredAlarmDefinition = {
    id: 'alarm-1',
    hour: 7,
    minute: 0,
    repeat: makeAlarmRepeat('daily', now),
    enabled: true,
    createdAtMs: now,
    cycles: [],
  };
  const result = await fillAlarmDefinitionSchedule(
    definition,
    now,
    gateway,
    undefined,
    currentPlanningZone(),
  );
  assert.ok(result.definition.cycles.length > 0);
  for (const cycle of result.definition.cycles) {
    assert.equal(cycle.planningZone, currentPlanningZone());
    assert.equal(
      cycle.logicalDateKey,
      new Date(cycle.dueAtMs).toLocaleDateString('sv-SE'),
    );
  }
});

test('a zone change while registration awaits keeps the original date and zone', async () => {
  const previous = process.env.TZ;
  process.env.TZ = 'Asia/Tokyo';
  try {
    const now = new Date(2026, 9, 15, 6, 0, 0).getTime();
    const definition: StoredAlarmDefinition = {
      id: 'alarm-tz',
      hour: 7,
      minute: 0,
      repeat: makeAlarmRepeat('daily', now),
      enabled: true,
      createdAtMs: now,
      cycles: [],
    };
    const gateway: AlarmSchedulingGateway = {
      scheduleMain: async ({ cycleId }) => {
        // The device moves to Los Angeles while the OS call is in flight.
        process.env.TZ = 'America/Los_Angeles';
        return `main-${cycleId}`;
      },
      scheduleCheckIn: async ({ cycleId }) => `check-${cycleId}`,
    };
    let sequence = 0;
    const result = await fillAlarmDefinitionSchedule(
      definition,
      now,
      gateway,
      () => `cycle-${++sequence}`,
      'Asia/Tokyo',
    );
    // 07:00 Tokyo on Oct 15 is Oct 14 15:00 in Los Angeles.
    assert.equal(result.definition.cycles[0].logicalDateKey, '2026-10-15');
    assert.equal(result.definition.cycles[0].planningZone, 'Asia/Tokyo');
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('an unknown planning zone stamps no identity instead of inventing one', () => {
  assert.deepEqual(stampOccurrence(Date.now(), 'Not/AZone'), {});
});
