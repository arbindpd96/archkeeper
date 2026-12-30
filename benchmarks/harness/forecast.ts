import type { RunRecord } from './types.js';

const MINUTE_MS = 60_000;
/** The runs per arm that a verdict takes, so what a trial has to be multiplied to. */
const FULL_RUNS = 10;

const average = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const dollars = (value: number): string => `US$${value.toFixed(2)}`;
const minutes = (value: number): string => (value / MINUTE_MS).toFixed(1);

/** Says what the sessions of a live start cost and took, and what 10 runs per arm would, or '' when none says. */
export function forecastText(records: readonly RunRecord[], scenarios: number): string {
  const times = records.flatMap(({ durationMs }) => durationMs ?? []);
  if (times.length === 0) return '';
  const costs = records.map(({ chargedUsd }) => chargedUsd);
  const sessions = scenarios * 2 * FULL_RUNS;
  return [
    `A session took ${dollars(average(costs))} and ${minutes(average(times))} minutes on average, at most ${dollars(Math.max(...costs))} and ${minutes(Math.max(...times))} minutes.`,
    `At that pace ${String(FULL_RUNS)} runs per arm, ${String(sessions)} sessions, take about ${dollars(average(costs) * sessions)} and ${minutes(average(times) * sessions)} minutes, plus the time between sessions.`,
  ].join('\n');
}
