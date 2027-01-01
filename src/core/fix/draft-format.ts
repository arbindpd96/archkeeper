import * as z from 'zod/mini';
import { WORDS } from '../command-words.js';
import { HASH } from '../hash.js';
import { type Checked, checkSchema } from '../issues.js';
import { parseJson } from '../json.js';
import { escapeUnprintable } from '../text.js';

/** The format of a proposal and of a stored draft, which `fix` reads only in this version (ADR-0019). */
export const DRAFT_VERSION = 1;

/** The most bytes a proposal may have, which its reader enforces before it parses one. */
export const PROPOSAL_BYTES = 1_048_576;

/** The most drafts a proposal may have, and the most that may wait for `fix` in a project. */
export const MAX_DRAFTS = 100;
const FORMAT = 'the draft format';

const draftVersion = z.literal(DRAFT_VERSION, { error: `write ${String(DRAFT_VERSION)}` });
const draftFields = {
  file: z.string(),
  finding: z
    .string()
    .check(
      z.regex(/^MEM-\d{2}$/, { error: `name a finding ${WORDS.check} reports in that file, such as MEM-12` }),
    ),
  old: z.string(),
  new: z.string(),
};
const proposalSchema = z.strictObject({
  draftVersion,
  drafts: z.array(z.strictObject(draftFields)).check(z.minLength(1), z.maxLength(MAX_DRAFTS)),
});
const storedSchema = z.strictObject({
  draftVersion,
  ...draftFields,
  baseHash: z.string().check(z.regex(HASH, { error: 'write a sha256 as 64 lowercase hex digits' })),
});

/** One change an agent drafts: the lines `old` of a file, which become `new`, to answer one finding. */
export type Draft = z.output<typeof proposalSchema>['drafts'][number];

/** A draft as the kit keeps it, with the sha256 of the exact bytes its file had. */
export type StoredDraft = z.output<typeof storedSchema>;

function readStrictly<Schema extends z.ZodMiniType>(schema: Schema, text: string): Checked<z.output<Schema>> {
  const json = parseJson(text);
  if (json.ok) return checkSchema(schema, json.value, FORMAT);
  // The JSON parser may quote a piece of the text in its message.
  return { ok: false, finding: { ...json.finding, problem: escapeUnprintable(json.finding.problem) } };
}

/** The drafts of a proposal's text, or what is wrong with it; no value is given back unescaped. */
export function readProposal(text: string): Checked<readonly Draft[]> {
  const read = readStrictly(proposalSchema, text);
  return read.ok ? { ok: true, data: read.data.drafts } : read;
}

/** The stored draft in a file's text, or what is wrong with it; the text is no more trusted than a proposal. */
export function readStoredDraft(text: string): Checked<StoredDraft> {
  return readStrictly(storedSchema, text);
}
