// A label opens its line, after at most 20 characters of Markdown such as `- **`, and ends at a mark or the line's end,
// so "What I ran into" is no label. Every repeat is bounded, so a long line costs no backtracking.
const LABEL =
  /^[^\p{L}\r\n]{0,20}(?:what changed|what i ran|check it yourself)[ \t*_`]{0,9}(?:[:：|(–—-]|$)/imu;

/**
 * Whether a message carries at least one of the proof report's three labels at the start of a line, in any case and
 * Markdown. It says nothing about whether the report is complete or true.
 */
export function hasProofReport(message: string): boolean {
  return LABEL.test(message);
}
