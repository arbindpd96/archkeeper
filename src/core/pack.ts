import { fail, type KitModule, readJson, type ReadKitFile, templatePath, validate } from './loader.js';
import { moduleManifestSchema } from './manifest-schema.js';
import { packSchema } from './pack-schema.js';

const PACK_SCHEMA = 'packSchema in src/core/pack-schema.ts';

// Claude Code loads a rule whose YAML is invalid in every session. A JSON string is valid YAML, and an unquoted `*`
// is not. The comment keeps a project's Prettier from changing the quotes, which would read as the user's edit.
function frontmatter(paths: readonly string[]): string {
  const items = paths.map((glob) => `  - ${JSON.stringify(glob)}\n`).join('');
  return `---\n# prettier-ignore\npaths:\n${items}---\n\n`;
}

function ruleBody(folder: string, name: string, read: ReadKitFile): string {
  const file = `${folder}/rules/${name}`;
  const text = read(file);
  if (text === undefined) {
    fail(`${folder}/pack.json`, {
      location: 'rules',
      problem: `names ${file}, which does not exist`,
      hint: 'add the file or fix the name',
    });
  }
  if (text.startsWith('---')) {
    fail(file, {
      location: 'line 1',
      problem: 'starts with ---, as frontmatter does',
      hint: 'remove it: the paths of a rule are in pack.json',
    });
  }
  return text;
}

/**
 * Loads the pack in `folder`, such as `packs/languages/python`, as the module `python-rules`, which owns one
 * path-scoped rule file per rule. A rule's text is literal: a `{{` in it is no template variable.
 */
export function loadPack(folder: string, read: ReadKitFile): KitModule {
  const file = `${folder}/pack.json`;
  const pack = validate(packSchema, readJson(file, read), file, PACK_SCHEMA);
  const id = `${folder.slice(folder.lastIndexOf('/') + 1)}-rules`;
  const data = {
    schemaVersion: 1,
    id,
    description: pack.description,
    requires: ['base'],
    presets: pack.presets,
    when: { stack: pack.stack },
    files: pack.rules.map((rule) => ({
      from: rule.file,
      to: `{{brand.rulesDir}}/${rule.file}`,
      strategy: 'owned',
      target: 'project',
    })),
    internal: true,
  };
  const manifest = validate(moduleManifestSchema, data, file, PACK_SCHEMA);
  const sources = new Map(
    pack.rules.map((rule) => {
      const body = ruleBody(folder, rule.file, read).replaceAll('{{', String.raw`\{{`);
      return [templatePath(id, rule.file), `${frontmatter(rule.paths)}${body}`] as const;
    }),
  );
  return { manifest, file, sources, pack: { stack: pack.stack, packages: pack.packages } };
}
