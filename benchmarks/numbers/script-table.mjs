import { spawn } from 'node:child_process';
import path from 'node:path';

const SCRIPTS = path.resolve(import.meta.dirname, '..', '..', 'scripts');

const cellsOf = (line) =>
  line
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());

/** Reads the first Markdown table in a script's output as one object per row, keyed by column title. */
export function tableRows(output) {
  const lines = output.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith('|'));
  if (start === -1) throw new Error('the output holds no table');
  const length = lines.slice(start).findIndex((line) => !line.startsWith('|'));
  const [titles, , ...rows] = lines
    .slice(start, length === -1 ? undefined : start + length)
    .map((line) => cellsOf(line));
  return rows.map((cells) => Object.fromEntries(titles.map((title, index) => [title, cells[index]])));
}

/** Runs Node.js with these arguments and resolves to its exit code and what it printed. */
function runNode(args, { cwd, env = {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const printed = { stdout: '', stderr: '' };
    for (const stream of ['stdout', 'stderr']) {
      child[stream].setEncoding('utf8').on('data', (text) => {
        printed[stream] += text;
      });
    }
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, ...printed }));
  });
}

/**
 * Runs one of the repository's measuring scripts and returns the rows of its table. One that printed its table and
 * then failed, as over a limit, still gives its numbers: they are true, and `warn` gets its message.
 */
export async function scriptTable(script, { args = [], warn, ...options }) {
  const { status, stdout, stderr } = await runNode([path.join(SCRIPTS, script), ...args], options);
  if (status !== 0) {
    if (!/^\|/m.test(stdout)) throw new Error(`scripts/${script} failed: ${stderr.trim()}`);
    warn(`scripts/${script}: ${stderr.trim()}`);
  }
  return tableRows(stdout);
}

/** The cell of the row whose column `title` holds `name`; throws when the script no longer prints it. */
export function cellOf(rows, [title, name], column) {
  const cell = rows.find((row) => row[title] === name)?.[column];
  if (cell === undefined || cell === '') {
    throw new Error(`no "${column}" for ${title} "${name}" in the table`);
  }
  return cell;
}
