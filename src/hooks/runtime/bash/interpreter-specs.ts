import { isShell, SHELL_VALUE_OPTIONS, wordList } from '../shell/syntax.js';

/**
 * How an interpreter reads its arguments.
 * A string field lists option letters, and a `long` field whole words. An option's value is attached or the next word.
 */
export interface InterpreterSpec {
  /** Picks the allowlist for inline code, in inline-code.ts. */
  readonly language: string;
  /** Options whose value is inline code. */
  readonly code?: string;
  /** Options whose value is a module to run. */
  readonly module?: string;
  /** Options whose value is the script file. */
  readonly script?: string;
  /** Options whose value is none of these. */
  readonly value?: string;
  /** As `code`. */
  readonly longCode?: readonly string[];
  /** As `script`. */
  readonly longScript?: readonly string[];
  /** As `value`. */
  readonly longValue?: readonly string[];
  /** Options that read the program from stdin, such as `bash -s`. */
  readonly stdin?: string;
  /** As `stdin`. */
  readonly longStdin?: readonly string[];
  /** The option that makes the first operand the code, as in `sh -c`. */
  readonly codeOperand?: string;
  /** Options that take only attached digits, such as `perl -0777`. */
  readonly digits?: string;
  /** Options that take the rest of their word. */
  readonly attached?: string;
  /** Whether options never cluster letters, as for node. */
  readonly wholeWords?: boolean;
  /** Whether `+o` options exist, as for shells. */
  readonly plusOptions?: boolean;
  /** Whether `-c` and `-m` end the options, as for python. */
  readonly stops?: boolean;
  /** Whether the script is stdin after `--`, as for php. */
  readonly dashesEnd?: boolean;
  /** Whether the first operand is program text, as for awk. */
  readonly programOperand?: boolean;
  /** Whether every argument is code, as for eval. */
  readonly allCode?: boolean;
  /** Whether it reads nothing when it has no operand, as for source. */
  readonly noStdin?: boolean;
}

// Every interpreter the guard reads, by a test of the program name.
const INTERPRETERS: readonly (readonly [Pick<RegExp, 'test'>, InterpreterSpec])[] = [
  [
    { test: isShell },
    {
      language: 'shell',
      codeOperand: 'c',
      value: 'oO',
      // Only its long names count here: the letters are in `value`.
      longValue: SHELL_VALUE_OPTIONS,
      stdin: 's',
      plusOptions: true,
    },
  ],
  [/^python[\d.]*$/, { language: 'python', code: 'c', module: 'm', value: 'WX', stdin: 'i', stops: true }],
  [
    /^(?:node|nodejs)$/,
    {
      language: 'node',
      wholeWords: true,
      longCode: wordList('-e -p -pe --eval --print'),
      longStdin: ['-i', '--interactive'],
      longValue: wordList('-r --require --import --loader --experimental-loader -C --conditions'),
    },
  ],
  [/^perl[\d.]*$/, { language: 'perl', code: 'eE', value: 'I', digits: '0l', attached: 'ixdDCFMmV' }],
  [/^ruby[\d.]*$/, { language: 'ruby', code: 'e', value: 'rICE', digits: '0', attached: 'xFiKTW' }],
  [/^php[\d.]*$/, { language: 'php', code: 'rBRE', script: 'fF', value: 'cdz', stdin: 'a', dashesEnd: true }],
  [/^osascript$/, { language: 'applescript', code: 'e', value: 'ls', stdin: 'i' }],
  [/^(?:tclsh|wish)[\d.]*$/, { language: 'tcl', wholeWords: true, longValue: ['-encoding'] }],
  [
    /^[gmn]?awk$/,
    {
      language: 'awk',
      code: 'e',
      script: 'fEi',
      value: 'vFl',
      programOperand: true,
      longCode: ['--source'],
      longScript: wordList('--file --exec --include'),
      longValue: wordList('--assign --field-separator --load'),
    },
  ],
  [/^eval$/, { language: 'shell', allCode: true }],
  [/^(?:source|\.)$/, { language: 'shell', wholeWords: true, noStdin: true }],
];

/** How the interpreter of this name reads its arguments, or undefined for any other program. */
export function interpreterSpec(program: string): InterpreterSpec | undefined {
  return INTERPRETERS.find(([names]) => names.test(program))?.[1];
}
