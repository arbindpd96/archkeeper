/** What inline code may do: built by an expansion, an allowlisted idiom, able to run its input, or anything else. */
export type CodeKind = 'unknown' | 'safe' | 'runs' | 'opaque';

// Inline code that names one of these can run what it reads, as in `exec(input())` or `require('/dev/stdin')`.
const RUNS_INPUT =
  /\b(?:(?:exec|popen|spawn)\w*|(?:(?:instance|class|module)_)?eval|system|child_process|Function|compile|__import__|subprocess|runpy)\b|\/(?:dev|proc)\/|php:\/\//;

const KEY = String.raw`(?:'[\w.-]*'|"[\w.-]*"|\d+)`;
const NAME = String.raw`[A-Za-z_]\w*`;
const LOAD = String.raw`json\.load\(sys\.stdin\)`;
const PY_VALUE = String.raw`(?:${LOAD}|${NAME})(?:\[${KEY}\]|\.get\(${KEY}\))*`;
const PY_STATEMENT = [
  String.raw`import\s+(?:json|sys)(?:\s*,\s*(?:json|sys))*`,
  String.raw`${NAME}\s*=\s*${LOAD}`,
  String.raw`print\(\s*${PY_VALUE}\s*\)`,
  String.raw`print\(\s*json\.dumps\(\s*${PY_VALUE}\s*(?:,\s*indent\s*=\s*\d+)?\s*\)\s*\)`,
].join('|');

const FS = String.raw`require\(\s*(?:'(?:node:)?fs'|"(?:node:)?fs")\s*\)`;
const STDIN_ARG = String.raw`(?:0|'/dev/stdin'|"/dev/stdin")(?:\s*,\s*(?:'utf-?8'|"utf-?8"))?`;
const NODE_READ = String.raw`JSON\.parse\(\s*${FS}\.readFileSync\(\s*${STDIN_ARG}\s*\)\s*\)(?:\.\w+|\[${KEY}\])*`;

// Regex bodies without `$`, `@`, braces, backslashes or backticks cannot interpolate or embed code.
const PERL_REGEX = String.raw`[^/$@{}\\\`]*`;
const RUBY_REGEX = String.raw`[^/$@{}#\\\`]*`;

// Separators never let two whitespace runs compete for the same characters, which keeps matching linear.
const whole = (pattern: string): RegExp => new RegExp(String.raw`^\s*(?:${pattern})\s*(?:;\s*)?$`);

// A short allowlist of idioms that read piped data and only print it.
const SAFE_CODE: ReadonlyMap<string, RegExp> = new Map([
  ['python', whole(String.raw`(?:${PY_STATEMENT})(?:[ \t]*[;\n]\s*(?:${PY_STATEMENT}))*`)],
  ['node', whole(String.raw`${NODE_READ}|console\.log\(\s*${NODE_READ}\s*\)`)],
  [
    'perl',
    whole(
      String.raw`s/${PERL_REGEX}/${PERL_REGEX}/[gimsx]*|print(?:\s+(?:if|unless)\s+/${PERL_REGEX}/[imsx]*)?`,
    ),
  ],
  ['ruby', whole(String.raw`(?:puts|print)(?:\s+\$_)?(?:\s+(?:if|unless)\s+/${RUBY_REGEX}/[imx]*)?`)],
]);

const DATA_MODULES = '(?:json|sys|re|collections)';
// Python only computes and prints if it imports only these modules and names nothing that opens, looks up or runs
// something. Only plain ASCII code is read.
const REACHES_OUT = new RegExp(
  String.raw`\bimport\b(?!\s+${DATA_MODULES}(?:\s*,\s*${DATA_MODULES})*\s*(?:[;\n]|$))|\b_|[^\x00-\x7f]|(?<!['"])\b(?:from|open|getattr|globals|locals|vars|builtins|modules|enum|breakpoint\w*|input|codecs|help|type|object|path|(?:f|tb|gi|cr|ag)_\w+)\b`,
);
// Of `sys`, only its streams, arguments, exit and version are known.
const IMPORTS = /\bimport\b[\w\t ,]*/g;
const OTHER_SYS = /\bsys\b(?!\s*\.\s*(?:std(?:in|out|err)|argv|exit|maxsize|version\w*)\b)/;

const onlyPrints = (text: string): boolean =>
  !REACHES_OUT.test(text) && !OTHER_SYS.test(text.replace(IMPORTS, ''));

// awk runs commands only through system(), getline from a command, or print into a pipe.
function awkKind(text: string): CodeKind {
  if (/\bsystem\b/.test(text)) return 'runs';
  return /\bgetline\b|\|/.test(text) ? 'opaque' : 'safe';
}

/** Classifies inline code; shell code is safe here because the guard parses it itself. */
export function classifyCode(language: string, text: string, expands: boolean): CodeKind {
  if (expands) return 'unknown';
  if (language === 'shell') return 'safe';
  if (language === 'awk') return awkKind(text);
  if (SAFE_CODE.get(language)?.test(text) === true) return 'safe';
  if (RUNS_INPUT.test(text)) return 'runs';
  return language === 'python' && onlyPrints(text) ? 'safe' : 'opaque';
}

/** Classifies a module run with `python -m` the same way as inline code; `code` reads statements from stdin. */
export function classifyModule(name: string, expands: boolean): CodeKind {
  if (expands) return 'unknown';
  if (name === 'json.tool') return 'safe';
  return name === 'code' ? 'runs' : 'opaque';
}
