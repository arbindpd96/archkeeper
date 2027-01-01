/** One answer a select prompt offers. */
export interface Choice<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly hint?: string;
  /** What the answer is about, shown below it only while the cursor is on it, so that a long list stays short. */
  readonly about?: string;
}

/** The questions a command may ask; each resolves to undefined when the user cancels, as with Ctrl+C. */
export interface Prompter {
  readonly select: <Value extends string>(
    message: string,
    choices: readonly Choice<Value>[],
    initial: Value,
  ) => Promise<Value | undefined>;
  readonly confirm: (message: string, initial: boolean) => Promise<boolean | undefined>;
  /** One line of free text, as typed; an empty answer is an empty string. */
  readonly text: (message: string) => Promise<string | undefined>;
}
