import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getNextAlarmTime, getUpcomingAlarmTimes, isAlarmRepeat, localDateKey,
  makeAlarmRepeat, makeNextOneTimePlan, sameAlarmPlan,
} from '../src/alarmSchedule';

test('an explicit one-time target uses the next local occurrence and expires there', () => {
  const now = new Date(2026, 11, 31, 22).getTime();
  const tomorrow = new Date(2027, 0, 1, 7).getTime();
  const plan = makeNextOneTimePlan(now, 7, 0);
  assert.equal(plan.dueAtMs, tomorrow);
  assert.equal(plan.repeat.dateKey, localDateKey(tomorrow));
  assert.equal(isAlarmRepeat(plan.repeat), true);
  assert.deepEqual(getUpcomingAlarmTimes(now, 7, 0, plan.repeat), [tomorrow]);
  assert.equal(getNextAlarmTime(tomorrow, 7, 0, plan.repeat), null);
  assert.equal(getNextAlarmTime(now, 7, 0, makeAlarmRepeat('today', now)), null);
});

test('a later time stays on this date, including a close target for lead-time validation', () => {
  const due = new Date(2026, 1, 1, 7).getTime();
  assert.equal(makeNextOneTimePlan(due - 1, 7, 0).dueAtMs, due);
  assert.equal(makeNextOneTimePlan(due, 7, 0).repeat.dateKey, '2026-02-02');
});

test('duplicate detection compares dates and the effective weekday set, without mutating either plan', () => {
  const now = new Date(2026, 11, 31, 22).getTime();
  const tomorrow = { hour: 7, minute: 0, repeat: makeNextOneTimePlan(now, 7, 0).repeat };
  assert.equal(sameAlarmPlan(tomorrow, { ...tomorrow }), true);
  assert.equal(sameAlarmPlan(tomorrow, { ...tomorrow, repeat: makeAlarmRepeat('today', now) }), false);
  const weekdays = { ...tomorrow, repeat: makeAlarmRepeat('weekdays', now) };
  const custom = { ...tomorrow, repeat: makeAlarmRepeat('custom', now, [1,2,3,4,5]) };
  custom.repeat.weekdays.reverse();
  assert.equal(sameAlarmPlan(weekdays, custom), true);
  assert.deepEqual(custom.repeat.weekdays, [5,4,3,2,1]);
  assert.equal(sameAlarmPlan(weekdays, { ...custom, minute: 1 }), false);
  assert.equal(sameAlarmPlan(weekdays, tomorrow), false);
});

test('after spring forward the preview agrees with the saved target the next day', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    const now = new Date(2027, 2, 14, 18).getTime();
    const plan = makeNextOneTimePlan(now, 2, 30);
    assert.equal(plan.dueAtMs, new Date(2027, 2, 15, 2, 30).getTime());
    assert.equal(getNextAlarmTime(now, 2, 30, plan.repeat), plan.dueAtMs);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
