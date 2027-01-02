import { expect, it, vi } from 'vitest';
import { preCompact } from '../src/hooks/runtime/memory/pre-compact.js';
import { tempDir } from './helpers.js';

// No real feature has such a name today, so the reader is replaced to show that the hook does not rely on that.
vi.mock('../src/hooks/runtime/memory/active-feature.js', () => ({
  POINTER_FILE: 'pointer',
  activeFeature: () => ({
    memory: { name: 'log\u001bin', file: 'docs/\u202Elogin.md', text: '## Next step\n\nAdd the form.\n' },
  }),
}));

it('escapes a control character in the name and the file of the feature', () => {
  const answer = preCompact.answer({ payload: {} }, { projectDir: tempDir(), home: tempDir() });
  const words = answer.kind === 'done' ? answer.plain : '';
  expect(words).toContain(
    "The project's file docs/\\u202elogin.md names the feature in progress, log\\u001bin.",
  );
});
