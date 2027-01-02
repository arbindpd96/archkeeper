import { describe, expect, it } from 'vitest';
import { bashDecision } from './hook-helpers.js';

interface Tool {
  readonly asks: readonly string[];
  readonly passes: readonly string[];
}

const TOOLS: Readonly<Record<string, Tool>> = {
  'a whole WSL distribution': {
    asks: ['wsl --unregister Ubuntu-24.04', 'wsl.exe --unregister Debian'],
    passes: [
      'wsl --list',
      'wsl --unregister --help',
      'wsl --terminate Ubuntu-24.04',
      'wsl --export Ubuntu-24.04 backup.tar',
      'wsl grep -r -- --unregister docs',
    ],
  },
  podman: {
    asks: [
      'podman volume prune -f',
      'podman system prune -af --volumes',
      'podman volume rm pgdata',
      'podman compose down -v',
      'podman-compose down --volumes',
    ],
    passes: [
      'podman ps -a',
      'podman compose down',
      'podman volume ls',
      'podman run --rm -v data:/data alpine',
    ],
  },
  'database tools': {
    asks: [
      'drizzle-kit push --force',
      'drizzle-kit push --config=prod.ts --force',
      'sequelize db:drop',
      'sequelize-cli db:drop:all --env production',
      'typeorm schema:drop -d src/data-source.ts',
      'typeorm-ts-node-commonjs schema:drop -d src/data-source.ts',
      'mix ecto.drop',
      'mix ecto.reset --quiet',
      'mix do ecto.drop, ecto.create',
      'flyway clean',
      'flyway -url=jdbc:postgresql://db/shop clean',
    ],
    passes: [
      'drizzle-kit push',
      'drizzle-kit generate',
      'drizzle-kit migrate',
      'sequelize db:migrate',
      'sequelize-cli db:create',
      'typeorm migration:run -d src/data-source.ts',
      'typeorm schema:log',
      'mix ecto.migrate',
      'mix test',
      'mix help ecto.reset',
      'flyway migrate',
      'flyway info',
    ],
  },
  'git history': {
    asks: [
      'git filter-repo --strip-blobs-bigger-than 500K --force',
      'git filter-repo --path src',
      'git -C ../shop filter-repo --invert-paths --path big.bin',
      "git filter-branch --tree-filter 'true' HEAD",
      'git filter-branch -f --all',
      'git --no-pager filter-branch --all',
      'git --git-dir=../shop/.git filter-branch --all',
      'git --git-dir ../shop/.git --work-tree ../shop filter-repo --path src',
      'git -c user.name=x -C ../shop -p filter-branch --all',
    ],
    passes: [
      'git filter-repo --analyze',
      'git filter-repo --path src --dry-run',
      'git filter-repo --help',
      'git log --grep filter-branch',
      'git --no-pager log filter-branch',
      'git -C ../shop --no-pager filter-repo --analyze',
      'git log --oneline',
    ],
  },
  'cmd and PowerShell': {
    asks: [
      String.raw`cmd /c "rmdir /s /q D:\shop\old"`,
      String.raw`cmd /d /s /c "rmdir /s /q \"D:\shop\node_modules\""`,
      'cmd.exe //c "rd //s //q build"',
      String.raw`cmd /c "del /s /q C:\data"`,
      `powershell -Command "Get-ChildItem -Recurse -Filter '*.tmp' | Remove-Item -Force"`,
      'powershell.exe -NoProfile -Command "rm -r -fo C:/data"',
      'pwsh -c "Remove-Item -Recurse -Force build"',
      'pwsh -c "Get-ChildItem build -Recurse | Remove-Item"',
      'pwsh -c "rm --recursive build"',
      'pwsh -c "(rm build -r)"',
      'cmd /c "rd /s/q build"',
    ],
    passes: [
      'cmd /c "npm run build"',
      'cmd /d /s /c "npm run build"',
      'cmd /c "dir /s"',
      'cmd /c "del out.txt"',
      'powershell -Command "Get-ChildItem -Recurse"',
      'powershell -Command "Remove-Item out.txt"',
      'pwsh -File build.ps1 -Release',
      'pwsh -c "docker run --rm alpine true"',
      'powershell -Command "npm rm left-pad --save"',
      'cmd /d /s /c "npm run del-cache"',
      'pwsh -c "Get-ChildItem -Recurse -Filter rm.txt"',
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

it('guard-bash lets a commit message name such a command', () => {
  const commit = 'git commit -m "explain git filter-repo and filter-branch"';
  expect([commit, `git add . && ${commit}`].map((line) => bashDecision(line))).toEqual(['allow', 'allow']);
});
