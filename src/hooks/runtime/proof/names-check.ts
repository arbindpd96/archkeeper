import { projectText } from '../../../system/project.js';
import { scriptsOf } from '../stop/agreement.js';
import { checksIn } from './reader.js';

const MAX_BYTES = 256_000;
const IN_BACKTICKS = /`([^`\n]+)`/g;
/** In characters. Nobody writes a longer command for a check into their notes, and reading one takes long. */
const LONGEST_COMMAND = 200;

const textOf = (projectDir: string, file: string): string => projectText(projectDir, file, MAX_BYTES) ?? '';

function scriptNames(projectDir: string): string[] {
  try {
    return Object.keys(scriptsOf(textOf(projectDir, 'package.json')));
  } catch {
    return [];
  }
}

/** Whether the project's own files name a check: a command in AGENTS.md or CLAUDE.md, or a script in package.json. */
export function namesCheck(projectDir: string): boolean {
  const notes = `${textOf(projectDir, 'AGENTS.md')}\n${textOf(projectDir, 'CLAUDE.md')}`;
  const commands = [...notes.matchAll(IN_BACKTICKS)].map(([, command = '']) => command);
  const scripts = scriptNames(projectDir).map((name) => `npm run ${name}`);
  return [...commands, ...scripts].some(
    (command) => command.length <= LONGEST_COMMAND && checksIn(command).length > 0,
  );
}
