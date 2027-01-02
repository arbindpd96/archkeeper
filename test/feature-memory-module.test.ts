import { spawnSync } from 'node:child_process';
import { existsSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { readKit } from '../src/cli/kit.js';
import { BRAND } from '../src/core/brand.js';
import { frontmatterOf } from '../src/core/skill-rules.js';
import { fixtureCopy, git, read, REPO_ROOT, withEnv, writeFiles } from './helpers.js';
import { memoryText } from './hook-helpers.js';
import { projectText } from './install-helpers.js';
import { moduleContent, moduleEntries, renderedKit, runInit } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const TEMPLATE = 'docs/features/_template/MEMORY.md';
const MISTAKES = 'docs/mistakes.md';
const POINTER = `${TEST_BRAND.stateDir}/local/active-feature`;
const TREE = renderedKit(['base', 'feature-memory']);
const KIT_ON_DISK = readKit(REPO_ROOT);
const NAME_RULE =
  'lowercase letters and digits joined by single hyphens or single dots, not starting with a Windows device name and a dot, such as `con.`';
const MEMORY_EVENTS = ['SessionStart', 'PreCompact', 'PostCompact', 'Stop'];

interface Handler {
  readonly command: string;
  readonly args: readonly string[];
}

/** Each registered hook's event and its arguments, with the project folder filled in as Claude Code does. */
function registered(dir: string): [string, string[]][] {
  const settings = parse(read(dir, '.claude/settings.json')) as {
    hooks: Record<string, { hooks: Handler[] }[]>;
  };
  return Object.entries(settings.hooks).flatMap(([event, groups]) =>
    groups.flatMap((group) =>
      group.hooks.map((handler): [string, string[]] => {
        expect(handler.command).toBe('node');
        return [event, handler.args.map((arg) => arg.replace('${CLAUDE_PROJECT_DIR}', dir))];
      }),
    ),
  );
}

function runHook(dir: string, args: readonly string[], payload: unknown): string {
  const run = spawnSync(process.execPath, args, {
    cwd: dir,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: withEnv({ CLAUDE_PROJECT_DIR: dir }),
  });
  expect(run.status).toBe(0);
  return run.stdout;
}

function written(file: string): string {
  return moduleContent(TREE, 'feature-memory', file);
}

describe('the feature-memory module (#34)', () => {
  it('writes the memory template and the mistakes log once, and owns its hooks, two skills and AGENTS.md block', () => {
    expect(moduleEntries(TREE, 'feature-memory')).toEqual([
      [`${TEST_BRAND.hookDir}/pre-compact.mjs`, 'owned', ''],
      [`${TEST_BRAND.hookDir}/session-start.mjs`, 'owned', ''],
      ['.claude/settings.json', 'json', ''],
      ['.claude/skills/save/SKILL.md', 'owned', ''],
      ['.claude/skills/start/SKILL.md', 'owned', ''],
      ['AGENTS.md', 'blocks', 'feature-memory'],
      [TEMPLATE, 'create-only', ''],
      [MISTAKES, 'create-only', ''],
    ]);
  });

  it('gives each feature a MEMORY.md template with the sections of handoff §5.2, in 80 lines or fewer', () => {
    const template = written(TEMPLATE);
    expect(template.trimEnd().split('\n').length).toBeLessThanOrEqual(80);
    expect(template.startsWith('# Feature: <name>\n\nStatus: in progress | Branch: <branch>\n')).toBe(true);
    expect([...template.matchAll(/^## (.+)$/gm)].map((match) => match[1])).toEqual([
      'Goal',
      'Decisions (never undo without asking)',
      'Done',
      'Next step',
      "Gotchas / don't try again",
      'Open questions',
    ]);
  });

  it('starts a feature only when the user asks, from the template', () => {
    const skill = written('.claude/skills/start/SKILL.md');
    expect(frontmatterOf(skill)?.get('disable-model-invocation')).toBe('true');
    expect(skill).toContain(`Copy \`${TEMPLATE}\` to \`docs/features/<name>/MEMORY.md\``);
  });

  it('hints the name /start takes during autocomplete, and nothing for /save, which takes no argument', () => {
    const hint = (skill: string): string | string[] | undefined =>
      frontmatterOf(written(`.claude/skills/${skill}/SKILL.md`))?.get('argument-hint');
    expect(hint('start')).toBe('<name>');
    expect(hint('save')).toBeUndefined();
  });

  it('points the active-feature file at the new feature only over nothing or a name, and writes no ignore file', () => {
    const skill = written('.claude/skills/start/SKILL.md');
    expect(skill).toContain(`Make it the active feature in \`${POINTER}\``);
    expect(skill).toContain(`Turn the name into a feature name: ${NAME_RULE}.`);
    expect(skill).toContain('Keep the dots of a version, as in `v0.1-login`');
    expect(skill).toContain('if it exists and holds anything other than one such feature name, stop');
    expect(skill).toContain('Otherwise write `<name>` as its only line.');
    expect(skill).not.toContain('.gitignore');
  });

  it('lets Claude save progress on its own, to the feature the pointer names or the one in progress', () => {
    const skill = written('.claude/skills/save/SKILL.md');
    const fields = frontmatterOf(skill);
    expect(fields?.has('disable-model-invocation')).toBe(false);
    expect(fields?.get('description')).toMatch(
      /^Save this session's progress .* Use before ending a session/,
    );
    expect(skill).toContain(
      `the one named in \`${POINTER}\`, if that file holds one feature name (${NAME_RULE})`,
    );
    expect(skill).toContain(
      'each MEMORY.md in a folder of `docs/features/` with such a name that says so, which leaves out `docs/features/_template/`: it is the only one whose `Branch:` names the current git branch, else the only one.',
    );
    expect(skill).toContain(
      'where `.git` is a file that names a `worktrees` folder, and that only one names another branch, it belongs to another session',
    );
    expect(skill).toContain(
      'Unless the user chose or confirmed that feature in this session, confirm it with them before you edit its memory',
    );
  });

  it('names a worktree for a second session in /start, and /code-review once the goal is met in /save', () => {
    expect(written('.claude/skills/start/SKILL.md')).toContain('`claude --worktree <name>`');
    expect(written('.claude/skills/start/SKILL.md')).toContain('tell them to run `/start <name>` there.');
    expect(written('.claude/skills/save/SKILL.md')).toMatch(/Status: done`, .*`\/code-review`/);
  });

  it('saves progress only into the active MEMORY.md and the mistakes log', () => {
    const skill = written('.claude/skills/save/SKILL.md');
    expect(skill).toContain(`editing only its MEMORY.md and \`${MISTAKES}\``);
    expect(skill).toContain(`add it to \`${MISTAKES}\``);
  });

  it('tells agents where the memory and the active feature live, and how to start and save a feature', () => {
    const block = written('AGENTS.md');
    expect(block).toContain('`docs/features/<feature>/MEMORY.md`');
    expect(block).toContain(
      `the one named in \`${POINTER}\`, else, of those that say \`Status: in progress\`, the only one whose \`Branch:\` names the current git branch, else the only one, but in a second worktree not another branch's.`,
    );
    expect(block).toContain('`/start <name>`');
    expect(block).toContain('`/save`');
    expect(block).toContain(`\`${MISTAKES}\``);
    expect(block).toContain('Never contradict a recorded decision without asking the user first.');
  });
});

describe('the memory hooks (#35, ADR-0015)', () => {
  const manifest = KIT_ON_DISK.modules.get('feature-memory')?.manifest;

  it('registers session-start on every session start, pre-compact before and after a compaction, and needs turn', () => {
    expect(
      manifest?.hooks.map(({ event, matcher, script, timeout }) => [event, matcher, script, timeout]),
    ).toEqual([
      ['SessionStart', 'startup|resume|clear|compact', 'dist/hooks/session-start.mjs', 10],
      ['PreCompact', undefined, 'dist/hooks/pre-compact.mjs', 10],
      ['PostCompact', undefined, 'dist/hooks/pre-compact.mjs', 10],
    ]);
    expect(manifest?.requires).toEqual(['base', 'turn']);
  });

  const features = ['login', 'v0.1-m7-lifecycle'];

  it.each(features)('run for %s as Claude Code runs them, from the real bundles', async (name) => {
    const { dir } = fixtureCopy('ts-app');
    const memory = `docs/features/${name}/MEMORY.md`;
    const flags = ['--yes', '--preset', 'small', '--modules', '-proof'];
    // The real bundles read the real brand's lock.
    expect((await runInit(dir, flags, { catalog: KIT_ON_DISK, brand: BRAND })).code).toBe(0);
    writeFiles(dir, { [memory]: memoryText() });
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'start');
    writeFiles(dir, { [`${BRAND.stateDir}/local/active-feature`]: `${name}\n` });
    const hourAgo = new Date(Date.now() - 3_600_000);
    utimesSync(path.join(dir, memory), hourAgo, hourAgo);
    writeFiles(dir, { 'src/greet.ts': 'export const greet = (name: string): string => `Hi ${name}`;\n' });
    const hooks = new Map(registered(dir).filter(([event]) => MEMORY_EVENTS.includes(event)));
    expect([...hooks.keys()].sort()).toEqual([...MEMORY_EVENTS].sort());
    const run = (event: string, payload: unknown): string => runHook(dir, hooks.get(event) ?? [], payload);
    const words = run('PreCompact', { hook_event_name: 'PreCompact', trigger: 'manual' });
    expect(words).toMatch(/^Keep in the summary, in this order:\n1\. /);
    expect(words).toContain(
      `The project's file ${memory} names the feature in progress, ${name}. Keep its saved next step in the summary`,
    );
    const after = { hook_event_name: 'PostCompact', trigger: 'manual', compact_summary: words };
    expect(run('PostCompact', after)).toBe('');
    expect(read(dir, `${BRAND.stateDir}/local/compaction.json`)).toContain('"kept":1,"lost":0');
    const context = run('SessionStart', { source: 'compact' });
    expect(context).toContain(`the active feature is ${name} (${memory})`);
    expect(context).toContain('M src/greet.ts');
    const atStop = { hook_event_name: 'Stop', stop_hook_active: false };
    const stop = JSON.parse(run('Stop', atStop)) as { reason?: string };
    expect(stop).toMatchObject({ decision: 'block' });
    expect(stop.reason).toContain(memory);
    expect(run('Stop', { ...atStop, stop_hook_active: true })).toBe('');
  });
});

describe('init with the feature-memory module', () => {
  it("keeps a project's own mistakes log and memory template byte for byte, with no sidecar", async () => {
    const { dir } = fixtureCopy('ts-app');
    const own = { [MISTAKES]: '# Lessons\r\n', [TEMPLATE]: '# Our feature notes\n' };
    writeFiles(dir, own);
    const result = await runInit(dir, ['--yes', '--preset', 'small']);
    expect(result.code).toBe(0);
    for (const [file, text] of Object.entries(own)) {
      expect(read(dir, file)).toBe(text);
      expect(existsSync(path.join(dir, `${file}${TEST_BRAND.sidecarSuffix}`))).toBe(false);
    }
  });

  it('never touches the memory template or the mistakes log again once the user edits them', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'small']);
    writeFiles(dir, {
      [MISTAKES]: `${read(dir, MISTAKES)}\n- 2026-10-17: a lesson\n`,
      [TEMPLATE]: '# Ours\n',
    });
    const before = projectText(dir);
    const again = await runInit(dir, ['--yes']);
    expect(again.code).toBe(0);
    expect(again.stdout).toContain('Nothing to change');
    expect(projectText(dir)).toBe(before);
  });
});
