// ADR-0015's allowlist of generated skill frontmatter.
const SKILL_KEYS = new Set([
  'name',
  'description',
  'argument-hint',
  'disable-model-invocation',
  'user-invocable',
  'allowed-tools',
  'arguments',
  'paths',
]);
// A hint is text the user sees while typing the command, so it names one argument, as `<topic>` does, and no more.
const ARGUMENT_HINT = /^<[a-z-]{1,24}>$/;
const READ_ONLY_TOOLS = new Set(['Read', 'Grep', 'Glob']);
const RUNNERS = new Set(
  'bash sh zsh fish dash pwsh powershell cmd env xargs sudo doas node python python3 deno bun ruby perl php npx uvx pipx'.split(
    ' ',
  ),
);
const RUNNER_PAIRS = ['npm exec', 'npm run', 'pnpm dlx', 'pnpm exec', 'yarn dlx', 'bunx'];
const RISKY_FLAGS =
  /(?:^|\s)(?:--output|-O|--open-files-in-pager|--ext-diff|--textconv|--exec|--upload-pack|--pre)\b/;
// Claude Code runs !`command` and a fence opened with ```! when it loads a skill. The docs give only that one fence;
// any other whose first character is ! is refused as well, since no skill of the kit needs one.
const LOAD_TIME_COMMAND = /!`[^`]*`|(?:```|~~~)[^\S\r\n]*!/;

/** A simple frontmatter reader: `key: value` lines, and `- item` lines as a list under the key before them. */
export function frontmatterOf(text: string): Map<string, string | string[]> | undefined {
  const block = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1];
  if (block === undefined) return undefined;
  const fields = new Map<string, string | string[]>();
  let last = '';
  for (const line of block.split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line)?.[1];
    if (item === undefined) {
      const colon = line.indexOf(':');
      last = line.slice(0, colon).trim();
      fields.set(last, line.slice(colon + 1).trim());
      continue;
    }
    const before = fields.get(last);
    fields.set(last, [...(Array.isArray(before) ? before : []), item]);
  }
  return fields;
}

function toolProblems(tool: string): string[] {
  if (READ_ONLY_TOOLS.has(tool)) return [];
  const command = /^Bash\((.+)\)$/.exec(tool)?.[1];
  if (command === undefined) return [`allowed-tools lists ${tool}`];
  const first = command.split(/\s+/)[0] ?? '';
  if (command.includes('*') || command.includes(':')) return [`allowed-tools has a wildcard in ${tool}`];
  if (RUNNERS.has(first) || RUNNER_PAIRS.some((pair) => command.startsWith(pair))) {
    return [`allowed-tools lets ${first} run anything`];
  }
  return RISKY_FLAGS.test(command) ? [`allowed-tools has a flag that writes or runs: ${tool}`] : [];
}

/** Breaks of ADR-0015's skill frontmatter allowlist, its allowed-tools rules and the no-load-time-command rule. */
export function skillProblems(text: string): string[] {
  const fields = frontmatterOf(text);
  if (fields === undefined) return ['the skill has no frontmatter'];
  const problems = [...fields.keys()].filter((key) => !SKILL_KEYS.has(key)).map((key) => `skill key ${key}`);
  const hint = fields.get('argument-hint');
  if (hint !== undefined && (Array.isArray(hint) || !ARGUMENT_HINT.test(hint))) {
    problems.push(`skill argument-hint is ${JSON.stringify(hint)}`);
  }
  const tools = fields.get('allowed-tools') ?? [];
  const list = Array.isArray(tools) ? tools : tools.split(/,\s*|\s+(?=[A-Z])/).filter(Boolean);
  problems.push(...list.flatMap(toolProblems));
  if (LOAD_TIME_COMMAND.test(text)) problems.push('the skill runs a command at load time');
  return problems;
}
