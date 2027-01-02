import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// CI runs this with each Node.js version in turn, 18 among them, so it uses nothing newer and imports no other script.
const [version = '', expected = ''] = process.argv.slice(2);

/** Says what is wrong with how the built bin answered this Node.js, or returns undefined. */
function problemWith({ status, printed }) {
  const running = process.versions.node;
  if (running !== version && !running.startsWith(`${version}.`)) return `this is Node.js ${running}`;
  if (expected === 'reject') {
    return status === 1 && printed.includes('needs Node.js') ? undefined : 'the bin did not reject it';
  }
  if (expected !== 'run') return 'say whether the bin must "reject" this version or "run"';
  const own = JSON.parse(readFileSync('package.json', 'utf8')).version;
  return status === 0 && printed === own ? undefined : `the bin did not print ${own}`;
}

const ran = spawnSync(process.execPath, ['dist/cli.mjs', '--version'], { encoding: 'utf8' });
const answer = { status: ran.status, printed: `${ran.stdout}${ran.stderr}`.trim() };
process.stdout.write(`Node.js ${process.versions.node}, exit ${String(answer.status)}: ${answer.printed}\n`);
const problem = problemWith(answer);
if (problem !== undefined) {
  process.stdout.write(
    `::error title=Node.js gate::Node.js ${version}, expected to ${expected}: ${problem}.\n`,
  );
  process.exitCode = 1;
}
