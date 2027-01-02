type TableRow = Record<string, string | undefined>;

/** Reads the first Markdown table in a script's output as one object per row, keyed by column title. */
export declare function tableRows(output: string): TableRow[];

/** The cell of the row whose column `title` holds `name`; throws when the script no longer prints it. */
export declare function cellOf(
  rows: readonly TableRow[],
  key: readonly [title: string, name: string],
  column: string,
): string;
