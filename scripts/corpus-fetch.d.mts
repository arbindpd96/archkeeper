/** Where a fetch writes, the home folder git gets, and the limits it keeps to. */
export interface FetchSetup {
  readonly project: string;
  readonly home: string;
  readonly limits: {
    readonly fetchMb: number;
    readonly fetchSeconds: number;
    readonly files: number;
    readonly checkoutMb: number;
  };
}

/** Writes the pinned commit of a repository into the new folder `project`, or returns why it could not. */
export declare function fetchRepository(
  repository: { readonly address: string; readonly commit: string },
  setup: FetchSetup,
): Promise<string | undefined>;
