/** One row of the README's Lightness table: the size now, and the budget it is held to. */
export interface LightnessRow {
  readonly now: number;
  readonly limit: number;
}

/** Reads the README's Lightness table as a map from label to its `now` and `limit` numbers. */
export declare function lightnessRows(root: string): Map<string, LightnessRow>;

/** Lists the README's Lightness row `label` as a problem when it is over 5% away from the number just measured. */
export declare function staleNumber(root: string, label: string, measured: number): string[];
