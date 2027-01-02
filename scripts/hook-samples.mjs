import { BRAND } from '../src/core/brand.ts';

export const EDITED_FILE = 'src/latency.ts';
export const MEMORY_FILE = 'docs/features/latency/MEMORY.md';
// Built at run time, so this script holds no likely secret.
const TOKEN = `ghp_${'a'.repeat(36)}`;
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const write = (content) => ({ tool_name: 'Write', tool_input: { file_path: 'src/new.ts', content } });
// The tools init records for a TS project; the timing project installs neither.
const RECORDED = { formatters: ['prettier'], linters: ['eslint'] };
// No runner takes this command, so stop-check reads git and hashes the changes but starts no test.
const STOP = { 'checks.stop': ['npx', 'vitest', 'run'] };
/** A payload to answer in another timing project, such as one whose config sets no stop-check command. */
const elsewhere = (project, payload) => ({ project, payload });
/** A function that says enough for the duplicate checker to compare it. */
const slug = (name) =>
  `export function ${name}(text) {\n  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');\n}\n`;

const STYLE_FILE = 'src/latency.css';
const STYLES = Array.from(
  { length: 500 },
  (_, index) => `.rule-${index} {\n  color: rgb(${index % 256} 40 90);\n  gap: ${index + 2}px;\n}\n`,
).join('');
const TOKENS = {
  color: { $type: 'color' },
  space: { $type: 'dimension' },
};
for (let index = 0; index < 1_000; index += 1) {
  const components = [(index % 256) / 255, 40 / 255, 90 / 255];
  TOKENS.color[`shade-${index}`] = { $value: { colorSpace: 'srgb', components, alpha: 1 } };
  TOKENS.space[`step-${index}`] = { $value: { value: index + 2, unit: 'px' } };
}

/** What each hook answers while it is timed: a common call, one it blocks and the heaviest it accepts. */
export const SAMPLES = {
  'guard-bash': [
    bash('npm test'),
    bash('git push origin main -f'),
    bash(`rm -${'rf'.repeat(3_900)}; git push --force origin main`),
  ],
  'guard-secrets': [
    write(`export const lines = [\n${'  "plain text",\n'.repeat(500)}];\n`),
    write(`const token = '${TOKEN}';\n`),
    {
      tool_name: 'Edit',
      tool_input: { file_path: EDITED_FILE, old_string: 'line 900', new_string: 'line 9000' },
    },
  ],
  'pre-compact': [
    { trigger: 'manual' },
    { trigger: 'auto' },
    { hook_event_name: 'PostCompact', compact_summary: 'The next step is to run the tests. '.repeat(500) },
  ],
  'session-start': [{ source: 'startup' }, { source: 'compact' }, { source: 'resume' }],
  // The first file's tool is not installed, the second is outside the project, and no tool takes the third.
  // So the time of a formatter itself never counts (ADR-0015).
  'format-on-edit': [
    { tool_name: 'Write', tool_input: { file_path: EDITED_FILE } },
    { tool_name: 'Edit', tool_input: { file_path: '../outside.ts' } },
    { tool_name: 'Edit', tool_input: { file_path: '.gitignore' } },
  ],
  // A second copy of a function, an edit that adds no function, and a file that is not source code.
  duplicates: [
    {
      tool_name: 'Write',
      tool_input: { file_path: 'src/post.ts', content: slug('createSlug') },
      tool_response: { type: 'create' },
    },
    { tool_name: 'Edit', tool_input: { file_path: EDITED_FILE, old_string: 'line 1', new_string: 'line 2' } },
    { tool_name: 'Edit', tool_input: { file_path: MEMORY_FILE, old_string: 'a', new_string: 'b' } },
    { hook_event_name: 'SessionStart', source: 'startup' },
  ],
  // A style sheet of 500 rules whose values are all among the project's 2,000 design tokens.
  // Then an edit without a fixed value, and a file that is no UI file.
  'design-values': [
    {
      tool_name: 'Write',
      tool_input: { file_path: STYLE_FILE, content: STYLES },
      tool_response: { type: 'create' },
    },
    { tool_name: 'Edit', tool_input: { file_path: STYLE_FILE, old_string: 'a', new_string: 'b' } },
    { tool_name: 'Edit', tool_input: { file_path: EDITED_FILE, old_string: 'line 1', new_string: 'line 2' } },
  ],
  // A check that passed, one that failed, an edit, and a stop where tests, proof and notes all look at the change.
  // The stop's command is one no runner takes, and the other project sets none: no sample starts a test (ADR-0015).
  'turn-checks': [
    { hook_event_name: 'PostToolUse', ...bash('npm test') },
    {
      hook_event_name: 'PostToolUseFailure',
      ...bash('npm test'),
      error: 'expected 1 to be 2\n'.repeat(2_000),
    },
    { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: EDITED_FILE } },
    { hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Done.' },
    { hook_event_name: 'Stop', stop_hook_active: true, last_assistant_message: 'Done.' },
    elsewhere('unset', { hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'Done.' }),
  ],
};

/** The hook that Claude Code starts in the background after a shell command that passed, and a check it notes. */
export const BACKGROUND = {
  hook: 'turn-checks',
  payload: { hook_event_name: 'PostToolUse', ...bash('npm test') },
};

// A feature memory at the template's 80-line limit, and a map with an Overview, for the memory hooks to read.
const DECISIONS = Array.from(
  { length: 40 },
  (_, index) => `- 2026-09-${String((index % 28) + 1).padStart(2, '0')}: Decision ${index}. Why: a reason.`,
);
const MEMORY = [
  '# Feature: latency',
  '',
  'Status: in progress | Branch: main',
  '',
  '## Goal',
  '',
  'Time the hooks.',
];

/** The files of the timing project, by path, besides EDITED_FILE. */
export const PROJECT_FILES = {
  '.gitignore': `${BRAND.stateDir}/local/\n`,
  [`${BRAND.stateDir}/config.json`]: `${JSON.stringify({ preset: 'full', options: { 'format-on-edit': RECORDED, 'stop-check': STOP } })}\n`,
  [`${BRAND.stateDir}/lock.json`]: '{"modules":["feature-memory","proof","stop-check"]}\n',
  [`${BRAND.stateDir}/local/active-feature`]: 'latency\n',
  [MEMORY_FILE]: [
    ...MEMORY,
    '',
    '## Decisions',
    '',
    ...DECISIONS,
    '',
    '## Next step',
    '',
    'Measure.',
    '',
  ].join('\n'),
  [STYLE_FILE]: STYLES,
  'docs/design/design.tokens.json': `${JSON.stringify(TOKENS, null, 2)}\n`,
  'src/text.ts': slug('slugify'),
  'src/post.ts': slug('createSlug'),
  'docs/architecture.md': `# Map\n\n## Overview\n\n${'The app has layers. '.repeat(200)}\n`,
};
