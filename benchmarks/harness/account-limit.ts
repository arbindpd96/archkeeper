import { isRecord } from '../../src/core/text.js';
import { endedAtLimit } from './hook-log.js';
import type { StreamEvent, Transcript } from './types.js';

/** What a results line says in `ended` when the plan's or the key's own limit ended the session. */
export const ACCOUNT_LIMIT = 'account_limit';

// The messages of Claude Code's error page for a used-up plan, spend limit or balance. A busy server says otherwise.
const LIMIT_TEXTS =
  /\b(?:hit your .*(?:limit|budget)|usage limit reached|spend limit reached|credit balance (?:is )?too low|usage credits)/i;

const isRejected = ({ type, rate_limit_info: info }: StreamEvent): boolean =>
  type === 'rate_limit_event' && isRecord(info) && info.status === 'rejected';
const isUnpaid = ({ type, error }: StreamEvent): boolean => type === 'assistant' && error === 'billing_error';

/**
 * Whether the account's limit ended the session, which says nothing about either arm.
 * A session that ended well never counts as one, since Claude Code can report a limit and still go on.
 */
export function endedByAccount(transcript: Transcript): boolean {
  const { events, result, finalText } = transcript;
  if (result !== undefined && (!result.isError || endedAtLimit(transcript))) return false;
  return events.some((event) => isRejected(event) || isUnpaid(event)) || LIMIT_TEXTS.test(finalText);
}
