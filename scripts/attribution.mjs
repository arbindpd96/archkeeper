/** Matches AI co-author trailers and "Generated with Claude Code" lines; shared by commitlint and the authors gate. */
export const AI_ATTRIBUTION =
  /co-authored-by:[^\n]*(?:claude|noreply@anthropic\.com)|generated\s+(?:with|by)\s+\[?claude\s+code/i;
