import { type Command, parseCommands } from '../shell/commands.js';
import { ShellSyntaxError, wordList } from '../shell/syntax.js';
import { checksVerdict } from './check-rules.js';
import { findPipedToRm, findRule, rmRule } from './delete-rules.js';
import { EXPORTERS, gitEnvironmentRule } from './git-config.js';
import { guardFilesRule } from './guard-file-rules.js';
import { gitRule } from './git-rules.js';
import { interpreterVerdict } from './interpreter-rules.js';
import type { JudgeContext, Rule } from './judge-context.js';
import { PIPED_SCRIPT, pipedScriptVerdict } from './piped-scripts.js';
import {
  chmodRule,
  denyCommandsRule,
  environmentRule,
  ghRule,
  publishRule,
  secretsFileRule,
  sudoRule,
  unknownProgramRule,
} from './program-rules.js';
import { mayReplaceSearch } from './search-pattern.js';
import { serviceRule } from './service-rules.js';
import { strictest, type Verdict } from './verdicts.js';
import { workingFolders } from './working-folders.js';

const MAX_SCRIPT_DEPTH = 3;

const PROGRAM_RULES: ReadonlyMap<string, Rule> = new Map<string, Rule>([
  ['rm', rmRule],
  ['find', findRule],
  ['git', gitRule],
  ['chmod', chmodRule],
  ['gh', ghRule],
  ...wordList('npm pnpm yarn bun').map((program): [string, Rule] => [program, publishRule]),
  ...EXPORTERS.map((program): [string, Rule] => [program, environmentRule]),
]);
const ANY_PROGRAM_RULES: readonly Rule[] = [...new Set(PROGRAM_RULES.values())];
const COMMAND_RULES: readonly Rule[] = [
  serviceRule,
  sudoRule,
  secretsFileRule,
  unknownProgramRule,
  gitEnvironmentRule,
  denyCommandsRule,
  guardFilesRule,
];

// A program named by an expansion could be any program, so every program's rules apply to it.
function rulesFor(command: Command): readonly Rule[] {
  if (command.dynamicProgram) return [...ANY_PROGRAM_RULES, ...COMMAND_RULES];
  const programRule = PROGRAM_RULES.get(command.program);
  return programRule === undefined ? COMMAND_RULES : [programRule, ...COMMAND_RULES];
}

// Text piped into a shell, or its decoded form, may not parse. Then that text alone is unknown, and the verdicts on the
// rest of the command still count.
function judgeScriptAt(depth: number, context: JudgeContext): (script: string) => Verdict | null {
  return (script) => {
    if (depth >= MAX_SCRIPT_DEPTH) return PIPED_SCRIPT;
    try {
      return judgeAt(parseCommands(script), depth + 1, context);
    } catch (error) {
      if (error instanceof ShellSyntaxError) return PIPED_SCRIPT;
      throw error;
    }
  };
}

function judgeAt(commands: readonly Command[], depth: number, context: JudgeContext): Verdict | null {
  const folders = workingFolders(commands, context.paths);
  const verdicts = commands.flatMap((command) => {
    const own = { ...context, paths: folders.at(command) };
    return rulesFor(command).map((rule) => rule(command, own));
  });
  const last = { ...context, paths: folders.last };
  verdicts.push(
    checksVerdict(commands, last),
    interpreterVerdict(commands),
    pipedScriptVerdict(commands, judgeScriptAt(depth, { ...last, searches: false })),
    findPipedToRm(commands, folders.at),
  );
  return strictest(verdicts);
}

/** Judges parsed commands and returns the strictest verdict (deny beats ask), or null when none applies. */
export function judgeCommands(commands: readonly Command[], context: JudgeContext): Verdict | null {
  const searches = context.searches && !mayReplaceSearch(commands);
  return judgeAt(commands, 0, { ...context, searches });
}
