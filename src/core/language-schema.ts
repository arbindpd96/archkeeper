import * as z from 'zod/mini';
import { isRefusedProgram } from './refused-programs.js';
import { address, day, type Refusal, refusing } from './schema-parts.js';
import { TOOLS } from './stack-profile.js';

const PROGRAM = /^[A-Za-z][\w+-]*$/;
/** They would run the edited file as a program, whatever options stand before it. */
const INTERPRETERS = new Set('node python python3 py ruby perl php lua tclsh osascript java'.split(' '));
const KNOWN_TOOLS = new Set<string>(TOOLS);

function programRefusal(name: string): Refusal | undefined {
  if (!PROGRAM.test(name)) {
    return {
      problem: 'is not the bare name of a program',
      hint: 'write a name such as gofmt, without a path',
    };
  }
  if (isRefusedProgram(name) || INTERPRETERS.has(name.toLowerCase())) {
    return { problem: 'can run any other program', hint: 'name the formatter itself' };
  }
  return KNOWN_TOOLS.has(name)
    ? { problem: 'is a tool that the kit already runs', hint: 'leave the formatter out' }
    : undefined;
}

/** A list of at least one text, each of which matches `form`; `hint` says how to write one. */
function some(form: RegExp, hint: string): z.ZodMiniArray<z.ZodMiniString> {
  return z.array(z.string().check(z.regex(form, { error: hint }), z.maxLength(60))).check(z.minLength(1));
}

const ROOT_FILE = /^(?!\.+$)[\w.+-]+$/;
const ROOT_FILE_HINT = 'name a file in the root, such as go.mod, without a folder';
// Plain words and never a pattern: a slow one would hold up every session.
const words = some(/^[!-~][ -~]*[!-~]$/, 'write plain words of at least two characters, such as func Test');

const formatter = z.strictObject({
  program: z.string().check(refusing(programRefusal)),
  arguments: z.array(
    z.string().check(z.regex(/^--?[A-Za-z][\w-]*(?:=[\w.,-]+)?$/, { error: 'write one option, such as -w' })),
  ),
  takes: some(/^\.[a-z0-9]+$/, 'write an ending in small letters with its dot, such as .go'),
  needs: z.array(z.string().check(z.regex(ROOT_FILE, { error: ROOT_FILE_HINT }))),
});

/**
 * The contract of `packs/languages/<id>/language.json`: what proves a language, its formatter and how its tests look.
 * It has no field for a pattern, a command line or a path to write.
 */
export const languageSchema = z.strictObject({
  name: z.string().check(z.regex(/^[A-Za-z0-9.+# -]{1,30}$/, { error: 'write a name such as Go or C#' })),
  foundBy: some(ROOT_FILE, ROOT_FILE_HINT),
  formatter: z.optional(formatter),
  /** A file is a test when its name ends or starts so, or when it stands in one of the folders. */
  tests: z.strictObject({
    endWith: z.optional(some(/^[\w.-]{2,}$/, 'write the end of a file name, such as _test.go')),
    startWith: z.optional(some(/^[\w.-]{2,}$/, 'write the start of a file name, such as test_')),
    folders: z.optional(some(/^(?:[\w-]+\/)+$/, 'write a folder with its slash, such as src/test/')),
    /** A line that holds one of these words opens a test. */
    start: words,
    /** A line that holds one of these words skips a test. */
    skip: words,
  }),
  /** The page that says each fact, and the day somebody read them. */
  sources: z.strictObject({ read: day, formatter: z.optional(address), tests: address }),
});
