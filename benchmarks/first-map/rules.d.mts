/** One of the 60 drawn folders, and what its README says it is for: `null` where no README says it. */
export interface DrawnFolder {
  readonly project: string;
  readonly folder: string;
  readonly manifest: boolean;
  readonly readme: string | null;
  readonly in?: readonly ('own' | 'root')[];
  readonly judged?: { readonly purpose: string; readonly right: boolean };
}

/** The folders of one and two levels that hold a tracked file. */
export function foldersOf(tracked: readonly string[]): string[];

/** The rows that hold at least half of a commit's files and at most a tenth of the project. */
export function rowsThatHold(
  rows: readonly string[],
  files: readonly string[],
  tracked: readonly string[],
): string[];

/** The folders a written map names, each with its purpose. */
export function rowsOfMap(layout: readonly string[]): { folder: string; purpose: string }[];

/** One letter for each commit: `H`, `o` or `-`. */
export function marksOf(
  commits: readonly { readonly files: readonly string[] }[],
  rows: readonly string[],
  tracked: readonly string[],
): string;

/** The sums over the marks of all projects. */
export function placesOf(
  marks: readonly string[],
): Readonly<
  Record<
    'projects' | 'newest' | 'newestPossible' | 'commits' | 'hits' | 'hitsPossible' | 'threeOfFive',
    number
  >
>;

/** What the map's purpose for a folder is, beside the folder's README. */
export function verdictOn(
  folder: Pick<DrawnFolder, 'readme' | 'judged'>,
  purpose: string | undefined,
): 'right' | 'wrong' | 'missing' | 'rightly empty' | 'not checkable' | 'not shown' | 'not judged yet';
