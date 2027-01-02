import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { FEATURES, unlessAbsent } from './active-feature.js';
import { checkedOut } from './checked-out.js';

const RULES = 'AGENTS.md';
const DECISIONS = 'docs/adr';
const DECISION = /^(?!0000-template\.)\d.*\.md$/;

const isOn = (value = ''): boolean => !/^(?:0|false)?$/.test(value);

/**
 * A build server and a cloud session have a new clone each time.
 * A second worktree belongs to somebody who knows the project.
 */
const isNewcomer = (projectDir: string, env: NodeJS.ProcessEnv): boolean =>
  !isOn(env.CI) && !isOn(env.CLAUDE_CODE_REMOTE) && !checkedOut(projectDir).isSecond;

/** What Claude tells someone once who got the project with git: where its rules, notes and decisions are. */
export function firstSessionLines(projectDir: string, env: NodeJS.ProcessEnv): string[] {
  const isThere = (...place: string[]): boolean => existsSync(path.join(projectDir, ...place));
  const namesIn = (place: string): string[] =>
    unlessAbsent(() => readdirSync(path.join(projectDir, place)), []);
  if (!isThere(RULES) || !isNewcomer(projectDir, env)) return [];
  const places = [`the rules are in ${RULES}`];
  const hasNotes = namesIn(FEATURES).some(
    (name) => name !== '_template' && isThere(FEATURES, name, 'MEMORY.md'),
  );
  if (hasNotes) places.push(`the notes in ${FEATURES}`);
  if (namesIn(DECISIONS).some((name) => DECISION.test(name))) places.push(`the decisions in ${DECISIONS}`);
  const last = places.pop() ?? '';
  const told = places.length === 0 ? last : `${places.join(', ')} and ${last}`;
  return [
    `First session in this project on this computer: after your answer, tell the user in one sentence that ${told}.`,
  ];
}
