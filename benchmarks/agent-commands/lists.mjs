import { createHash } from 'node:crypto';

/** The SHA-256 of a text or of bytes, in hexadecimal. */
export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

const byText = ([a], [b]) => (a < b ? -1 : Number(a > b));

/** Puts items in the order of the SHA-256 of a text about each, which nobody can choose. */
export function bySha256(items, textOf) {
  return items
    .map((item) => [sha256(textOf(item)), item])
    .sort(byText)
    .map(([, item]) => item);
}

/**
 * The different commands of each project, in the order in which they are drawn.
 * A text that two projects hold counts for the one that comes first by name.
 */
export function poolOf(projects) {
  const known = new Set();
  const inOrder = projects.map((project) => [project.repo, project]).sort(byText);
  return inOrder.map(([repo, { calls }]) => {
    const different = new Map();
    for (const call of calls.filter(({ command }) => !known.has(command))) {
      const times = (different.get(call.command)?.times ?? 0) + 1;
      different.set(call.command, { ...(different.get(call.command) ?? { ...call, repo }), times });
    }
    for (const command of different.keys()) known.add(command);
    return { repo, commands: bySha256([...different.values()], ({ command }) => command) };
  });
}

/** How many each project gives: the same number, and where one has fewer, the others share the rest. */
export function sharesOf(sizes, wanted) {
  const shares = sizes.map(() => 0);
  let left = Math.min(
    wanted,
    sizes.reduce((sum, size) => sum + size, 0),
  );
  while (left > 0) {
    const open = [...sizes.keys()].filter((index) => shares[index] < sizes[index]);
    const share = Math.max(1, Math.floor(left / open.length));
    for (const index of open) {
      const more = Math.min(share, sizes[index] - shares[index], left);
      shares[index] += more;
      left -= more;
    }
  }
  return shares;
}

/** Draws a list of `size` commands from a pool, without the commands whose SHA-256 is in `without`. */
export function drawList(pool, { size, without = new Set() }) {
  const open = pool.map(({ commands }) => commands.filter(({ command }) => !without.has(sha256(command))));
  const shares = sharesOf(
    open.map(({ length }) => length),
    size,
  );
  return open.flatMap((commands, index) => commands.slice(0, shares[index]));
}

/** A list as the text whose SHA-256 is published. */
export function listText(list) {
  return JSON.stringify(list, null, 1);
}

/** All commands of a pool as the text whose SHA-256 is published. */
export function poolText(pool) {
  return JSON.stringify(pool.flatMap(({ commands }) => commands));
}
