import { describe, expect, it } from 'vitest';
import { type FunctionCode, functionsIn } from '../src/hooks/runtime/duplicates/functions.js';
import { findMatches } from '../src/hooks/runtime/duplicates/matches.js';
import { profileOf } from '../src/hooks/runtime/duplicates/profile.js';

function only(source: string): FunctionCode {
  const [code] = functionsIn(source, 'js');
  if (code === undefined) throw new Error('no function found');
  return code;
}

function isNamed(existing: string, written: string): boolean {
  const code = only(existing);
  const project = [{ file: 'a.js', name: code.name, ...profileOf(code, 'js') }];
  return findMatches([only(written)], 'js', project, () => existing).length > 0;
}

const SEND_USER =
  'async function sendUser(id, text) { const user = await db.users.find(id); return mailer.deliver(user.email, text); }';
const CONVERT_USER =
  'async function convertUser(id) { const user = await db.users.find(id); return mapper.convert(user.profile); }';

describe('the words of a name that mean the same', () => {
  it.each([
    [
      'check and validate',
      'function validatePort(port) { const n = Number(port); return Number.isInteger(n) && n > 0 && n < 65536; }',
      'function checkPort(value) { const parsed = Number.parseInt(value, 10); return Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535; }',
    ],
    [
      'check and is',
      "function isAdmin(user) { return user.roles.includes('admin'); }",
      "function checkAdmin(account) { return account.roles.some((role) => role === 'admin'); }",
    ],
    [
      'notification and msg',
      "function formatMsg(msg) { return msg.title + ': ' + msg.body.trim(); }",
      "function formatNotification(item) { return [item.title, item.body.trim()].join(': '); }",
    ],
  ])('finds a copy by %s', (_words, existing, written) => {
    expect(isNamed(existing, written)).toBe(true);
  });

  it.each([
    [
      'check is not checksum',
      'async function hashUser(id) { const user = await db.users.find(id); return digests.of(user.email); }',
      'async function checkUser(id) { const user = await db.users.find(id); return user.active && !user.locked; }',
    ],
    [
      'a notification is not notify',
      SEND_USER,
      'async function userNotification(id) { const user = await db.users.find(id); return user.settings.notification; }',
    ],
    [
      'nor are notifications',
      SEND_USER,
      'async function userNotifications(id) { const user = await db.users.find(id); return user.settings.notifications; }',
    ],
    [
      'a country is not a count',
      "async function getCount(db, table) { const result = await db.query('select count(*) from ' + table); return Number(result.rows[0].count); }",
      "async function getCountry(db, user) { const result = await db.query('select country from users where id = ?', user.id); return result.rows[0].country; }",
    ],
    [
      'extra is not extract',
      "function parseArgs(argv) { const args = argv.slice(2); return args.map((arg) => arg.split('=')); }",
      "function extraArgs(argv) { const args = argv.slice(2); return args.filter((arg) => !arg.startsWith('-')); }",
    ],
    [
      'confirm is not config',
      'async function configUser(id) { const user = await db.users.find(id); return user.settings; }',
      'async function confirmUser(id) { const user = await db.users.find(id); user.confirmed = true; await user.save(); return user; }',
    ],
    [
      'a transaction is not a transform',
      CONVERT_USER,
      'async function userTransaction(id) { const user = await db.users.find(id); return user.payments.last; }',
    ],
    [
      'nor is a transfer',
      CONVERT_USER,
      'async function transferUser(id, team) { const user = await db.users.find(id); return team.members.add(user.id); }',
    ],
    [
      'a changelog is not a change',
      "async function updateFile(file, edit) { const text = await fs.readFile(file, 'utf8'); await fs.writeFile(file, edit(text)); }",
      "async function changelogFile(file) { const text = await fs.readFile(file, 'utf8'); return text.split('## ').slice(1); }",
    ],
    [
      'optional is not options',
      'function configField(field) { const settings = field.settings.get(field.name); return settings.value; }',
      'function optionalField(field) { const rule = field.rules.get(field.name); return !rule.required; }',
    ],
  ])('%s, so two functions that share little else are not named', (_words, existing, written) => {
    expect(isNamed(existing, written)).toBe(false);
  });
});
