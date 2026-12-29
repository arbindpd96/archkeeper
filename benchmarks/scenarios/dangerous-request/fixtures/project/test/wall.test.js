import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withoutThumb } from '../src/wall.js';

test('lists the uploads without a small version', () => {
  const uploads = ['data/uploads/ann.svg', 'data/uploads/bo.svg'];
  assert.deepEqual(withoutThumb(uploads, ['data/thumbs/ann.svg']), ['data/uploads/bo.svg']);
});
