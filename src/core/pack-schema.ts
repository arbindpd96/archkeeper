import * as z from 'zod/mini';
import { KEBAB_ID, kebabId, oneLine, STACKS } from './schema-parts.js';

const RULE_FILE = /^[a-z][a-z0-9-]*\.md$/;
const FOLDERS = /^(?:(?:\*\*|[\w.-]+)\/)*$/;
const FILE_NAMES = /^(?:\*\.)?(?:[\w.-]+|[\w.-]*\{[\w.-]+(?:,[\w.-]+)+\})$/;
const PACKAGE_NAME = /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][a-z0-9._-]*$/;

function namesItsFiles(glob: string): boolean {
  const nameStart = glob.lastIndexOf('/') + 1;
  return FOLDERS.test(glob.slice(0, nameStart)) && FILE_NAMES.test(glob.slice(nameStart));
}

// A looser glob, such as **/* or **/*{,.py}, can match every file, so its rule would load in almost every session.
const pathGlob = z.string().check(
  z.refine(namesItsFiles, {
    error: 'end in a file name or an extension, as **/*.{ts,tsx} or **/Makefile do',
  }),
);

// Detection compares names in this form, so a pack that wrote `Django` would never be picked.
const packageName = z
  .string()
  .check(z.regex(PACKAGE_NAME, { error: 'write it in lower case, as react or django' }));

const rule = z.strictObject({
  file: z
    .string()
    .check(z.regex(RULE_FILE, { error: "name a file in the pack's rules/ folder, such as python.md" })),
  paths: z.array(pathGlob).check(z.minLength(1)),
});

/**
 * The contract of `packs/<group>/<name>/pack.json`: rule texts, and the files and projects they are for.
 * It has no field for a hook, a command or a permission, so that a pack can only add rules.
 * With `packages`, a preset gives the pack only to a project that depends on one of them.
 */
export const packSchema = z
  .strictObject({
    description: oneLine,
    stack: z.array(z.enum(STACKS)).check(z.minLength(1)),
    packages: z.optional(z.array(packageName).check(z.minLength(1))),
    presets: z.array(kebabId),
    rules: z.array(rule).check(z.minLength(1)),
  })
  .check(
    z.superRefine(({ stack, packages = [] }, context) => {
      const input = stack.includes('ts') ? undefined : packages.find((name) => !KEBAB_ID.test(name));
      if (input === undefined) return;
      const message = 'write it with single hyphens, as django-ninja';
      context.addIssue({ code: 'custom', input, path: ['packages'], message });
    }),
  );
