import { languageCommands } from '../core/language-commands.js';
import type { Language, ProjectView, StackProfile } from '../core/stack-profile.js';

// Ruby and PHP have none: their usual ways go through a runner in the project, which the stop check refuses.
const EXAMPLES: Readonly<Partial<Record<Language, readonly string[]>>> = {
  typescript: ['vitest', 'run'],
  javascript: ['vitest', 'run'],
  python: ['pytest'],
  rust: ['cargo', 'test'],
  go: ['go', 'test', './...'],
  dotnet: ['dotnet', 'test'],
  java: ['mvn', 'test'],
  zig: ['zig', 'build', 'test'],
};
const GRADLE: readonly string[] = ['gradle', 'test'];
const ANY: readonly string[] = ['cargo', 'test'];

function usesGradle(view: ProjectView): boolean {
  const java = languageCommands(view).find(({ language }) => language === 'java');
  return java?.commands.test?.includes('gradle') === true;
}

/**
 * What a test command for the stop check looks like in the project's first language that has one. It is only an
 * example to change: nothing says that the project has this command.
 */
export function stopExample(
  { languages }: StackProfile,
  view: ProjectView,
  platform: string = process.platform,
): readonly string[] {
  // On Windows the stop check starts an .exe alone, which Maven and Gradle lack.
  const canRun = (name: Language): boolean => platform !== 'win32' || name !== 'java';
  const language = languages.find((name) => EXAMPLES[name] !== undefined && canRun(name));
  if (language === undefined) return ANY;
  return language === 'java' && usesGradle(view) ? GRADLE : (EXAMPLES[language] ?? ANY);
}
