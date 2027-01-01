/** What a question gives when the user cancels it, while `undefined` leaves the choice as it is. */
export const CANCELLED = Symbol('cancelled');

/** The type of {@link CANCELLED}. */
export type Cancelled = typeof CANCELLED;
