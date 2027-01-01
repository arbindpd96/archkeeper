// A label opens its line, after a little Markdown such as `- **`. It ends at a mark or the line's end, so "What I ran
// into" is no label. Every repeat is bounded, so a long line costs no backtracking.
const LABEL =
  /^[^\p{L}\r\n]{0,20}(?:what changed|what i ran|check it yourself)[ \t*_`]{0,9}(?:[:：|(–—-]|$)/imu;

/**
 * Whether a line of the message starts with one of the proof report's three labels.
 * It says nothing about whether the report is complete or true.
 */
export function hasProofReport(message: string): boolean {
  return LABEL.test(message);
}
