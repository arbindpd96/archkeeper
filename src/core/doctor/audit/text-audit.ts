import { BRAND } from '../../brand.js';
import { hiddenIn } from '../../hidden-text.js';
import { secretKinds } from '../../secrets.js';
import { withoutBom } from '../../text.js';
import { type CheckContext, type Draft, filesWithin } from '../check-context.js';
import { MAX_HOPS } from '../load-graph.js';

const ALLOWED = `${BRAND.markerPrefix}:allow-secret`;
// Words of examples: published sample keys, placeholders, this machine's own addresses, and a user that is its password.
const SAMPLE =
  /example|sample|placeholder|dummy|fake|redacted|changeme|your[-_]|x{4}|\*{3}|\.{3}|<[\w -]+>|\$[{(A-Z]|\{\{|localhost|127\.0\.0\.1|\/\/([^:/@\s]+):\1@|eyJzdWIiOiIxMjM0NTY3ODkw/i;
/** What may stand around a secret in one word: first without cutting a URL or a `KEY=value`, then all but a token. */
const AROUND_SECRET = [/[,;|&?"'`()]+/, /[^\w.-]+/];
const PRIVATE_KEY = 'private key';
const KEY_BODY = /[A-Za-z0-9+/=]{40}/;

// A word such as `token=<a real one>,example` holds a sample word and a secret beside it.
function besideSample(word: string): string[] {
  return AROUND_SECRET.flatMap((around) => word.split(around))
    .filter((part) => !SAMPLE.test(part))
    .flatMap(secretKinds);
}

function secretsIn(line: string, next: string): string[] {
  if (secretKinds(line).length === 0 || line.includes(ALLOWED)) return [];
  const words = line.split(/\s+/);
  const samples = words.filter((word) => SAMPLE.test(word));
  const others = words.filter((word) => !SAMPLE.test(word));
  const kinds = new Set([...secretKinds(others.join(' ')), ...samples.flatMap(besideSample)]);
  // A guide may name the header of a key; the key itself has a body.
  const hasBody = KEY_BODY.test(line) || KEY_BODY.test(next);
  return [...kinds].filter((kind) => kind !== PRIVATE_KEY || hasBody);
}

function secretFinding(file: string, line: number, kinds: readonly string[]): Draft {
  return {
    id: 'MEM-26',
    severity: 'warn',
    file,
    line,
    problem: `this line looks like it holds a secret: ${kinds.join(', ')}.`,
    why: 'Claude Code sends this file to the model, and everyone who can read the file has the secret.',
    fix: `take it out and replace the secret where it was issued; if it is only an example, add ${ALLOWED} to the line.`,
  };
}

function hiddenFinding(file: string, line: number, names: readonly string[]): Draft {
  return {
    id: 'MEM-27',
    severity: 'warn',
    file,
    line,
    problem: `this line holds characters that no editor shows: ${names.join(', ')}.`,
    why: 'Claude reads them, so they can carry instructions that a reviewer never sees; text copied from a page may bring some too.',
    fix: 'type the line again by hand, and see in git who added it.',
  };
}

/** MEM-26, a likely secret, and MEM-27, hidden characters, in the memory files; neither is ever printed. */
export function textAudit({ graph, ...context }: CheckContext): Draft[] {
  return filesWithin({ graph, ...context }, MAX_HOPS).flatMap(({ path }) => {
    const lines = withoutBom(graph.file(path).lfText).split('\n');
    return lines.flatMap((text, index): Draft[] => {
      const secrets = secretsIn(text, lines[index + 1] ?? '');
      const hidden = hiddenIn(text);
      return [
        ...(secrets.length > 0 ? [secretFinding(path, index + 1, secrets)] : []),
        ...(hidden.length > 0 ? [hiddenFinding(path, index + 1, hidden)] : []),
      ];
    });
  });
}
