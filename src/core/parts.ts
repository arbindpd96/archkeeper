import type { Catalog, KitModule } from './loader.js';

/** The parts a person can turn on or off: all but a module that no size has and that comes only with others. */
export function partsOf(catalog: Catalog): KitModule[] {
  const all = [...catalog.modules.values()];
  const needed = new Set(all.flatMap(({ manifest }) => manifest.requires));
  return all.filter(({ manifest: { id, presets } }) => presets.length > 0 || !needed.has(id));
}

/** The ids of {@link partsOf}. */
export function partIds(catalog: Catalog): string[] {
  return partsOf(catalog).map(({ manifest }) => manifest.id);
}

/** Whether the kit has the module, but only as a helper that comes with parts. */
export function isHelper(id: string, catalog: Catalog): boolean {
  return catalog.modules.has(id) && !partIds(catalog).includes(id);
}

/** These modules as a person reads them, without the helpers. */
export function withoutHelpers(ids: readonly string[], catalog: Catalog): string[] {
  return ids.filter((id) => !isHelper(id, catalog));
}

/** What to tell somebody who names a helper as if it were a part. */
export function helperWords(
  id: string,
  catalog: Catalog,
): { readonly problem: string; readonly hint: string } {
  const parts = partsOf(catalog).filter(({ manifest }) => manifest.requires.includes(id));
  return {
    problem: `${id} is no part of its own`,
    hint: `it comes and goes with these parts: ${parts.map(({ manifest }) => manifest.id).join(', ')}`,
  };
}
