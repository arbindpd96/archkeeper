/** A function of one text that works each answer out once and keeps it. */
export function memo<T>(make: (key: string) => T): (key: string) => T {
  const known = new Map<string, { readonly value: T }>();
  return (key) => {
    const made = known.get(key) ?? { value: make(key) };
    known.set(key, made);
    return made.value;
  };
}

/** A value made when it is first asked for, and kept. */
export function once<T>(make: () => T): () => T {
  const made = memo(make);
  return () => made('');
}
