import type { Command } from '../shell/commands.js';
import { ask, type Verdict } from './verdicts.js';

const DELETES_DATA = ask('This deletes data that git cannot bring back.');

// One kind of program a line, as text so that the bundle stays small. `~` is a version and any words between. `.` stops
// at the line break before the here-documents, so only the SQL line reads those.
const DELETES_TABLE = String.raw`
(terraform|tofu)~(apply .*--?)?destroy(=true)?
(pulumi|(aws-)?cdk)~destroy
kubectl~delete (.*[ ,])?((ns|namespaces?|pvc?|persistentvolume(claim)?s?)([,/].*)?|--all(=true)?)
helm~(uninstall|un|del|delete)
docker~((system|volume) prune|volume (rm|remove))
docker(-| )compose~down (.* )?(-\w*v\w*|--volumes(=true)?)
dropdb
(psql|mysql|mariadb|sqlite3) [^]*\b(drop\s+(database|schema|table)|truncate\s+["\w])[^]*
redis-cli~flush(all|db)
prisma~(migrate reset|db push .*--force-reset)
(rails|rake)~db:(migrate:)?(drop|reset)(:\S*)?
artisan~(migrate:fresh|db:wipe)
(manage\.py|django-admin) flush
supabase~db reset
heroku~(apps:destroy|pg:reset)
(aws|gcloud|az)~(s3 rb|s3 rm .*--recursive|(?<! -(?!-quiet |q )[\w-]+ )(delete|destroy|purge|terminate)[\w-]*)
`;
const RUNNER = String.raw`(([np]?npx|bunx|p?npm|yarn|bun|bundle|php|python[\d.]*) (\S+ ){0,8}?(\S*\/)?)?`;
const DELETES = new RegExp(
  `^${RUNNER}(${DELETES_TABLE.trim()
    .replaceAll('\n', '|')
    .replaceAll('~', String.raw`(@\S*)? (.* )?`)}) `,
  'i',
);

/** Asks before a command whose text deletes a database, a cloud resource or a container's data. */
export function serviceRule({ program, args, heredocs }: Command): Verdict | null {
  const words = `${[program, ...args].join(' ').replaceAll('\n', ' ')} \n${heredocs.join('\n')} `;
  return DELETES.test(words) && !/ --?help \n/.test(words) ? DELETES_DATA : null;
}
