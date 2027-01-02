/**
 * The ids of modules the kit no longer has, which a project's config may still name.
 * They do nothing, and doctor says so, since an error would stop every command in such a project.
 */
export const RETIRED_MODULES: ReadonlySet<string> = new Set(['agents']);
