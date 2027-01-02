import { PACKAGE_JSON } from './project-manifests.js';
import { runnerFiles } from './runner-files.js';
import type { Language, ProjectView } from './stack-profile.js';

const WORKFLOWS = '.github/workflows';
const OTHER_CI = [
  '.gitlab-ci.yml',
  '.circleci/config.yml',
  'azure-pipelines.yml',
  '.travis.yml',
  '.cirrus.yml',
  'Jenkinsfile',
];
const PAGE = /^(?:readme|contributing|development)\.(?:md|rst)$/i;
const MORE_PAGES = ['.github/CONTRIBUTING.md', 'docs/CONTRIBUTING.md'];
// At most eight options, each with the word it may take, so that a long line costs no time.
const OPTIONS = String.raw`(?:[+-]\S+ (?:[^\s+-]\S* )?){0,8}`;
// A language that is not here has rows only where one of its own files names a test.
const TESTS: Readonly<Partial<Record<Language, RegExp>>> = {
  rust: new RegExp(
    String.raw`\bcargo ${OPTIONS}(?:test|t|nextest|insta test|llvm-cov|hack ${OPTIONS}test)\b`,
  ),
  go: /\bgo (?:-C \S+ )?test\b|\bgotestsum\b|\bginkgo\b/,
  dotnet: /\bdotnet test\b/,
  java: /\b(?:gradlew?|mvnw?)(?:\.bat|\.cmd)? [^\n]{0,200}?\b(?:test|check|build|verify|package|install)/,
};

/**
 * Whether the project's CI, pages, scripts or runner files run the tests of a language, where a manifest alone is no
 * proof. AGENTS.md does not count: after a setup the kit's own rows stand there, and they would prove themselves.
 */
export function showsTests(view: ProjectView, language: Language): boolean {
  const pattern = TESTS[language];
  if (pattern === undefined) return true;
  const names = view.list('');
  const files = [
    ...names.filter((name) => PAGE.test(name)),
    PACKAGE_JSON,
    ...runnerFiles(names),
    ...OTHER_CI,
    ...MORE_PAGES,
    ...view.list(WORKFLOWS).map((name) => `${WORKFLOWS}/${name}`),
  ];
  return files.some((file) => pattern.test(view.read(file) ?? ''));
}
