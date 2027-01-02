import { parseJson } from './json.js';
import { LANGUAGE_FILES } from './language-files.js';
import { type Commands, commandsNamed } from './runner-files.js';
import { type Language, type ProjectView, recordOf } from './stack-profile.js';

/** The names in a project's root, and the text of a file there, empty when it is absent. */
interface RootFiles {
  readonly names: readonly string[];
  readonly has: (...files: readonly string[]) => boolean;
  readonly text: (file: string) => string;
}

/** What a language's own files prove. A linter or formatter needs a file that names it. */
type Reader = (root: RootFiles) => Commands | undefined;

const CLIPPY_TABLE = /^\[(?:workspace\.)?lints\.clippy[.\]]/m;
const GOLANGCI = ['yml', 'yaml', 'toml', 'json'].map((ending) => `.golangci.${ending}`);
const GO_PROGRAM = /^package main\b/m;
const NAMES_RUBOCOP = /^[^#\n]*\brubocop\b/m;
// The name is the project's own text, so only one short plain word goes into a command.
const PLAIN_SOLUTION = /^[a-z\d][\w.-]{0,59}\.slnx?$/i;
// With this runner `dotnet test` takes a solution only after an option.
const NEW_TEST_RUNNER = /"runner"\s*:\s*"Microsoft\.Testing\.Platform"/;
const GRADLE = ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'];
const ZIG_TEST = /\bstep\(\s*"test"/;
const RAKE_TEST =
  /^(?:task[ (]+(?::test\b|["']test["']|test:)|Rake::TestTask\.new(?:\(:test\b|[ \t]*(?:do\b|\{|$)))/m;

const when = (isProved: boolean, commands: Commands): Commands => (isProved ? commands : {});

function rust({ has, text }: RootFiles): Commands | undefined {
  if (!has('Cargo.toml')) return undefined;
  const isLinted = has('clippy.toml', '.clippy.toml') || CLIPPY_TABLE.test(text('Cargo.toml'));
  return {
    build: 'cargo build',
    test: 'cargo test',
    ...when(isLinted, { lint: 'cargo clippy' }),
    ...when(has('rustfmt.toml', '.rustfmt.toml'), { format: 'cargo fmt' }),
  };
}

// A library has nothing to build. A program's main package stands in the root or below cmd.
function go({ names, has, text }: RootFiles): Commands | undefined {
  if (!has(...(LANGUAGE_FILES.go?.foundBy ?? []))) return undefined;
  const isProgram = has('cmd') || names.some((name) => name.endsWith('.go') && GO_PROGRAM.test(text(name)));
  return {
    ...when(isProgram, { build: 'go build ./...' }),
    test: 'go test ./...',
    ...when(has(...GOLANGCI), { lint: 'golangci-lint run' }),
  };
}

const stemOf = (file = ''): string => file.replace(/\.\w+$/, '').toLowerCase();

// Alone, `dotnet build` takes the one solution or project of a folder, or a solution and its project of one name.
// Beside other projects it stops and asks for the file. A build script of the project's own goes before all of them.
function dotnet({ names, has, text }: RootFiles): Commands | undefined {
  const solutions = names.filter((name) => /\.slnx?$/i.test(name));
  const projects = names.filter((name) => /\.\w*proj$/i.test(name));
  if (solutions.length === 0 && !projects.some((name) => /\.[cf]sproj$/i.test(name))) return undefined;
  const [solution = ''] = solutions;
  if (has('build.sh', 'build.cmd') || solutions.length > 1) return {};
  const isClear = solutions.length + projects.length === 1;
  if (isClear || (projects.length === 1 && stemOf(projects[0]) === stemOf(solution))) {
    return { build: 'dotnet build', test: 'dotnet test' };
  }
  const option = NEW_TEST_RUNNER.test(text('global.json')) ? '--solution ' : '';
  return when(PLAIN_SOLUTION.test(solution), {
    build: `dotnet build ${solution}`,
    test: `dotnet test ${option}${solution}`,
  });
}

function java({ has }: RootFiles): Commands | undefined {
  const [isMaven, isGradle] = [has('pom.xml'), has(...GRADLE)];
  const maven = (program: string): Commands => ({ build: `${program} verify`, test: `${program} test` });
  const gradle = (program: string): Commands => ({ build: `${program} build`, test: `${program} test` });
  if (isMaven && has('mvnw')) return maven('./mvnw');
  if (isGradle && has('gradlew')) return gradle('./gradlew');
  if (isMaven) return maven('mvn');
  return isGradle ? gradle('gradle') : undefined;
}

function zig({ has, text }: RootFiles): Commands | undefined {
  if (!has('build.zig')) return undefined;
  return { build: 'zig build', ...when(ZIG_TEST.test(text('build.zig')), { test: 'zig build test' }) };
}

function ruby({ names, has, text }: RootFiles): Commands | undefined {
  if (!has('Gemfile')) return undefined;
  const gems = ['Gemfile', 'Gemfile.lock', ...names.filter((name) => name.endsWith('.gemspec'))];
  // The settings alone do not prove that `bundle exec` finds the gem.
  const isLinted = has('.rubocop.yml') && gems.some((file) => NAMES_RUBOCOP.test(text(file)));
  const rake = when(RAKE_TEST.test(text('Rakefile')), { test: 'bundle exec rake test' });
  return {
    ...(has('.rspec') ? { test: 'bundle exec rspec' } : rake),
    ...when(isLinted, { lint: 'bundle exec rubocop' }),
  };
}

function php({ has, text }: RootFiles): Commands | undefined {
  if (!has('composer.json')) return undefined;
  const parsed = parseJson(text('composer.json'));
  const scripts = parsed.ok ? recordOf(recordOf(parsed.value)?.scripts) : undefined;
  return commandsNamed('composer run', Object.keys(scripts ?? {}));
}

const READERS: readonly (readonly [Language, Reader])[] = [
  ['rust', rust],
  ['go', go],
  ['dotnet', dotnet],
  ['java', java],
  ['zig', zig],
  ['ruby', ruby],
  ['php', php],
];

/** A language of the project, and the commands it gives. */
export interface LanguageCommands {
  readonly language: Language;
  readonly commands: Commands;
}

/** The languages besides JavaScript, TypeScript and Python whose own files stand in the root, with their commands. */
export function languageCommands(view: ProjectView): LanguageCommands[] {
  const names = view.list('');
  const root: RootFiles = {
    names,
    has: (...files) => files.some((file) => names.includes(file)),
    text: (file) => (names.includes(file) ? (view.read(file) ?? '') : ''),
  };
  return READERS.flatMap(([language, read]) => {
    const commands = read(root);
    return commands === undefined ? [] : [{ language, commands }];
  });
}
