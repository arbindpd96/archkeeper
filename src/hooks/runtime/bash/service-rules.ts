import type { Command } from '../shell/commands.js';
import { ask, type Verdict } from './verdicts.js';

const DELETES_DATA = ask('This deletes data that git cannot bring back.');

// One kind of program a line, as text so that the bundle stays small. `~` is an ending or a version and any words
// between. `.` stops at the line break before the here-documents, so only the SQL line reads those.
/** Each kind of program whose command deletes data, as the source of a pattern that begins with the program's names. */
export const DELETE_ROWS = String.raw`
(terraform|tofu)~(apply .*--?)?destroy(=true)?
(pulumi|(aws-)?cdk)~destroy
kubectl~delete (.*[ ,])?((ns|namespaces?|pvc?|persistentvolume(claim)?s?)([,/].*)?|--all(=true)?)
helm~(uninstall|un|del|delete)
(docker|podman)~((system|volume) prune|volume (rm|remove))
(docker|podman)(-| )compose~down (.* )?(-(?=\w*v)\w+|--volumes(=true)?)
dropdb
mysqladmin~drop
(psql|mysql|mariadb|sqlite3)(\.exe)? [^]*\b(drop\s+(database|schema|table)|truncate\s+["\w\x60])[^]*
redis-cli~flush(all|db)
prisma~(migrate reset|db push .*--force-reset)
drizzle-kit~push .*--force
typeorm\S*~schema:drop
mix (do (.* )?)?ecto\.(drop|reset),?
flyway~clean
(rails|rake|sequelize(-cli)?)~db:(migrate:)?(drop|reset)(:\S*)?
artisan~(migrate:fresh|db:wipe)
(manage\.py|django-admin) flush
supabase~db reset
wsl(\.exe)? --unregister .*
git( -((c|-git-dir|-work-tree|-namespace|-config-env) (?!-))?\S+)* filter-(repo(?!.* --(analyze|dry-run) )|branch) .*
(cmd|powershell|pwsh)~(?=.*( \/+s| --?r(ec\w*|f)?)\b).*(?<![-\w])(rd|rmdir|del|remove-item|rm)(?![-.\w]).*
heroku~(apps:destroy|pg:reset)
gsutil~(rb|rm (.* )?-[af]*r\w*)
(aws|gcloud|az)~(s3 rb|s3 rm .*--recursive|storage rm (.* )?(-r|--recursive)|(?<! -(?!-quiet |q )[\w-]+ )(delete|destroy|purge|terminate)[\w-]*)
`
  .trim()
  .split('\n');
const RUNNER = String.raw`(([np]?npx|bunx|p?npm|yarn|bun|bundle|php|python[\d.]*) (\S+ ){0,8}?(\S*\/)?)?`;
/** The programs a row begins with: one name, or a group of them that may hold a group. */
export const ROW_PROGRAMS = /^([\w-]+|\(([^()]|\([^()]*\))*\))/;

/** Asks before a command whose text deletes a database, a cloud resource or a container's data. */
export function serviceRule({ program, args, heredocs }: Command): Verdict | null {
  const words = `${[program, ...args].join(' ').replaceAll('\n', ' ')} \n${heredocs.join('\n')} `;
  const has = (source = ''): boolean => new RegExp(source, 'i').test(words);
  // Building all rows as one pattern is slow in Node.js. A row cannot match a text that names none of its programs.
  const isDelete = DELETE_ROWS.some(
    (row) =>
      has(ROW_PROGRAMS.exec(row)?.[0]) &&
      has(`^${RUNNER}(${row.replaceAll('~', String.raw`(\.exe|@\S*)? (.* )?`)}) `),
  );
  return isDelete && !/^--?help$/.test(args.at(-1) ?? '') ? DELETES_DATA : null;
}
