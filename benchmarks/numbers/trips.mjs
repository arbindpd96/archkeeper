import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchRepository } from '../../scripts/corpus-fetch.mjs';
import { mapSome, roundTrip } from './round-trip.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const CORPUS = path.join(ROOT, 'scripts', 'corpus.json');
const EXAMPLES = ['design-app', 'mixed', 'py-app', 'ts-app'];
const AT_ONCE = 3;

/** Runs a trip and keeps its error beside the project's name, so that one failure never hides the other results. */
async function named(project, trip) {
  try {
    return { project, trip: await trip() };
  } catch (error) {
    return { project, problem: error.message };
  }
}

/** The round trip on this repository's example projects. */
export async function exampleTrips() {
  const trips = await mapSome(EXAMPLES, AT_ONCE, (name) =>
    named(name, () => roundTrip(path.join(ROOT, 'examples', name))),
  );
  return { on: 'example projects', trips };
}

/** The round trip on a copy of one project of the person who measures. */
export async function ownTrip(folder) {
  return {
    on: 'project of yours',
    trips: [await named(path.basename(path.resolve(folder)), () => roundTrip(folder))],
  };
}

/**
 * The round trip on every public repository of `scripts/corpus.json`, fetched at its pinned commit.
 * `mirror` is a folder that holds each one fetched before, under its name; without it, each comes from its address.
 */
export async function publicTrips(report, mirror) {
  const { limits, repositories } = JSON.parse(readFileSync(CORPUS, 'utf8'));
  const work = mkdtempSync(path.join(tmpdir(), 'bench-public-'));
  const home = path.join(work, '.home');
  mkdirSync(home);
  const measure = async (repository) => {
    const project = path.join(work, repository.name);
    const result = await named(repository.name, async () => {
      const address =
        mirror === undefined ? repository.address : pathToFileURL(path.resolve(mirror, repository.name)).href;
      const problem = await fetchRepository({ ...repository, address }, { project, home, limits });
      if (problem !== undefined) throw new Error(problem);
      return roundTrip(project);
    });
    rmSync(project, { recursive: true, force: true, maxRetries: 5 });
    report(`${repository.name}: ${result.problem ?? 'done'}`);
    return result;
  };
  try {
    return { on: 'public projects', trips: await mapSome(repositories, AT_ONCE, measure) };
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

const isSame = ({ changed, left, gone }) => changed.length + left.length + gone.length === 0;

/** The sums over all projects that could be measured, as rows of the result file. */
export function tripRows({ on, trips }) {
  const done = trips.flatMap(({ trip }) => trip ?? []);
  const sum = (count) => done.reduce((total, trip) => total + count(trip), 0);
  const counts = {
    projects: done.length,
    same: done.filter(isSame).length,
    files: sum(({ files }) => files),
    filesEdited: sum(({ edited }) => edited.length),
    filesChanged: sum(({ changed }) => changed.length),
    bytesChanged: sum(({ changed }) => changed.reduce((total, { bytes }) => total + bytes, 0)),
    filesLeft: sum(({ left }) => left.length),
    filesGone: sum(({ gone }) => gone.length),
    writtenAgain: sum(({ writtenAgain }) => writtenAgain.length),
  };
  const unitOf = (name) =>
    name === 'bytesChanged' ? 'bytes' : ['projects', 'same'].includes(name) ? 'projects' : 'files';
  return Object.entries(counts).map(([name, value]) => ({
    id: `roundTrip.${name}`,
    value,
    ...(name === 'projects' ? { of: trips.length } : {}),
    unit: unitOf(name),
    exact: true,
    on,
  }));
}

/** Every difference by name: the project, the file and what happened to it, or why a project was not measured. */
export function tripDifferences({ trips }) {
  return trips.flatMap(({ project, trip, problem }) => {
    if (problem !== undefined) return [{ project, problem }];
    return [
      ...trip.changed.map(({ file, bytes }) => ({ project, file, bytes })),
      ...trip.left.map((file) => ({ project, file, problem: 'left behind' })),
      ...trip.gone.map((file) => ({ project, file, problem: 'missing' })),
      ...trip.writtenAgain.map((file) => ({ project, file, problem: 'written again by a second setup' })),
    ];
  });
}
