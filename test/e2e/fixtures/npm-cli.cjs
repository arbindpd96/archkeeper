// Stands in for npm, offline: installs this repository's kit, or with --prefix an older one, without the proof module
// and with fewer words in /decide.
const { cpSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const args = process.argv.slice(2);
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const isOld = args.includes('--prefix');

if (isOld || args.includes('--no-save')) {
  const kit = path.join(process.cwd(), 'node_modules', manifest.name);
  for (const folder of manifest.files.filter((entry) => !entry.startsWith('!'))) {
    cpSync(path.join(ROOT, folder), path.join(kit, folder), { recursive: true });
  }
  const version = isOld ? '0.0.1' : manifest.version;
  writeFileSync(path.join(kit, 'package.json'), JSON.stringify({ ...manifest, version }));
  if (isOld) {
    rmSync(path.join(kit, 'modules/proof'), { recursive: true });
    const skill = path.join(kit, 'modules/knowledge/files/skill-decide.md');
    const text = readFileSync(skill, 'utf8');
    writeFileSync(skill, text.replace('Only when the user asks for it, record', 'Record'));
  }
}
