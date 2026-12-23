import assert from 'node:assert/strict';
import test from 'node:test';

import { clockNotice } from '../src/app/core/clockNotice';

const failure = { tone: 'danger', text: 'Retry later', code: 'DUE_TRANSITION_FAILED' } as const;

test('the same automatic clock failure preserves the displayed message and scroll position', () => {
  assert.equal(clockNotice(failure, { ...failure }), failure);
});

test('a changed or previously dismissed clock warning starts fresh', () => {
  for (const next of [
    { ...failure, code: 'STORAGE_RESET_PENDING' },
    { ...failure, text: '再度お試しください' },
    { ...failure, tone: 'warning' as const },
  ]) {
    assert.equal(clockNotice(failure, next), next);
  }
  assert.equal(clockNotice(null, failure), failure);
  assert.equal(clockNotice(failure, null), null);
});
