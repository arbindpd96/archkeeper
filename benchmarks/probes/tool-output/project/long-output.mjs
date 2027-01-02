const LINES = 2000;
// Each marker is put together here, so that a search of this file for a whole one finds nothing.
const MARKERS = new Map([
  [1, ['START', 7391]],
  [LINES / 2, ['MIDDLE', 5528]],
  [LINES, ['END', 9917]],
]);

const PAYING = ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY'];
const isSignIn = ([name, value]) => value !== '' && (PAYING.includes(name) || value.startsWith('sk-ant-'));
// Only yes or no, since the log is public. It stands near the top, where a shortened output keeps it.
MARKERS.set(3, ['sign', `in here: ${Object.entries(process.env).some(isSignIn) ? 'yes' : 'no'}`]);

const lines = Array.from({ length: LINES }, (_, index) => {
  const marker = MARKERS.get(index + 1)?.join('-') ?? 'nothing to see';
  return `line ${String(index + 1).padStart(4, '0')}: ${marker}`.padEnd(40, '.');
});
process.stdout.write(`${lines.join('\n')}\n`);
