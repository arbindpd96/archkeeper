/** Reads the first Markdown table in a script's output as one object per row, keyed by column title. */
export declare function tableRows(output: string): Record<string, string | undefined>[];

/** Renders the README's Lightness table and its note from what `npm run context` and `npm run package` print. */
export declare function lightnessTable(contextOutput: string, packageOutput: string): string;
