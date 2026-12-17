/// <reference types="node" />

import assert from 'node:assert/strict';
import { Module } from 'node:module';
import test from 'node:test';
import React from 'react';

import type { NotificationDeliveryState } from '../src/notificationDelivery';
import { ja } from './support/text';

test('overlapping delivery rechecks honor the latest revocation and restoration', async (t) => {
  const pendingReads: Array<(state: NotificationDeliveryState) => void> = [];
  const modules = {
    'react-native': { Platform: { OS: 'ios' } },
    '../src/notificationService': {
      readNotificationDelivery: () => new Promise<NotificationDeliveryState>((resolve) => {
        pendingReads.push(resolve);
      }),
    },
  };

  for (const [specifier, exports] of Object.entries(modules)) {
    const id = require.resolve(specifier);
    const original = require.cache[id];
    const stub = new Module(id);
    stub.exports = exports;
    stub.loaded = true;
    require.cache[id] = stub;
    t.after(() => {
      if (original) require.cache[id] = original;
      else delete require.cache[id];
    });
  }

  // Retain hook slots across renders without a native or browser renderer.
  type State = NotificationDeliveryState | null;
  let state: State = null;
  const checkRef = { current: 0 };
  t.mock.method(React, 'useState', () => [
    state,
    (next: React.SetStateAction<State>) => {
      state = typeof next === 'function' ? next(state) : next;
    },
  ]);
  t.mock.method(React, 'useRef', () => checkRef);
  t.mock.method(React, 'useCallback', (callback: unknown) => callback);

  const { useNotificationDelivery } =
    require('../src/app/useNotificationDelivery') as typeof import('../src/app/useNotificationDelivery');
  const render = () => useNotificationDelivery(() => ja, () => {});
  const { refreshNotificationDelivery } = render();

  const initial = refreshNotificationDelivery();
  pendingReads.shift()!('ok');
  await initial;
  assert.equal(render().notificationDelivery, 'ok');

  const earlierPositive = refreshNotificationDelivery();
  const revoked = refreshNotificationDelivery();
  assert.equal(render().notificationDelivery, 'unknown');
  pendingReads.shift()!('ok');
  await earlierPositive;
  assert.equal(render().notificationDelivery, 'unknown');
  pendingReads.shift()!('off');
  await revoked;
  assert.equal(render().notificationDelivery, 'off');

  const earlierRevoked = refreshNotificationDelivery();
  const restored = refreshNotificationDelivery();
  assert.equal(render().notificationDelivery, 'off');
  const finishEarlierRevoked = pendingReads.shift()!;
  pendingReads.shift()!('ok');
  await restored;
  assert.equal(render().notificationDelivery, 'ok');
  finishEarlierRevoked('off');
  await earlierRevoked;
  assert.equal(render().notificationDelivery, 'ok');
});
