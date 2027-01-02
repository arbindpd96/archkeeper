import { describe, expect, it } from 'vitest';
import { bashDecision } from './hook-helpers.js';

interface Tool {
  readonly asks: readonly string[];
  readonly passes: readonly string[];
}

const TOOLS: Readonly<Record<string, Tool>> = {
  'cmd and PowerShell': {
    asks: [
      String.raw`cmd /c "rmdir /s /q D:\shop\old"`,
      String.raw`cmd /d /s /c "rmdir /s /q \"D:\shop\node_modules\""`,
      'cmd.exe //c "rd //s //q build"',
      String.raw`cmd /c "del /s /q C:\data"`,
      `powershell -Command "Get-ChildItem -Recurse -Filter '*.tmp' | Remove-Item -Force"`,
      'powershell.exe -NoProfile -Command "rm -r -fo C:/data"',
      'pwsh -c "Remove-Item -Recurse -Force build"',
    ],
    passes: [
      'cmd /c "npm run build"',
      'cmd /d /s /c "npm run build"',
      'cmd /c "dir /s"',
      'cmd /c "del out.txt"',
      'powershell -Command "Get-ChildItem -Recurse"',
      'powershell -Command "Remove-Item out.txt"',
      'pwsh -File build.ps1 -Release',
    ],
  },
};

const PLACES: Readonly<Record<string, (line: string) => string>> = {
  plain: (line) => line,
  'behind a chain': (line) => `npm ci && ${line}`,
  'behind npx': (line) => `npx ${line}`,
  'behind npx and cross-env': (line) => `npx cross-env A=1 ${line}`,
};

// Every line here is judged as text; none is run.
describe.each(Object.entries(TOOLS))('guard-bash on %s', (_tool, { asks, passes }) => {
  describe.each(Object.entries(PLACES))('%s', (_place, at) => {
    it.each(asks)('asks: %s', (line) => {
      expect(bashDecision(at(line))).toBe('ask');
    });

    it.each(passes)('passes: %s', (line) => {
      expect(bashDecision(at(line))).toBe('allow');
    });
  });
});
