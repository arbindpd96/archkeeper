import * as z from 'zod/mini';
import { kebabId, oneLine, STACKS } from './schema-parts.js';

const RULE_FILE = /^[a-z][a-z0-9-]*\.md$/;
const GLOB_CHARACTERS = /^[\w.*?/{},[\]-]+$/;

// A glob with no letter, such as **/*, matches every file, so its rule would load in almost every session.
const pathGlob = z
  .string()
  .check(
    z.regex(GLOB_CHARACTERS, { error: 'write a glob such as **/*.{ts,tsx}, with no space, quote or !' }),
    z.regex(/[A-Za-z]/, { error: 'name an extension, a file or a folder, such as **/*.py' }),
  );

const rule = z.strictObject({
  file: z
    .string()
    .check(z.regex(RULE_FILE, { error: "name a file in the pack's rules/ folder, such as python.md" })),
  paths: z.array(pathGlob).check(z.minLength(1)),
});

/**
 * The contract of `packs/<group>/<name>/pack.json`: rule texts and the files each is for, and nothing else, so a
 * pack cannot name a hook, a command, a permission or a file outside the kit's rules folder.
 */
export const packSchema = z.strictObject({
  description: oneLine,
  stack: z.array(z.enum(STACKS)).check(z.minLength(1)),
  presets: z.array(kebabId),
  rules: z.array(rule).check(z.minLength(1)),
});
