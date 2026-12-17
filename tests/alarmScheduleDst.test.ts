/// <reference types="node" />

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getUpcomingAlarmTimes,
  isDueTimeWallClockAligned,
  makeAlarmRepeat,
} from '../src/alarmSchedule';
import { fillAlarmDefinitionSchedule } from '../src/alarmScheduling';
import type { StoredAlarm, StoredAlarmDefinition } from '../src/alarmStorage';

function setZone(t: test.TestContext, zone: string): void {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
}

const timestamps = (values: string[]) => values.map((value) => Date.parse(value));

test('New York spring-forward normalizes Sunday only and keeps weekdays at 02:30', (t) => {
  setZone(t, 'America/New_York');
  const now = Date.parse('2027-03-14T05:00:00Z');
  const daily = makeAlarmRepeat('daily', now);
  const due = getUpcomingAlarmTimes(now, 2, 30, daily, 3);
  assert.deepEqual(due, timestamps([
    '2027-03-14T07:30:00Z', '2027-03-15T06:30:00Z', '2027-03-16T06:30:00Z',
  ]));
  assert.ok(due.every((at) => isDueTimeWallClockAligned(at, 2, 30, daily)));
  assert.deepEqual(
    getUpcomingAlarmTimes(now, 2, 30, makeAlarmRepeat('weekdays', now), 2),
    due.slice(1),
  );
});

test('New York fall-back uses the first 01:30 and never repeats it that day', (t) => {
  setZone(t, 'America/New_York');
  const now = Date.parse('2027-11-07T04:00:00Z');
  const daily = makeAlarmRepeat('daily', now);
  const expected = timestamps(['2027-11-07T05:30:00Z', '2027-11-08T06:30:00Z']);
  assert.deepEqual(getUpcomingAlarmTimes(now, 1, 30, daily, 2), expected);
  assert.deepEqual(getUpcomingAlarmTimes(expected[0], 1, 30, daily, 1), expected.slice(1));
});

test('Lord Howe half-hour spring gap applies to one date', (t) => {
  setZone(t, 'Australia/Lord_Howe');
  const now = Date.parse('2027-10-02T13:30:00Z');
  assert.deepEqual(
    getUpcomingAlarmTimes(now, 2, 15, makeAlarmRepeat('daily', now), 2),
    timestamps(['2027-10-02T15:45:00Z', '2027-10-03T15:15:00Z']),
  );
});

test('Lord Howe half-hour fall overlap picks the earlier instant', (t) => {
  setZone(t, 'Australia/Lord_Howe');
  const now = Date.parse('2027-04-03T13:00:00Z');
  assert.deepEqual(
    getUpcomingAlarmTimes(now, 1, 45, makeAlarmRepeat('daily', now), 2),
    timestamps(['2027-04-03T14:45:00Z', '2027-04-04T15:15:00Z']),
  );
});

test('a midnight gap normalizes only the transition date', (t) => {
  setZone(t, 'America/Santiago');
  const now = Date.parse('2024-09-08T03:59:00Z');
  assert.deepEqual(
    getUpcomingAlarmTimes(now, 0, 15, makeAlarmRepeat('daily', now), 3),
    timestamps(['2024-09-08T04:15:00Z', '2024-09-09T03:15:00Z', '2024-09-10T03:15:00Z']),
  );
});

test('a 30-day midnight schedule includes leap day and crosses DST', (t) => {
  setZone(t, 'America/New_York');
  const now = Date.parse('2028-02-28T05:00:00Z');
  const due = getUpcomingAlarmTimes(now, 0, 0, makeAlarmRepeat('daily', now), 30);
  const expected = Array.from({ length: 30 }, (_, index) => {
    const day = 29 + index;
    return Date.UTC(2028, 1, day, index <= 12 ? 5 : 4);
  });
  assert.deepEqual(due, expected);
});

for (const stamped of [true, false]) {
  for (const crossZone of [false, true]) {
    const identityKind = stamped ? 'stamped' : 'legacy';
    const scenario = crossZone ? 'after switching to Honolulu' : 'in New York';
    test(`daily refill preserves the occupied Monday date ${scenario} (${identityKind})`, async (t) => {
      const originalZone = 'America/New_York';
      const planningZone = crossZone ? 'Pacific/Honolulu' : originalZone;
      setZone(t, planningZone);
      const now = Date.parse(crossZone ? '2027-03-14T10:00:00Z' : '2027-03-15T04:00:00Z');
      const existing: StoredAlarm = {
        alarmId: 'alarm',
        cycleId: 'old-monday',
        mainAlarmId: 'main-old-monday',
        dueAtMs: Date.parse('2027-03-15T07:30:00Z'),
        armedAtMs: Date.parse('2027-03-14T05:00:00Z'),
        phase: 'armed',
        stepCount: 0,
        stepCandidateRecorded: false,
        ...(stamped ? { logicalDateKey: '2027-03-15', planningZone: originalZone } : {}),
      };
      const definition: StoredAlarmDefinition = {
        id: 'alarm',
        hour: 2,
        minute: 30,
        repeat: makeAlarmRepeat('daily', now),
        enabled: true,
        createdAtMs: existing.armedAtMs,
        cycles: [existing],
      };
      let sequence = 0;
      const result = await fillAlarmDefinitionSchedule(
        definition,
        now,
        {
          scheduleMain: async ({ cycleId }) => `main-${cycleId}`,
          scheduleCheckIn: async ({ cycleId }) => `check-${cycleId}`,
        },
        () => `new-${++sequence}`,
        planningZone,
        crossZone && !stamped ? originalZone : undefined,
      );
      assert.deepEqual(result.issues, []);
      assert.deepEqual(
        result.definition.cycles,
        [existing, ...result.scheduledCycles].sort((a, b) => a.dueAtMs - b.dueAtMs),
      );
      assert.deepEqual(
        result.scheduledCycles.map((cycle) => cycle.dueAtMs),
        timestamps(crossZone
          ? ['2027-03-14T12:30:00Z', '2027-03-16T12:30:00Z']
          : ['2027-03-16T06:30:00Z', '2027-03-17T06:30:00Z']),
      );
    });
  }
}
