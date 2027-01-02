import { type PlanOp, UNOWNABLE } from './plan-types.js';

/** Why update leaves something as it is, by cause: the whole reason, or the words of it that no other reason has. */
export const HELD = {
  changed: 'diverged: the user changed it, so it is kept as it is',
  /** Several groups of a hook key run the bundle, so the kit cannot tell which one it wrote. */
  ambiguous:
    'diverged: several groups run this bundle and none is as the kit wrote it, so each is kept as it is',
  /** Writing the kit's new version would delete the user's comment in an entry that is unchanged otherwise. */
  commented:
    'diverged: the kit has a new version, but the entry holds a comment, so it is kept as it is; delete the comment to take it',
  scriptGone: 'its script is gone, but',
  scriptEdited: 'its script is not the kit version, so the registration the kit wrote is left as it is',
  dropped: 'the kit no longer writes it, but',
  deleted: 'the user deleted',
  git: 'an unresolved conflict is left in',
  unownable: UNOWNABLE,
  sidecarEdited: "was edited or is not the kit's, so it is left alone and the kit version is not offered",
  sidecarUnsure: 'so the kit cannot tell it from one the user edited and leaves it alone',
} as const;

/** One of the causes in {@link HELD}. */
export type HeldCause = keyof typeof HELD;

// Their words stand behind the name of the sidecar; those of any other cause begin the reason.
const ABOUT_SIDECAR: readonly HeldCause[] = ['sidecarEdited', 'sidecarUnsure'];
const CAUSES = Object.keys(HELD) as HeldCause[];

/** Why an operation of update leaves something as it is, or undefined for one that does its work. */
export function heldCause({ reason }: Pick<PlanOp, 'reason'>): HeldCause | undefined {
  return (
    CAUSES.find((cause) => reason.startsWith(HELD[cause])) ??
    ABOUT_SIDECAR.find((cause) => reason.includes(HELD[cause]))
  );
}
