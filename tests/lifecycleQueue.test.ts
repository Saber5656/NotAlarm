/// <reference types="node" />

import assert from 'node:assert/strict';
import test from 'node:test';

import { createLifecycleQueue } from '../src/app/core/lifecycleQueue';

test('foreground recovery supersedes held launch maintenance and its failure still surfaces', async () => {
  const enqueue = createLifecycleQueue();
  const started: string[] = [];
  let finishMaintenance!: () => void;
  const maintenanceHeld = new Promise<void>((resolve) => {
    finishMaintenance = resolve;
  });
  const launch = enqueue(async () => {
    started.push('launch recovery');
    return async (isCurrent: () => boolean) => {
      assert.equal(isCurrent(), true);
      started.push('launch maintenance');
      await maintenanceHeld;
      assert.equal(isCurrent(), false);
      throw new Error('maintenance failed');
    };
  });
  const rejection = assert.rejects(launch, /maintenance failed/);
  void rejection.catch(() => undefined);
  await new Promise<void>((resolve) => setImmediate(resolve));

  const foreground = enqueue(async () => {
    started.push('foreground recovery');
    return async (isCurrent: () => boolean) => {
      assert.equal(isCurrent(), true);
      started.push('foreground maintenance');
    };
  });

  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.deepEqual(started, ['launch recovery', 'launch maintenance', 'foreground recovery']);
  } finally {
    finishMaintenance();
  }
  await Promise.all([rejection, foreground]);
  assert.equal(started.at(-1), 'foreground maintenance');
});

test('concurrent recoveries stay ordered after a failed recovery', async () => {
  const enqueue = createLifecycleQueue();
  const started: string[] = [];
  let finishRecovery!: () => void;
  const recoveryHeld = new Promise<void>((resolve) => {
    finishRecovery = resolve;
  });
  const first = enqueue(async () => {
    started.push('first activation');
    await recoveryHeld;
    throw new Error('recovery failed');
  });
  const rejection = assert.rejects(first, /recovery failed/);
  const second = enqueue(async () => {
    started.push('second activation');
  });

  await Promise.resolve();
  assert.deepEqual(started, ['first activation']);
  finishRecovery();
  await Promise.all([rejection, second]);
  assert.deepEqual(started, ['first activation', 'second activation']);
});
