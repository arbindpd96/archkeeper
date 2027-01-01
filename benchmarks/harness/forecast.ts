import { requestsOf } from './steps.js';
import type { RunRecord, Scenario } from './types.js';

const MINUTE_MS = 60_000;
/** The runs per arm that a verdict takes, so what a trial has to be multiplied to. */
const FULL_RUNS = 10;

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
const average = (values: readonly number[]): number => sumOf(values) / values.length;
const dollars = (value: number): string => `US$${value.toFixed(2)}`;
const minutes = (value: number): string => (value / MINUTE_MS).toFixed(1);

/** Says what the runs of a live start cost and took, and what 10 per arm would, or '' when none says. */
export function forecastText(records: readonly RunRecord[], scenarios: readonly Scenario[]): string {
  const times = records.flatMap(({ durationMs }) => durationMs ?? []);
  if (times.length === 0) return '';
  const costs = records.map(({ chargedUsd }) => chargedUsd);
  const runs = scenarios.length * 2 * FULL_RUNS;
  const sessions = sumOf(scenarios.map((scenario) => requestsOf(scenario).length)) * 2 * FULL_RUNS;
  return [
    `A run took ${dollars(average(costs))} and ${minutes(average(times))} minutes on average, at most ${dollars(Math.max(...costs))} and ${minutes(Math.max(...times))} minutes.`,
    `At that pace ${String(FULL_RUNS)} runs per arm, ${String(sessions)} sessions, take about ${dollars(average(costs) * runs)} and ${minutes(average(times) * runs)} minutes, plus the time between sessions.`,
  ].join('\n');
}
