/// <reference types="node" />

import assert from 'node:assert/strict';
import test from 'node:test';

import { createAlarmSoundPlayback } from '../src/alarmSoundPlayback';

function deferredSetup() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function player(events: string[], error?: Error) {
  return {
    loop: false,
    volume: 0,
    play() {
      events.push('play');
      if (error) throw error;
    },
    pause() { events.push('pause'); },
    release() { events.push('release'); },
  };
}

test('B plays after stop supersedes A during setup, even while A is pending', async () => {
  const setupA = deferredSetup();
  const setupB = deferredSetup();
  const setups = [setupA, setupB];
  const events: string[] = [];
  const playback = createAlarmSoundPlayback(
    () => setups.shift()!.promise,
    () => player(events),
  );

  const startA = playback.start();
  playback.stop();
  const startB = playback.start();
  setupB.resolve();
  const result = await Promise.race([
    startB.then(() => 'started'),
    new Promise<string>((resolve) => setImmediate(() => resolve('pending'))),
  ]);
  setupA.resolve();
  await Promise.all([startA, startB]);

  assert.equal(result, 'started');
  assert.deepEqual(events, ['play']);
});

test('setup rejection retries while requested and propagates the last failure', async () => {
  const events: string[] = [];
  const first = new Error('first setup failure');
  const last = new Error('last setup failure');
  let attempts = 0;
  const playback = createAlarmSoundPlayback(async () => {
    attempts += 1;
    if (attempts === 1) throw first;
    if (attempts === 2) throw last;
  }, () => player(events));

  await assert.rejects(playback.start(), (error) => error === last);
  assert.equal(attempts, 2);
  assert.deepEqual(events, []);

  await playback.start();
  assert.deepEqual(events, ['play']);
});

test('thrown play releases failed players and allows a fresh start after exhaustion', async () => {
  const events: string[] = [];
  const failure = new Error('play failed');
  let players = 0;
  const playback = createAlarmSoundPlayback(async () => {}, () => {
    players += 1;
    return player(events, players <= 2 ? failure : undefined);
  });

  await assert.rejects(playback.start(), (error) => error === failure);
  assert.deepEqual(events, ['play', 'release', 'play', 'release']);

  await playback.start();
  playback.stop();
  assert.deepEqual(events, ['play', 'release', 'play', 'release', 'play', 'pause', 'release']);
});

test('terminal stop during setup prevents player creation and retry', async () => {
  for (const rejectSetup of [false, true]) {
    const setup = deferredSetup();
    const events: string[] = [];
    let attempts = 0;
    const playback = createAlarmSoundPlayback(() => {
      attempts += 1;
      return setup.promise;
    }, () => player(events));

    const pending = playback.start();
    playback.stop();
    if (rejectSetup) setup.reject(new Error('obsolete setup'));
    else setup.resolve();
    await pending;

    assert.equal(attempts, 1);
    assert.deepEqual(events, []);
  }
});

test('release failure after the first play failure still allows the retry to play', async () => {
  const events: string[] = [];
  const failedPlayer = player(events, new Error('play failed'));
  const players = [
    {
      ...failedPlayer,
      release() {
        failedPlayer.release();
        throw new Error('release failed');
      },
    },
    player(events),
  ];
  const playback = createAlarmSoundPlayback(async () => {}, () => players.shift()!);

  await playback.start();
  assert.deepEqual(events, ['play', 'release', 'play']);
});

test('stop attempts release after a pause failure and allows a fresh start', async () => {
  const events: string[] = [];
  const activePlayer = player(events);
  const players = [
    {
      ...activePlayer,
      pause() {
        activePlayer.pause();
        throw new Error('pause failed');
      },
      release() {
        activePlayer.release();
        throw new Error('release failed');
      },
    },
    player(events),
  ];
  const playback = createAlarmSoundPlayback(async () => {}, () => players.shift()!);

  await playback.start();
  playback.stop();
  await playback.start();
  assert.deepEqual(events, ['play', 'pause', 'release', 'play']);
});
