/** The seconds each test file took, from what vitest printed: the average where several logs hold a file. */
export declare function timesIn(logs: readonly string[]): {
  readonly rest: number;
  readonly files: Readonly<Record<string, number>>;
};
