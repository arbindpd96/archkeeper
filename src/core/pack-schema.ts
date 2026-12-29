import * as z from 'zod/mini';
import { kebabId, oneLine, STACKS } from './schema-parts.js';

const RULE_FILE = /^[a-z][a-z0-9-]*\.md$/;
const FOLDERS = /^(?:(?:\*\*|[\w.-]+)\/)*$/;
const FILE_NAMES = /^(?:\*\.)?(?:[\w.-]+|[\w.-]*\{[\w.-]+(?:,[\w.-]+)+\})$/;
const PACKAGE_NAME = /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const PYTHON_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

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
 * The contract of `packs/<group>/<name>/pack.json`: rule texts, the files each is for and the projects that get
 * them, and nothing else, so a pack cannot name a hook, a command, a permission or a file outside the kit's rules
 * folder. With `packages`, a preset gives the pack only to a project that depends on one of them.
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
      if (stack.some((name) => name !== 'python')) return;
      const index = packages.findIndex((name) => !PYTHON_NAME.test(name));
      if (index === -1) return;
      const params = { problem: 'is not a Python package name as detection compares it' };
      const message = 'write it with single hyphens, as django-ninja';
      context.addIssue({
        code: 'custom',
        input: packages[index],
        path: ['packages', index],
        message,
        params,
      });
    }),
  );
