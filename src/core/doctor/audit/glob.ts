/** Syntax that glob engines read in different ways, so doctor does not say what such a pattern matches. */
const UNSURE = /[[\]{}()!+@\\]/;

/** Whether {@link matchesGlob} reads a pattern as every glob engine does. */
export function isPlainGlob(pattern: string): boolean {
  return !UNSURE.test(pattern);
}

// Goes back only to the last `*`, so that no pattern takes more than the product of the two lengths.
function nameMatches(pattern: string, name: string): boolean {
  let at = 0;
  let star = -1;
  let from = 0;
  let index = 0;
  while (index < name.length) {
    if (pattern[at] === '*') {
      star = at;
      from = index;
      at += 1;
    } else if (pattern[at] === '?' || (at < pattern.length && pattern[at] === name[index])) {
      at += 1;
      index += 1;
    } else if (star === -1) {
      return false;
    } else {
      at = star + 1;
      from += 1;
      index = from;
    }
  }
  return /^\**$/.test(pattern.slice(at));
}

/**
 * Whether a plain glob matches a whole path: `**` stands for any number of names, `*` and `?` stay within one.
 * With `dot` a wildcard also matches a name that starts with a dot, on which glob engines differ.
 */
export function matchesGlob(pattern: string, path: string, dot: boolean): boolean {
  const names = path.split('/');
  const isOpen = (name: string): boolean => dot || !name.startsWith('.');
  const matchesName = (part: string, name: string): boolean =>
    (isOpen(name) || part.startsWith('.')) && nameMatches(part, name);
  // For each number of names, whether the pattern so far matches exactly that many.
  let reached = [true, ...names.map(() => false)];
  for (const part of pattern.split('/')) {
    const before = reached;
    let open = false;
    reached = before.map((isReached, count) => {
      const last = count === 0 ? undefined : names[count - 1];
      if (part !== '**') return last !== undefined && before[count - 1] === true && matchesName(part, last);
      open = isReached || (open && last !== undefined && isOpen(last));
      return open;
    });
    if (!reached.includes(true)) return false;
  }
  return reached.at(-1) === true;
}
