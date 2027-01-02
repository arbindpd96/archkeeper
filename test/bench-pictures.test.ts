import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeBin, REPO_ROOT, runScript, tempDir } from './helpers.js';

const NO_ADDRESS = '--host-resolver-rules=MAP * ~NOTFOUND';
// Keeps the page it was given as the picture, so a test can read what Chrome would have drawn.
// Without the switch that lets it find no address, it draws nothing.
const CHROME = `#!/bin/sh
for each in "$@"; do
  case "$each" in
    --screenshot=*) png="\${each#--screenshot=}" ;;
    '${NO_ADDRESS}') offline=yes ;;
  esac
  page="$each"
done
[ "$offline" = yes ] && cp "$page" "$png"
`;
const draw = (folder: string, chrome: string) =>
  runScript('benchmarks/pictures.mjs', {
    args: [folder],
    env: { PATH: `${fakeBin('google-chrome', chrome)}${path.delimiter}${process.env.PATH ?? ''}` },
  });

describe.skipIf(process.platform === 'win32')('the pictures of the chart', () => {
  it('are one for each chart, width and theme, and hold all four outcomes', () => {
    const folder = tempDir();
    expect(draw(folder, CHROME)).toMatchObject({ status: 0, stderr: '' });
    const ends = ['358-dark', '358-light', '560-dark', '560-light'];
    const pictures = readdirSync(folder).filter((name) => name.endsWith('.png'));
    expect(pictures.sort()).toEqual(
      ['better', 'mixed', 'worse'].flatMap((name) => ends.map((end) => `${name}-${end}.png`)),
    );
    const mixed = readFileSync(path.join(folder, 'mixed.svg'), 'utf8');
    for (const outcome of ['Better', 'Worse', 'No result', 'No clear difference']) {
      expect(mixed).toContain(`class="badge">${outcome}</text>`);
    }
    expect(mixed).toContain('MADE-UP DATA');
  });

  it('differ between light and dark in the chart itself', () => {
    const folder = tempDir();
    draw(folder, CHROME);
    const chartIn = (theme: string): string => {
      const page = readFileSync(path.join(folder, `mixed-358-${theme}.png`), 'utf8');
      return Buffer.from(/base64,([^"]+)/.exec(page)?.[1] ?? '', 'base64').toString('utf8');
    };
    expect(chartIn('dark')).toContain('@media all{');
    expect(chartIn('light')).toContain('@media not all{');
  });

  it('leave every other file of the folder unopened', () => {
    const folder = tempDir();
    writeFileSync(path.join(folder, 'another.svg'), '<svg/>');
    expect(draw(folder, CHROME)).toMatchObject({ status: 0, stderr: '' });
    expect(readdirSync(folder).filter((name) => name.startsWith('another'))).toEqual(['another.svg']);
  });

  it('end with an error when Chrome saves nothing', () => {
    const result = draw(tempDir(), '#!/bin/sh\nexit 0\n');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Google Chrome saved no picture of');
  });
});

it('are drawn only when somebody starts the workflow by hand', () => {
  const workflow = readFileSync(path.join(REPO_ROOT, '.github/workflows/demo-gifs.yml'), 'utf8');
  const job = workflow.slice(workflow.indexOf('\n  chart:\n'));
  expect(job).toContain("if: ${{ github.event_name == 'workflow_dispatch' }}");
  expect(workflow).toContain('\npermissions:\n  contents: read\n');
  expect(workflow).not.toContain('secrets.');
});
