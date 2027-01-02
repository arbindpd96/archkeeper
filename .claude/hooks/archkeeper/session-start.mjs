/* eslint max-lines: [2, 1] */
/* eslint-disable */
import { accessSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { constants as constants$1, homedir, tmpdir } from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
var __defProp = Object.defineProperty;
var __esmMin = (fn, res, err) => () => {
	if (err) throw err[0];
	try {
		return fn && (res = fn(fn = 0)), res;
	} catch (e) {
		throw err = [e], e;
	}
};
var __exportAll = (all, flags) => {
	let target = Object.setPrototypeOf({}, null);
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!(flags & 1)) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return flags & 2 ? target : Object.preventExtensions(target);
};
var SLUG, BRAND;
var init_brand = __esmMin((() => {
	SLUG = "archkeeper";
	BRAND = Object.freeze({
		npmName: SLUG,
		binName: SLUG,
		displayName: SLUG,
		pluginName: SLUG,
		marketplaceName: SLUG,
		markerPrefix: SLUG,
		stateDir: `.${SLUG}`,
		hookDir: `.claude/hooks/${SLUG}`,
		rulesDir: `.claude/rules/${SLUG}`,
		sidecarSuffix: `.${SLUG}-new`
	});
}));
function compareText(left, right) {
	if (left === right) return 0;
	return left < right ? -1 : 1;
}
function escapeUnprintable(text) {
	return text.replace(UNPRINTABLE_CHARACTER, unicodeEscape);
}
function escapeUnprintableKeepingLines(text) {
	return text.replace(new RegExp(`(?![\\n\\t])[${UNPRINTABLE}]`, "gu"), unicodeEscape);
}
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isStringList(value) {
	return Array.isArray(value) && value.every((item) => typeof item === "string");
}
function withoutBom(text) {
	return text.startsWith("﻿") ? text.slice(1) : text;
}
function toLf(text) {
	return text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
}
var UNPRINTABLE, UNPRINTABLE_CHARACTER, unicodeEscape;
var init_text = __esmMin((() => {
	UNPRINTABLE = String.raw`\p{Cc}\p{Cf}\u2028\u2029`;
	UNPRINTABLE_CHARACTER = new RegExp(`[${UNPRINTABLE}]`, "gu");
	unicodeEscape = (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
}));
function parseInput(text) {
	if (text.trim() === "") return unread("stdin was empty");
	try {
		const value = JSON.parse(text);
		return isRecord(value) ? { payload: value } : unread("stdin was not a JSON object");
	} catch {
		return unread("stdin was not valid JSON");
	}
}
function readInput() {
	try {
		return parseInput(readFileSync(0, "utf8"));
	} catch {
		return unread("stdin could not be read");
	}
}
function stringField(record, name) {
	if (!isRecord(record)) return void 0;
	const value = record[name];
	return typeof value === "string" ? value : void 0;
}
function noAnswer(note) {
	return {
		kind: "done",
		note
	};
}
function cutAt(text, end) {
	const last = text.charCodeAt(end - 1);
	return text.slice(0, last >= 55296 && last <= 56319 ? end - 1 : end);
}
function additionalContext(event, text, cap) {
	return {
		kind: "done",
		output: { hookSpecificOutput: {
			hookEventName: event,
			additionalContext: text.length <= cap ? text : `${cutAt(text, cap - 13)}${TRUNCATED}`
		} }
	};
}
function respond(answer, streams) {
	if (answer.kind === "refuse") {
		streams.stderr(`${answer.message}\n`);
		return 2;
	}
	if (answer.note !== void 0) streams.stderr(`${answer.note}\n`);
	if (answer.output !== void 0) streams.stdout(JSON.stringify(answer.output));
	else if (answer.plain !== void 0) streams.stdout(answer.plain);
	return 0;
}
var unread, TRUNCATED;
var init_io = __esmMin((() => {
	init_brand();
	init_text();
	unread = (problem) => ({
		payload: {},
		problem
	});
	TRUNCATED = "\n…(truncated)";
}));
function openToRead(file) {
	if (NO_FOLLOW === 0 && lstatSync(file).isSymbolicLink()) throw Object.assign(new Error(`${file} is a symlink`), { code: "ELOOP" });
	return openSync(file, constants.O_RDONLY | NO_FOLLOW | NON_BLOCKING);
}
function projectDirOf(env, cwd) {
	const named = env.CLAUDE_PROJECT_DIR;
	return named === void 0 || named === "" ? cwd : named;
}
function slashed(file) {
	return file.replaceAll("\\", "/");
}
function realOrUndefined(file) {
	try {
		return realpathSync.native(file);
	} catch {
		return;
	}
}
function isInside(root, real) {
	const relative = path.relative(root, real);
	return relative === "" || relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}
function readCapped(descriptor, limit, head) {
	const buffer = Buffer.alloc(limit + 1);
	let length = 0;
	let read;
	do {
		read = readSync(descriptor, buffer, length, buffer.length - length, null);
		length += read;
	} while (read > 0 && length < buffer.length);
	if (length > limit && !head) return null;
	return buffer.toString("utf8", 0, Math.min(length, limit));
}
function readRegularFile(file, maxBytes, head = false) {
	const descriptor = openToRead(file);
	try {
		const stats = fstatSync(descriptor);
		if (!stats.isFile() || stats.size > maxBytes && !head) return null;
		return readCapped(descriptor, Math.min(stats.size, maxBytes), head);
	} finally {
		closeSync(descriptor);
	}
}
function readProjectFile(projectDir, relative, maxBytes, head = false) {
	const file = path.join(projectDir, ...relative.split("/"));
	try {
		const stats = lstatSync(file, { throwIfNoEntry: false });
		if (stats === void 0) return { missing: true };
		if (stats.isSymbolicLink()) return { problem: "it is a symlink" };
		if (!isInside(realpathSync.native(projectDir), realpathSync.native(file))) return { problem: "it resolves outside the project" };
		const text = readRegularFile(file, maxBytes, head);
		return text === null ? { problem: "it is not a regular file of a readable size" } : { text };
	} catch {
		return { problem: "it could not be read" };
	}
}
function projectText(projectDir, relative, maxBytes = 1e6, head = false) {
	const read = readProjectFile(projectDir, relative, maxBytes, head);
	return "text" in read ? read.text : void 0;
}
var NO_FOLLOW, NON_BLOCKING;
var init_project = __esmMin((() => {
	NO_FOLLOW = constants.O_NOFOLLOW ?? 0;
	NON_BLOCKING = constants.O_NONBLOCK ?? 0;
}));
init_brand();
init_io();
init_text();
init_project();
const open = () => noAnswer();
function homeFolder() {
	try {
		return homedir();
	} catch {
		return "";
	}
}
function inTempProject(sample) {
	const projectDir = mkdtempSync(path.join(tmpdir(), `${BRAND.npmName}-self-test-`));
	try {
		return sample({
			projectDir,
			home: homeFolder()
		});
	} finally {
		try {
			rmSync(projectDir, {
				recursive: true,
				force: true
			});
		} catch {
			process.stderr.write(`could not remove the self-test folder ${slashed(projectDir)}\n`);
		}
	}
}
function processIo() {
	return {
		argv: process.argv.slice(2),
		input: readInput,
		context: () => ({
			projectDir: projectDirOf(process.env, process.cwd()),
			home: homeFolder(),
			startedAt: Math.floor(performance.timeOrigin)
		}),
		inTempProject,
		streams: {
			stdout: (text) => process.stdout.write(text),
			stderr: (text) => process.stderr.write(text)
		}
	};
}
function outcomeOf(answer) {
	if (answer.kind === "refuse") return "refuse";
	const output = answer.output ?? {};
	const plain = { additionalContext: answer.plain };
	const specific = isRecord(output.hookSpecificOutput) ? output.hookSpecificOutput : plain;
	const decision = specific.permissionDecision;
	if (decision === "ask" || decision === "deny" || decision === "allow") return decision;
	if (typeof specific.additionalContext === "string") return "context";
	if (output.decision === "block") return "block";
	return typeof output.systemMessage === "string" ? "message" : "allow";
}
function writeSampleFiles(projectDir, files) {
	for (const [relative, text] of Object.entries(files)) {
		const file = path.join(projectDir, ...relative.split("/"));
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, text);
	}
}
function selfTest(name, hook, io) {
	const failures = hook.samples.flatMap((sample) => {
		const got = io.inTempProject((context) => {
			writeSampleFiles(context.projectDir, sample.files ?? {});
			return outcomeOf(hook.answer({ payload: sample.payload }, context));
		});
		return got === sample.expect ? [] : [`${name}: ${sample.name}: expected ${sample.expect}, got ${got}`];
	});
	for (const failure of failures) io.streams.stdout(`FAIL ${failure}\n`);
	const passed = hook.samples.length - failures.length;
	io.streams.stdout(`${name}: ${String(passed)} of ${String(hook.samples.length)} samples passed\n`);
	return failures.length === 0 && hook.samples.length > 0 ? 0 : 1;
}
function failure(name, policy, error) {
	const kind = error instanceof Error ? error.name : typeof error;
	return {
		...policy(name),
		note: `${name}: could not do its job (${kind})`
	};
}
async function launch(name, policy, load, io = processIo()) {
	try {
		const hook = await load();
		if (io.argv.includes("--self-test")) return selfTest(name, hook, io);
		return respond(hook.answer(io.input(), io.context()), io.streams);
	} catch (error) {
		if (io.argv.includes("--self-test")) {
			io.streams.stdout(`FAIL ${name}: the hook could not run its samples\n`);
			return 1;
		}
		return respond(failure(name, policy, error), io.streams);
	}
}
var session_start_exports = __exportAll({ sessionStart: () => sessionStart });
function formerName(name) {
	return [...FORMER_SLASH].find(([, now]) => now === name)?.[0];
}
function configFile(brand = BRAND) {
	return `${brand.stateDir}/config.json`;
}
function readConfig(projectDir, brand) {
	const read = readProjectFile(projectDir, configFile(brand), MAX_CONFIG_BYTES);
	if (!("text" in read)) return read;
	try {
		return { config: JSON.parse(withoutBom(read.text)) };
	} catch {
		return { problem: "it is not valid JSON" };
	}
}
function configPreset(projectDir, brand = BRAND) {
	const read = readConfig(projectDir, brand);
	const preset = "config" in read && isRecord(read.config) ? read.config.preset : void 0;
	return typeof preset === "string" ? preset : void 0;
}
function readModuleOptions(projectDir, moduleId, brand = BRAND) {
	const read = readConfig(projectDir, brand);
	if ("problem" in read) return { problem: read.problem };
	const options = "config" in read && isRecord(read.config) ? read.config.options : void 0;
	const values = isRecord(options) ? options[moduleId] : void 0;
	if (values === void 0) return { values: {} };
	return isRecord(values) ? { values } : { problem: `options.${moduleId} is not an object` };
}
function isKits(lock, name) {
	return new RegExp(`"\\.claude/skills/${name}/SKILL\\.md":\\s*\\{[^{}]*"(?:base|pending)":\\s*"`).test(lock);
}
function skillCommand(projectDir, skill, brand = BRAND, none = `/${skill}`) {
	const lock = projectText(projectDir, `${brand.stateDir}/lock.json`);
	if (lock === void 0) return `/${skill}`;
	const name = [skill, formerName(skill)].find((one) => one !== void 0 && isKits(lock, one));
	return name === void 0 ? none : `/${name}`;
}
function exactHash(data) {
	return createHash("sha256").update(data).digest("hex");
}
function pause(ms) {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
function withRetry(step) {
	for (let delay = 10;; delay *= 2) try {
		return step();
	} catch (error) {
		const { code } = error;
		if (delay > 320 || code !== "EPERM" && code !== "EBUSY") throw error;
		pause(delay);
	}
}
function removeWithRetry(file) {
	try {
		withRetry(() => {
			rmSync(file, { force: true });
		});
		return true;
	} catch {
		return false;
	}
}
function refused(folder, problem) {
	throw new Error(`${folder} ${problem}`);
}
function ensureRealFolder(folder, rootReal, create) {
	let stats = lstatSync(folder, { throwIfNoEntry: false });
	if (stats === void 0) {
		if (!create) refused(folder, "does not exist");
		mkdirSync(folder, {
			mode: PRIVATE_FOLDER,
			recursive: true
		});
		stats = lstatSync(folder);
	}
	if (stats.isSymbolicLink()) refused(folder, "is a symlink");
	if (!stats.isDirectory()) refused(folder, "is not a folder");
	if (!isInside(rootReal, realpathSync.native(folder))) refused(folder, "resolves outside the project");
}
function hasFile(file) {
	const stats = lstatSync(file, { throwIfNoEntry: false });
	if (stats !== void 0 && !stats.isFile()) refused(file, "is not a regular file");
	return stats !== void 0;
}
function writeExclusively(file, content, rootReal) {
	const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomBytes(6).toString("hex")}.tmp`);
	const descriptor = openSync(temp, CREATE_FLAGS, PRIVATE_FILE);
	try {
		try {
			if (!isInside(rootReal, realpathSync.native(path.dirname(temp)))) refused(path.dirname(file), "moved outside the project");
			writeSync(descriptor, content);
		} finally {
			closeSync(descriptor);
		}
		withRetry(() => {
			renameSync(temp, file);
		});
	} catch (error) {
		removeWithRetry(temp);
		throw error;
	}
}
function ensureIgnoreAll(local, rootReal, create) {
	const ignore = path.join(local, IGNORE_FILE);
	if ((hasFile(ignore) ? readSmall(ignore) : null)?.replaceAll("\r", "").trim() === "*") return;
	if (!create) refused(ignore, "does not ignore everything");
	writeExclusively(ignore, IGNORE_ALL, rootReal);
}
function localFolder(projectDir, brand, create) {
	const rootReal = realpathSync.native(projectDir);
	const local = path.join(projectDir, brand.stateDir, "local");
	ensureRealFolder(path.dirname(local), rootReal, create);
	ensureRealFolder(local, rootReal, create);
	ensureIgnoreAll(local, rootReal, create);
	return [local, rootReal];
}
function stateFile(projectDir, name, brand, create) {
	if (!STATE_NAME.test(name) || name === IGNORE_FILE) refused(name, "is not a plain relative state name");
	const [local, rootReal] = localFolder(projectDir, brand, create);
	const parts = name.split("/");
	let folder = local;
	for (const part of parts.slice(0, -1)) {
		folder = path.join(folder, part);
		ensureRealFolder(folder, rootReal, create);
	}
	const file = path.join(folder, parts.at(-1) ?? "");
	hasFile(file);
	return [file, rootReal];
}
function placeOf(rootReal, brand) {
	const local = path.join(rootReal, brand.stateDir, "local");
	return `${rootReal}\0${String(lstatSync(local, { bigint: true }).ino)}`;
}
function writeState(projectDir, name, content, brand = BRAND) {
	try {
		const [file, rootReal] = stateFile(projectDir, name, brand, true);
		writeExclusively(file, typeof content === "string" ? content : `${JSON.stringify({
			...content,
			place: exactHash(placeOf(rootReal, brand))
		})}\n`, rootReal);
		return { written: true };
	} catch (error) {
		return {
			written: false,
			problem: error instanceof Error ? error.message : String(error)
		};
	}
}
function prepareLocalState(projectDir, brand = BRAND) {
	try {
		const local = path.join(projectDir, brand.stateDir, "local");
		const isNew = lstatSync(local, { throwIfNoEntry: false }) === void 0;
		localFolder(projectDir, brand, true);
		return {
			written: true,
			isNew
		};
	} catch (error) {
		return {
			written: false,
			problem: error instanceof Error ? error.message : String(error)
		};
	}
}
function readState(projectDir, name, brand = BRAND) {
	try {
		return readSmall(stateFile(projectDir, name, brand, false)[0]);
	} catch {
		return null;
	}
}
function readJsonState(projectDir, name, brand = BRAND) {
	try {
		return JSON.parse(readState(projectDir, name, brand) ?? "");
	} catch {
		return;
	}
}
function firstMatch(folder, file, pattern) {
	return pattern.exec(projectText(folder, file, MAX_BYTES, true) ?? "")?.[1];
}
function checkedOut(folder) {
	const git = lstatSync(path.join(folder, ".git"), { throwIfNoEntry: false });
	const parent = path.dirname(folder);
	if (git === void 0) return parent === folder ? { isSecond: false } : checkedOut(parent);
	const isSecond = git.isFile();
	const named = isSecond ? firstMatch(folder, ".git", GIT_FOLDER) : ".git";
	if (named === void 0 || git.isSymbolicLink()) return { isSecond: false };
	return {
		branch: firstMatch(path.resolve(folder, named), "HEAD", BRANCH),
		isSecond
	};
}
function confirmFirst(action) {
	return `Unless the user chose or confirmed this feature in this session, confirm it with them before ${action}.`;
}
function memoryInProgress(projectDir, name, foundBy) {
	const file = memoryOf(name);
	const text = toLf(projectText(projectDir, file) ?? "");
	return IN_PROGRESS.test(text) ? {
		name,
		file,
		text,
		foundBy
	} : void 0;
}
function unlessAbsent(read, absent) {
	try {
		return read();
	} catch (error) {
		if (ABSENT.has(error.code ?? "")) return absent;
		throw error;
	}
}
function isRealFolder(folder) {
	return unlessAbsent(() => lstatSync(folder).isDirectory(), false);
}
function pointedFeature(projectDir) {
	const name = readState(projectDir, POINTER_STATE)?.trim();
	if (name === void 0 || !FEATURE_NAME.test(name)) return void 0;
	const root = path.join(projectDir, FEATURES);
	if (!isRealFolder(root) || !isRealFolder(path.join(root, name))) return void 0;
	return memoryInProgress(projectDir, name, "pointer");
}
function featureFolders(projectDir) {
	const root = path.join(projectDir, FEATURES);
	if (!isRealFolder(root)) return [];
	return unlessAbsent(() => readdirSync(root), []).filter((name) => FEATURE_NAME.test(name)).sort(compareText).slice(0, MAX_SCANNED_FOLDERS).filter((name) => isRealFolder(path.join(root, name)));
}
function inProgressAt(projectDir, name) {
	const line = IN_PROGRESS.exec(projectText(projectDir, memoryOf(name), STATUS_BYTES, true) ?? "");
	return line === null ? [] : [{
		name,
		branch: line[1]
	}];
}
function scannedFeature(projectDir, found) {
	const inProgress = found.map(({ name }) => name);
	const here = checkedOut(projectDir);
	const mine = found.filter(({ branch }) => branch !== void 0 && branch === here.branch);
	const branches = new Set(found.flatMap(({ branch }) => branch ?? []));
	if (mine.length === 0 && found.every(({ branch }) => branch !== void 0) && here.isSecond && here.branch !== void 0) return {
		inProgress,
		elsewhere: [...branches]
	};
	const [only, another] = mine.length === 0 ? found : mine;
	if (only === void 0 || another !== void 0) return { inProgress };
	const memory = memoryInProgress(projectDir, only.name, mine.length === 0 ? "scan" : "branch");
	return memory === void 0 ? { inProgress: [] } : { memory };
}
function activeFeature(projectDir) {
	const pointed = pointedFeature(projectDir);
	if (pointed !== void 0) return { memory: pointed };
	const found = featureFolders(projectDir).flatMap((name) => inProgressAt(projectDir, name));
	return found.length === 0 ? { inProgress: [] } : scannedFeature(projectDir, found);
}
function firstSessionLines(projectDir, env) {
	const isThere = (...place) => existsSync(path.join(projectDir, ...place));
	const namesIn = (place) => unlessAbsent(() => readdirSync(path.join(projectDir, place)), []);
	if (!isThere(RULES) || !isNewcomer(projectDir, env)) return [];
	const places = [`the rules are in ${RULES}`];
	if (namesIn("docs/features").some((name) => name !== "_template" && isThere("docs/features", name, "MEMORY.md"))) places.push(`the notes in ${FEATURES}`);
	if (namesIn(DECISIONS).some((name) => DECISION.test(name))) places.push(`the decisions in ${DECISIONS}`);
	const last = places.pop() ?? "";
	return [`First session in this project on this computer: after your answer, tell the user in one sentence that ${places.length === 0 ? last : `${places.join(", ")} and ${last}`}.`];
}
function uncommentedSegments(text) {
	const kept = [];
	let from = 0;
	let start = text.indexOf("<!--");
	while (start !== -1) {
		const end = text.indexOf("-->", start + 4);
		if (end === -1) break;
		kept.push({
			start: from,
			text: text.slice(from, start)
		});
		from = end + 3;
		start = text.indexOf("<!--", from);
	}
	kept.push({
		start: from,
		text: text.slice(from)
	});
	return kept;
}
function withoutComments(text) {
	return uncommentedSegments(text).map((segment) => segment.text).join("");
}
function fenceAfter(open, line) {
	const match = FENCE.exec(line);
	if (match === null) return open;
	const [, marker = "", rest = ""] = match;
	if (open === void 0) return marker.startsWith("`") && rest.includes("`") ? void 0 : marker;
	return marker.startsWith(open) && rest.trim() === "" ? void 0 : open;
}
function markdownHeadings(lines) {
	const headings = [];
	let fence;
	for (const [line, text] of lines.entries()) {
		const fenced = fence !== void 0;
		fence = fenceAfter(fence, text);
		const match = fenced || fence !== void 0 ? null : HEADING.exec(text);
		if (match === null) continue;
		const title = (match[2] ?? "").trim().replace(CLOSING_HASHES, "").trimEnd();
		headings.push({
			line,
			level: match[1]?.length ?? 0,
			title
		});
	}
	return headings;
}
function readableMarkdown(text) {
	return withoutComments(toLf(text));
}
function sections(markdown) {
	const lines = markdown.split("\n");
	const headings = markdownHeadings(lines).filter(({ level }) => level <= 2);
	return headings.flatMap(({ level, line, title }, index) => {
		const text = lines.slice(line + 1, headings[index + 1]?.line).join("\n");
		return level === 2 ? [{
			title: title.toLowerCase(),
			text: text.trim()
		}] : [];
	});
}
function sectionText(markdown, title) {
	return sections(markdown).find((section) => section.title.startsWith(title.toLowerCase()))?.text;
}
function lastItems(text, count) {
	const items = [];
	for (const line of text.split("\n")) if (LIST_ITEM.test(line)) items.push([line]);
	else if (line.trim() !== "") items.at(-1)?.push(line);
	return {
		items: items.slice(-count).map((lines) => lines.join("\n")),
		total: items.length
	};
}
function isProgram(file) {
	try {
		accessSync(file, constants.X_OK);
		return statSync(file).isFile();
	} catch {
		return false;
	}
}
function runProgram(file, args, options) {
	if (!path.isAbsolute(file) || SHIM.test(file)) throw new Error(`${path.basename(file)} is not an absolute path to a real program`);
	const spawned = {
		cwd: options.cwd,
		detached: options.detached,
		encoding: "utf8",
		stdio: ["ignore"],
		timeout: options.timeoutMs ?? 1e4,
		killSignal: "SIGKILL",
		windowsHide: true,
		env: options.env ?? {
			...process.env,
			FORCE_COLOR: "0",
			NO_COLOR: "1"
		},
		maxBuffer: options.maxBuffer ?? 1048576
	};
	const run = spawnSync(file, args, spawned);
	return {
		status: run.error?.code === "ENOBUFS" ? null : !run.error && run.signal ? 128 + constants$1.signals[run.signal] : run.status,
		stdout: run.stdout,
		stderr: run.stderr
	};
}
function absoluteFolders(pathValue) {
	return pathValue.split(path.delimiter).map((entry) => entry.replace(/^"(.*)"$/, "$1")).filter((entry) => path.isAbsolute(entry) && !/[\\/]node_modules([\\/]|$)/i.test(entry));
}
function findProgram(name, projectDir, pathValue = process.env.PATH ?? "") {
	const rootReal = realOrUndefined(projectDir) ?? projectDir;
	const file = process.platform === "win32" ? `${name}.exe` : name;
	return absoluteFolders(pathValue).map((folder) => path.join(folder, file)).find((candidate) => {
		const real = realOrUndefined(candidate);
		return real !== void 0 && !isInside(rootReal, real) && isProgram(candidate);
	});
}
function repositoryRoot(folder) {
	if (existsSync(path.join(folder, ".git"))) return folder;
	const parent = path.dirname(folder);
	return parent === folder ? void 0 : repositoryRoot(parent);
}
function trustedPath(root) {
	return absoluteFolders(process.env.PATH ?? "").filter((entry) => {
		const real = realOrUndefined(entry) ?? root;
		return !isInside(root, real) && absoluteFolders(real).length > 0;
	}).join(path.delimiter);
}
function gitRunner(root, budgetMs, maxBuffer) {
	const real = realOrUndefined(root) ?? root;
	const repository = repositoryRoot(real) ?? real;
	const folders = trustedPath(repository);
	const git = findProgram("git", repository, folders);
	if (git === void 0) return void 0;
	const env = {
		...Object.fromEntries(Object.entries(process.env).filter(([name]) => !CALLER_VARIABLES.test(name))),
		PATH: folders,
		LC_ALL: "C",
		GIT_NO_LAZY_FETCH: "1"
	};
	const deadline = Date.now() + (budgetMs ?? 1e400);
	return (args) => {
		const timeoutMs = Math.min(deadline - Date.now(), 1e4);
		if (timeoutMs <= 0) return {
			status: null,
			stdout: "",
			stderr: ""
		};
		return runProgram(git, [...SAFE, ...args], {
			cwd: root,
			env,
			timeoutMs,
			maxBuffer
		});
	};
}
function unsafeForStatus(git) {
	const hazards = String.raw`^(filter\..*\.(clean|process)|remote\..*\.promisor|.*\.partialclone(filter)?)$`;
	const config = git([..."config --show-scope --get-regexp".split(" "), hazards]);
	if (config.status === 1) return false;
	return config.status === 0 ? /^(?:local|worktree)\t/m.test(config.stdout) : void 0;
}
function snapshotOf(value) {
	if (!isRecord(value)) return void 0;
	const { savedAt, branch, status, more } = value;
	const branchOk = branch === null || typeof branch === "string";
	const statusOk = status === null || isStringList(status);
	return isTime(savedAt) && branchOk && statusOk && isCount(more) ? {
		savedAt,
		branch,
		status,
		more
	} : void 0;
}
function isRecent(snapshot, now) {
	const age = now - Date.parse(snapshot.savedAt);
	return age >= 0 && age <= MAX_AGE_MS;
}
function readSnapshot(projectDir, now) {
	const snapshot = snapshotOf(readJsonState(projectDir, SNAPSHOT_STATE));
	return snapshot !== void 0 && isRecent(snapshot, now) ? snapshot : void 0;
}
function isWorkFile(file) {
	if (file.startsWith("docs/") || file.startsWith(`${BRAND.stateDir}/`)) return false;
	return !NO_WORK.test(file) || STILL_WORK.test(file);
}
function commitsOf(log) {
	return log.split(/^@/m).slice(1).map((text) => {
		const [hash = "", ...changes] = text.split("\n");
		return {
			hash,
			changes: changes.filter((line) => line !== "")
		};
	});
}
function pathsWith(status, { commits }) {
	return commits.flatMap((commit) => commit.changes).filter((line) => line.startsWith(status)).map((line) => line.slice(2));
}
function deletedPaths(since) {
	const paths = new Map();
	for (const file of pathsWith("D", since).filter(({ length }) => length <= 300)) {
		paths.set(file, file);
		let folder = path.posix.dirname(file);
		while (folder.includes("/")) {
			paths.set(folder, file);
			folder = path.posix.dirname(folder);
		}
	}
	return paths;
}
function goneNames(markdown, since) {
	const deleted = deletedPaths(since);
	const spans = [...markdown.matchAll(/`([^`\n]+)`/g)].map(([, span = ""]) => span.replace(/^\.\/|:\d+$|\/$/g, ""));
	const gone = [...new Set(spans)].filter((name) => deleted.has(name) && !existsSync(path.join(since.projectDir, name))).slice(0, 50);
	if (gone.length === 0) return [];
	const files = gone.map((name) => deleted.get(name) ?? name);
	const { status, stdout } = since.git([
		"check-ignore",
		"--",
		...files
	]);
	const ignored = stdout.split("\n");
	return status === 0 || status === 1 ? gone.filter((_, index) => !ignored.includes(files[index] ?? "")) : [];
}
function isBuilt(file) {
	return file.split("/").slice(0, -1).some((folder) => LEFT_OUT_FOLDERS.has(folder));
}
function newFolders(markdown, since) {
	const folders = pathsWith("A", since).filter((file) => isWorkFile(file) && !isBuilt(file)).flatMap((file) => [/^[^/]+(?=\/)/, /^[^/]+\/[^/]+(?=\/)/].flatMap((folder) => folder.exec(file)?.[0] ?? []));
	const asked = [...new Set(folders)].slice(0, 1e3).filter((folder) => !/(?:^|\/)[."]/.test(folder) && !markdown.includes(path.posix.basename(folder)) && existsSync(path.join(since.projectDir, folder))).slice(0, 50);
	if (asked.length === 0) return [];
	const before = since.git([
		"ls-tree",
		"-d",
		"--name-only",
		since.base,
		"--",
		...asked
	]);
	const old = before.stdout.split("\n");
	return before.status === 0 ? asked.filter((folder) => !old.includes(folder)) : [];
}
function shown(words, names, end = "") {
	const [first] = names;
	if (first === void 0) return [];
	return [`${words} ${PLAIN_PATH.test(first) ? `\`${first}\`` : "a path with an unusual name"}${names.length > 1 ? ` and ${String(names.length - 1)} more` : ""}${end}`];
}
function mapProblem({ file, text }, since) {
	const markdown = readableMarkdown(text);
	const parts = [...shown("still names", goneNames(markdown, since), ", now deleted"), ...shown("lacks the new folder", newFolders(markdown, since))];
	if (parts.length === 0) return [];
	const command = mapCommand(since.projectDir);
	return [`${file} ${parts.join(" and ")}${command && `; offer ${command}`}.`];
}
function memoryProblem({ file, text }, since) {
	const next = sectionText(readableMarkdown(text), "Next step") ?? "";
	const check = "; check it against the code.";
	const gone = shown("the Next step names", goneNames(next, since), `, now deleted${check}`);
	const isWork = (line) => isWorkFile(line.slice(2));
	const busy = since.commits.filter(({ changes }) => changes.some(isWork)).length;
	if (gone.length > 0 || busy < MANY_COMMITS) return gone;
	const status = since.git([
		"status",
		"--porcelain",
		"--ignored",
		"--",
		file
	]);
	if (status.status !== 0 || status.stdout !== "") return [];
	return [`at least ${String(busy)} commits changed code since the Next step was saved${check}`];
}
function staleLine(projectDir, map, memory) {
	if (map === void 0 && memory === void 0) return void 0;
	const git = gitRunner(projectDir, 1e3, 4e6);
	if (git === void 0 || unsafeForStatus(git) !== false) return void 0;
	const log = git(LOG.split(" "));
	const commits = log.status === 0 ? commitsOf(log.stdout) : [];
	const since = ({ file }) => {
		const saved = commits.findIndex(({ changes }) => changes.some((line) => line.slice(2) === file));
		const base = commits.at(saved)?.hash ?? "";
		if (saved !== -1) return {
			projectDir,
			git,
			base,
			commits: commits.slice(0, saved)
		};
		const old = git([
			"ls-tree",
			"--name-only",
			base,
			"--",
			file
		]).stdout !== "";
		return {
			projectDir,
			git,
			base,
			commits: old ? commits : []
		};
	};
	const problems = [...map === void 0 ? [] : mapProblem(map, since(map)), ...memory === void 0 ? [] : memoryProblem(memory, since(memory))];
	return problems.length === 0 ? void 0 : `${BRAND.displayName} stale check: ${problems.join(" Also, ")}`;
}
function memoryHeader(memory, read) {
	const where = `${escapeUnprintable(memory.file)}${FOUND_BY[memory.foundBy]}`;
	return `${LABEL} the active feature is ${escapeUnprintable(memory.name)} (${where}). ${read} ${confirmFirst("acting on its Next step")}`;
}
function listed(names) {
	const more = names.length - NAMES_SHOWN;
	const shown = names.slice(0, NAMES_SHOWN).map(escapeUnprintable);
	const last = more > 0 ? `${String(more)} more` : shown.pop() ?? "";
	return shown.length === 0 ? last : `${shown.join(", ")} and ${last}`;
}
function othersLine(names, [branch = "", another]) {
	const [are, their, them] = names.length === 1 ? [
		"is",
		"its",
		"it"
	] : [
		"are",
		"their",
		"them"
	];
	const where = another === void 0 ? `\`${escapeUnprintable(branch)}\`` : "other branches";
	return ` on this branch. ${listed(names)} ${are}, on ${where}: leave ${their} notes alone unless the user asks for ${them}`;
}
function noFeatureLine(inProgress, elsewhere, start) {
	if (inProgress.length === 0 || elsewhere.length > 0) {
		const others = elsewhere.length === 0 ? "" : othersLine(inProgress, elsewhere);
		return `${LABEL} No feature is in progress${others}. Do what the user asks. If the work will clearly take more than one session, offer \`${start} <name>\` once, after your answer.`;
	}
	return `${LABEL} several features say Status: in progress (${listed(inProgress)}). If the user's first message fits one, say which one you take and go on; otherwise ask once.`;
}
function sectionOrNone(markdown, title) {
	const text = sectionText(markdown, title);
	return text === void 0 || text === "" ? "(none recorded)" : text;
}
function decisionsSection(markdown) {
	const text = sectionText(markdown, "Decisions");
	if (text === void 0 || text === "") return [];
	const { items, total } = lastItems(text, DECISIONS_SHOWN);
	if (items.length === 0) return [`## Decisions (never undo without asking)\n${text}`];
	return [`## Decisions (${total > items.length ? `the last ${String(items.length)} of ${String(total)}, ` : ""}never undo without asking)\n${items.join("\n")}`];
}
function memorySections(memory) {
	const markdown = readableMarkdown(memory.text);
	return [
		`## Next step\n${sectionOrNone(markdown, "Next step")}`,
		`## Goal\n${sectionOrNone(markdown, "Goal")}`,
		...decisionsSection(markdown)
	];
}
function leavesOutWhatBinds(memory) {
	const seen = new Set();
	return sections(readableMarkdown(memory.text)).some(({ title, text }) => {
		const known = KNOWN_SECTIONS.find((name) => title.startsWith(name));
		if (known === void 0 || seen.has(known)) return text.split("\n").some((line) => line.trim() !== "" && !PLACEHOLDER.test(line));
		seen.add(known);
		const { items } = lastItems(text, DECISIONS_SHOWN);
		return known === "decisions" && items.length > 0 && items.join("\n") !== text.replace(BLANK_LINES, "\n");
	});
}
function notesText(memory, first, alert, cap) {
	const shown = [
		...first,
		...alert,
		...memorySections(memory)
	];
	const withRead = (read) => [memoryHeader(memory, read), ...shown].join("\n\n");
	const notes = withRead("The rest of that file can wait until you need it.");
	const isCut = !fits(`${notes}${TRUNCATED}`, cap);
	if (isCut && first.length > 0) return notesText(memory, [], alert, cap);
	return isCut || leavesOutWhatBinds(memory) ? withRead("Read that file fully before changing code.") : notes;
}
function snapshotLines(snapshot) {
	const saved = `Saved ${escapeUnprintable(snapshot.savedAt)}`;
	if (snapshot.status === null) return [`${saved}; git could not say the branch or the status.`];
	const branch = snapshot.branch === null ? "no branch" : `branch ${escapeUnprintable(snapshot.branch)}`;
	const total = snapshot.status.length + snapshot.more;
	if (total === 0) return [`${saved} on ${branch}, with nothing uncommitted.`];
	const shown = snapshot.status.slice(0, total < SNAPSHOT_LINES ? void 0 : 18);
	const rest = total - shown.length;
	return [
		`${saved} on ${branch}, with ${String(total)} uncommitted path${total === 1 ? "" : "s"} (git status --short):`,
		...shown.map(escapeUnprintable),
		...rest > 0 ? [`… and ${String(rest)} more`] : []
	];
}
function snapshotSection(snapshot) {
	if (snapshot === void 0) return [];
	return [`## Before compaction (${SNAPSHOT_FILE})\n${snapshotLines(snapshot).join("\n")}`];
}
function architectureMap(projectDir, preset) {
	if (!OVERVIEW_PRESETS.includes(preset)) return void 0;
	const read = readProjectFile(projectDir, ARCHITECTURE, MAX_DOC_BYTES);
	return "text" in read ? {
		file: ARCHITECTURE,
		text: toLf(read.text)
	} : void 0;
}
function emptyMapLine(projectDir, map) {
	const command = NO_PURPOSES.test(map?.text ?? "") && mapCommand(projectDir);
	if (!command || checkedOut(projectDir).isSecond) return [];
	if (readState(projectDir, MAP_OFFERED) !== null) return [];
	if (!writeState(projectDir, MAP_OFFERED, "").written) return [];
	return [`${ARCHITECTURE} has no purposes yet: offer ${command} to fill them.`];
}
function withOverview(said, map, cap) {
	const overview = sectionText(readableMarkdown(map?.text ?? ""), "Overview") ?? "";
	if (overview === "") return said;
	const shown = overview.replace(DRAWING, "").trim();
	const whole = `${said}\n\n## Architecture overview (${ARCHITECTURE})\n${shown}`;
	if (shown !== "" && fits(whole, cap)) return whole;
	const where = `${said}\n\n${ARCHITECTURE} has an overview of the project: read it when the task needs it.`;
	return fits(where, cap) ? where : said;
}
function contextText(projectDir, compact, preset, first) {
	const found = activeFeature(projectDir);
	const memory = "memory" in found ? found.memory : void 0;
	const map = architectureMap(projectDir, preset);
	const alert = !compact && wantsAlerts(projectDir) ? [staleLine(projectDir, map, memory) ?? [], first.length > 0 ? [] : emptyMapLine(projectDir, map)].flat() : [];
	const snapshot = compact ? snapshotSection(readSnapshot(projectDir, Date.now())) : [];
	if (!("memory" in found)) return [
		noFeatureLine(found.inProgress, found.elsewhere ?? [], skillCommand(projectDir, SLASH.start)),
		...first,
		...alert,
		...snapshot
	].join("\n\n");
	const cap = SESSION_START_CAPS[preset];
	return withOverview([notesText(found.memory, first, alert, cap), ...snapshot].join("\n\n"), map, cap);
}
function presetOf(projectDir) {
	const preset = configPreset(projectDir);
	return isPreset(preset) ? preset : FALLBACK_PRESET;
}
function wantsAlerts(projectDir) {
	const read = readModuleOptions(projectDir, "feature-memory");
	return !("values" in read) || read.values.staleAlerts !== false;
}
function answer(input, context) {
	if (stringField(input.payload, "agent_id") !== void 0) return noAnswer();
	const preset = presetOf(context.projectDir);
	const compact = stringField(input.payload, "source") === "compact";
	const prepared = prepareLocalState(context.projectDir);
	const first = prepared.written && prepared.isNew && !compact ? firstSessionLines(context.projectDir, process.env) : [];
	const answered = additionalContext("SessionStart", escapeUnprintableKeepingLines(contextText(context.projectDir, compact, preset, first)), SESSION_START_CAPS[preset]);
	return prepared.written ? answered : {
		...answered,
		note: `session-start: ${slashed(prepared.problem)}`
	};
}
var SLASH, FORMER_SLASH, MAX_CONFIG_BYTES, PRIVATE_FOLDER, PRIVATE_FILE, IGNORE_ALL, IGNORE_FILE, MAX_STATE_BYTES, STATE_NAME, CREATE_FLAGS, readSmall, GIT_FOLDER, BRANCH, MAX_BYTES, POINTER_STATE, POINTER_FILE, FEATURES, FEATURE_NAME, IN_PROGRESS, STATUS_BYTES, MAX_SCANNED_FOLDERS, ABSENT, memoryOf, RULES, DECISIONS, DECISION, isOn, isNewcomer, HEADING, FENCE, CLOSING_HASHES, LIST_ITEM, SHIM, SAFE, CALLER_VARIABLES, SNAPSHOT_STATE, SNAPSHOT_FILE, MAX_AGE_MS, isTime, isCount, LEFT_OUT_FOLDERS, NO_WORK, STILL_WORK, LOG, MANY_COMMITS, PLAIN_PATH, mapCommand, SESSION_START_CAPS, OVERVIEW_PRESETS, FALLBACK_PRESET, LABEL, DECISIONS_SHOWN, KNOWN_SECTIONS, BLANK_LINES, PLACEHOLDER, SNAPSHOT_LINES, NAMES_SHOWN, ARCHITECTURE, DRAWING, NO_PURPOSES, MAP_OFFERED, MAX_DOC_BYTES, FOUND_BY, fits, isPreset, SAMPLE_MEMORY, MEMORY_FILES, SNAPSHOT, sessionStart;
var init_session_start = __esmMin((() => {
	init_brand();
	init_text();
	init_io();
	init_project();
	SLASH = {
		start: "start",
		save: "save",
		decide: "decide",
		map: "map",
		fix: "fix"
	};
	FORMER_SLASH = new Map([
		["new-feature", SLASH.start],
		["handoff", SLASH.save],
		["adr", SLASH.decide],
		["update-map", SLASH.map],
		["doctor-fix", SLASH.fix]
	]);
	MAX_CONFIG_BYTES = 256e3;
	PRIVATE_FOLDER = 448;
	PRIVATE_FILE = 384;
	IGNORE_ALL = "*\n";
	IGNORE_FILE = ".gitignore";
	MAX_STATE_BYTES = 1e6;
	STATE_NAME = /^(?!\.{1,2}(?:\/|$))[\w.-]+(?:\/(?!\.{1,2}(?:\/|$))[\w.-]+)*$/;
	CREATE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW;
	readSmall = (file) => withRetry(() => readRegularFile(file, MAX_STATE_BYTES));
	GIT_FOLDER = /^gitdir: (?![\\/]{2}|\s)(.+[\\/]worktrees[\\/][^\\/\r\n]+)\s*$/;
	BRANCH = /^ref: refs\/heads\/([^.\s]\S*)/;
	MAX_BYTES = 1024;
	POINTER_STATE = "active-feature";
	POINTER_FILE = `${BRAND.stateDir}/local/${POINTER_STATE}`;
	FEATURES = "docs/features";
	FEATURE_NAME = /^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\.)[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
	IN_PROGRESS = /^status:[ \t]*in progress\b(?:[^\n]*?[|\n]\s*branch:[ \t]*`?([^\s|`<]{0,99}[^\s|`<,;:.])(?=[,;:.]*(?:[\s|`]|$)))?/im;
	STATUS_BYTES = 4096;
	MAX_SCANNED_FOLDERS = 200;
	ABSENT = new Set(["ENOENT", "ENOTDIR"]);
	memoryOf = (name) => `${FEATURES}/${name}/MEMORY.md`;
	RULES = "AGENTS.md";
	DECISIONS = "docs/adr";
	DECISION = /^(?!0000-template\.)\d.*\.md$/;
	isOn = (value = "") => !/^(?:0|false)?$/.test(value);
	isNewcomer = (projectDir, env) => !isOn(env.CI) && !isOn(env.CLAUDE_CODE_REMOTE) && !checkedOut(projectDir).isSecond;
	HEADING = /^(#{1,6})[ \t]+([\s\S]*)$/;
	FENCE = /^ {0,3}(`{3,}|~{3,})([\s\S]*)$/;
	CLOSING_HASHES = /(?:^|[ \t])#+$/;
	LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])[ \t]/;
	SHIM = /\.(?:cmd|bat)$/i;
	SAFE = "--no-optional-locks -c core.fsmonitor=false".split(" ");
	CALLER_VARIABLES = /^(?:GIT_(?!CEILING_DIRECTORIES$)|PATH$)/i;
	SNAPSHOT_STATE = "snapshots/latest.json";
	SNAPSHOT_FILE = `${BRAND.stateDir}/local/${SNAPSHOT_STATE}`;
	MAX_AGE_MS = 9e5;
	isTime = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
	isCount = (value) => typeof value === "number" && Number.isInteger(value) && value >= 0;
	LEFT_OUT_FOLDERS = new Set("node_modules .yarn bower_components jspm_packages vendor dist build out coverage target .venv venv __pycache__ .next .turbo .cache".split(" "));
	NO_WORK = /\.(?:md|mdx|markdown|rst|adoc|txt|csv|log|pdf|png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|mp3|wav|ogg|m4a|mp4|mov|webm|woff2?|ttf|otf|eot|zip|tar|t?gz|bz2|xz|7z|rar)$|(?:^|\/)(?:licen[cs]e|copying|notice|authors)$/i;
	STILL_WORK = /(?:^|\/)(?:_*(?:tests?|spec|fixtures?|testdata)_*\/|(?:(?:[\w-]+[-_])?(?:requirements|constraints)[\w.-]*|requirements\/[^/]+|CMakeLists)\.txt$)/i;
	LOG = "log --first-parent --max-count=300 --format=tformat:@%H --name-status --no-renames --relative --no-show-signature --no-color";
	MANY_COMMITS = 20;
	PLAIN_PATH = /^[\w.@+/-]{1,60}$/;
	mapCommand = (projectDir) => skillCommand(projectDir, SLASH.map, BRAND, "");
	SESSION_START_CAPS = {
		small: 1200,
		medium: 3e3,
		full: 4e3
	};
	OVERVIEW_PRESETS = ["medium", "full"];
	FALLBACK_PRESET = "small";
	LABEL = `${BRAND.displayName} feature memory:`;
	DECISIONS_SHOWN = 5;
	KNOWN_SECTIONS = [
		"next step",
		"goal",
		"decisions",
		"done"
	];
	BLANK_LINES = /\n\s*\n/g;
	PLACEHOLDER = /^(?:- )?(?:\.{3}|<[^<>]*>)$/;
	SNAPSHOT_LINES = 20;
	NAMES_SHOWN = 5;
	ARCHITECTURE = "docs/architecture.md";
	DRAWING = /^ {0,3}(```|~~~)[`~]*[ \t]*mermaid\b[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|$(?![\s\S]))\n*/gm;
	NO_PURPOSES = /^\| Path +\| Purpose[ |\n-]+(?:\| `[^`\n]*`[ |]+\n){2,}(?!\| [^…])/m;
	MAP_OFFERED = "map-offered";
	MAX_DOC_BYTES = 1e6;
	FOUND_BY = {
		pointer: "",
		branch: ", whose notes name this branch",
		scan: ", the only feature in progress"
	};
	fits = (text, cap) => escapeUnprintableKeepingLines(text).length <= cap;
	isPreset = (name) => name !== void 0 && Object.hasOwn(SESSION_START_CAPS, name);
	SAMPLE_MEMORY = `# Feature: self-test

Status: in progress

## Goal

Know it.

## Decisions

- 2026-10-17: Use a temp folder.

## Next step

Run the self-test.
`;
	MEMORY_FILES = {
		[POINTER_FILE]: "self-test\n",
		"docs/features/self-test/MEMORY.md": SAMPLE_MEMORY
	};
	SNAPSHOT = {
		savedAt: new Date().toISOString(),
		branch: "main",
		status: [" M src/a.ts"],
		more: 0
	};
	sessionStart = {
		answer,
		samples: [
			{
				name: "no active feature",
				payload: { source: "startup" },
				expect: "context"
			},
			{
				name: "a resumed session",
				payload: { source: "resume" },
				expect: "context",
				files: MEMORY_FILES
			},
			{
				name: "after compaction",
				payload: { source: "compact" },
				expect: "context",
				files: {
					...MEMORY_FILES,
					[SNAPSHOT_FILE]: JSON.stringify(SNAPSHOT)
				}
			},
			{
				name: "a map without git",
				payload: { source: "startup" },
				expect: "context",
				files: {
					...MEMORY_FILES,
					[configFile()]: "{\"preset\":\"full\"}",
					[ARCHITECTURE]: "`src/gone/`\n"
				}
			}
		]
	};
}));
process.exitCode = await launch("session-start", open, async () => (await Promise.resolve().then(() => (init_session_start(), session_start_exports))).sessionStart);
export {};
