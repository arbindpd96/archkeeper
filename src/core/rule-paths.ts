const PATHS_KEY = /^(?:paths|"paths"|'paths')[ \t]*:/m;
const NEXT_KEY = /\n(?=[^\s#-])/;
const COMMENT = /(?:^|\s)#.*$/gm;
const NOTHING = /^(?:\[\s*\]|""|''|~|null)?$/;
const ANCHOR = /(?:^|[\s[,{])&\S/;
const STARTS_WITH_TEXT = /^[^\n:]+:[ \t]*[^\s*[#]/;
const BRACKETS = /^[^\s:]+[ \t]*:\s*\[/;
const QUOTED_OR_COMMENT = /"[^"\n]*"|'[^'\n]*'|(?<!\S)#.*/g;
const ALIAS_IN_BRACKETS = /\*(?<=[[,]\s*\*)/;
// No two runs of spaces may meet here, or a long one takes the square of its length.
const ALIAS_IN_LINE = /^(?:[^\s:#][^\s:]*[ \t]*:[ \t]*|[ \t]*-[ \t]*)\*/m;
const TAB_INDENT = /^ *\t[ \t]*[^\s#]/m;

/** The `paths:` key of a YAML frontmatter with its value. */
export interface PathsValue {
  /** Where the key starts. */
  readonly index: number;
  /** Where the value starts, just after the colon. */
  readonly from: number;
  /** All that stands before the next key. */
  readonly value: string;
}

/** What makes a rule's frontmatter invalid YAML, and where. */
export interface YamlFault {
  readonly index: number;
  readonly kind: 'alias' | 'tab';
  /** Whether it is in the value of `paths:`, not of another key. */
  readonly inPaths: boolean;
}

/** Finds the `paths:` key at the top level of a YAML frontmatter, in quotes or not. */
export function pathsIn(yaml: string): PathsValue | undefined {
  const key = PATHS_KEY.exec(yaml);
  if (key === null) return undefined;
  const from = key.index + key[0].length;
  return { index: key.index, from, value: yaml.slice(from).split(NEXT_KEY, 1)[0] ?? '' };
}

function aliasIn(entry: string): number {
  if (STARTS_WITH_TEXT.test(entry)) return -1;
  if (!BRACKETS.test(entry)) return entry.search(ALIAS_IN_LINE);
  return entry.replace(QUOTED_OR_COMMENT, (text) => '_'.repeat(text.length)).search(ALIAS_IN_BRACKETS);
}

// YAML reads an unquoted glob that starts with `*` as an alias, which is invalid without its `&` anchor.
function bareAlias(yaml: string): number | undefined {
  if (ANCHOR.test(yaml)) return undefined;
  let start = 0;
  for (const entry of yaml.split(NEXT_KEY)) {
    const at = aliasIn(entry);
    if (at !== -1) return start + at;
    start += entry.length + 1;
  }
  return undefined;
}

/** Finds the YAML fault that makes Claude Code ignore `paths:`, or undefined when none is found. */
export function yamlFault(yaml: string): YamlFault | undefined {
  const paths = pathsIn(yaml);
  if (paths === undefined) return undefined;
  const { index, from, value } = paths;
  const alias = bareAlias(yaml);
  if (alias !== undefined) {
    return { index: alias, kind: 'alias', inPaths: alias >= index && alias < from + value.length };
  }
  const tab = value.search(TAB_INDENT);
  return tab <= 0 ? undefined : { index: from + tab, kind: 'tab', inPaths: true };
}

/** Whether a rule's frontmatter limits it to some files, so that it does not load in every session. */
export function isScoped(yaml: string): boolean {
  const paths = pathsIn(yaml);
  if (paths === undefined || NOTHING.test(paths.value.replace(COMMENT, '').trim())) return false;
  return yamlFault(yaml) === undefined;
}
