/**
 * Turns the form a design tool exports a value in into the format's own form. It changes the form only, never the
 * value: `0.5 s` may become `{"value": 0.5, "unit": "s"}`, and nothing is rounded or guessed (ADR-0022).
 */
export interface ImportRule {
  /** The `$type` it applies to. */
  readonly type: string;
  /** The tool and the form, such as `Figma: a colour as a hex string`. */
  readonly form: string;
  /** The value in the format's form, or undefined for a value in any other form, which is kept as it is. */
  readonly rewrite: (value: unknown) => unknown;
}

/**
 * Every rule `tokens import` has: none yet. One is added only for a form a real export in `test/fixtures/tokens/`
 * holds; test/tokens-rules.test.ts checks each.
 */
export const IMPORT_RULES: readonly ImportRule[] = [];
