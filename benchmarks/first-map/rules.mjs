const MOST = 0.1;
const WANTED = 3;

/** The folders of one and two levels that hold a tracked file: all that a row of the first map can name. */
export function foldersOf(tracked) {
  const folders = tracked.flatMap((file) => {
    const parts = file.split('/');
    return [1, 2]
      .filter((depth) => parts.length > depth)
      .map((depth) => `${parts.slice(0, depth).join('/')}/`);
  });
  return [...new Set(folders)];
}

/** The rows that hold at least half of a commit's files and at most a tenth of the project. */
export function rowsThatHold(rows, files, tracked) {
  const inside = (row, all) => all.filter((file) => file.startsWith(row)).length;
  return rows.filter(
    (row) => inside(row, files) * 2 >= files.length && inside(row, tracked) <= tracked.length * MOST,
  );
}

/** The folders a written map names, each with its purpose, which is empty where the map says nothing. */
export function rowsOfMap(layout) {
  return layout.flatMap((line) => {
    const cells = /^\| `([^`]+\/)`\s*\|(.*)\|\s*$/.exec(line);
    return cells === null ? [] : [{ folder: cells[1], purpose: cells[2].trim().replace(/^`(.*)`$/, '$1') }];
  });
}

/**
 * One letter for each commit, the newest first. `H` means that a row holds the work, and `o` that another folder would.
 * `-` means that no folder of one or two levels can.
 */
export function marksOf(commits, rows, tracked) {
  const every = foldersOf(tracked);
  const holds = (folders, files) => rowsThatHold(folders, files, tracked).length > 0;
  return commits.map(({ files }) => (holds(rows, files) ? 'H' : holds(every, files) ? 'o' : '-')).join('');
}

/** The sums over the marks of all projects. */
export function placesOf(marks) {
  const hits = (one) => one.split('H').length - 1;
  const sum = (count) => marks.reduce((total, one) => total + count(one), 0);
  return {
    projects: marks.length,
    newest: sum((one) => Number(one.startsWith('H'))),
    newestPossible: sum((one) => Number(/^[Ho]/.test(one))),
    commits: sum((one) => one.length),
    hits: sum(hits),
    hitsPossible: sum((one) => one.replaceAll('-', '').length),
    threeOfFive: sum((one) => Number(hits(one) >= WANTED)),
  };
}

/** What the map's purpose for a folder is, beside the folder's README. `purpose` is undefined without a row. */
export function verdictOn({ readme, judged }, purpose) {
  if (purpose === undefined) return 'not shown';
  if (readme === null) return purpose === '' ? 'rightly empty' : 'not checkable';
  if (purpose === '') return 'missing';
  // A person compared the two sentences. A new one has to be compared again.
  if (judged?.purpose !== purpose) return 'not judged yet';
  return judged.right ? 'right' : 'wrong';
}
