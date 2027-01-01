import { UsageError } from '../core/errors.js';

/** What to say of a name that a flag does not take. */
export type FlagWords = (unknown: string) => {
  readonly location?: string;
  readonly problem: string;
  readonly hint: string;
};

/** Reads a flag that takes one of `names`, and refuses any other value. */
export function choiceFlag<Name extends string>(
  flag: string,
  value: string,
  names: readonly Name[],
  words: FlagWords,
): Name {
  const name = names.find((one) => one === value);
  if (name === undefined) throw new UsageError({ file: flag, location: '', ...words(value) });
  return name;
}

/** Reads a flag that takes a list such as `ts,python`, and gives the names in the order of `names`. */
export function listFlag<Name extends string>(
  flag: string,
  value: string,
  names: readonly Name[],
  words: FlagWords,
): Name[] {
  const given = value.split(',').map((name) => choiceFlag(flag, name.trim(), names, words));
  return names.filter((name) => given.includes(name));
}
