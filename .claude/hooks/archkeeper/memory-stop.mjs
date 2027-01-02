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
		displayName: SLUG,
		pluginName: SLUG,
		stateDir: `.${SLUG}`,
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
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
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
function stopHookActive(payload) {
	const active = payload.stop_hook_active;
	return active !== void 0 && active !== false;
}
function noAnswer(note) {
	return {
		kind: "done",
		note
	};
}
function permission(decision, reason) {
	return {
		kind: "done",
		output: { hookSpecificOutput: {
			hookEventName: "PreToolUse",
			permissionDecision: decision,
			permissionDecisionReason: `${BRAND.displayName} guard: ${reason}`
		} }
	};
}
function block(reason) {
	return {
		kind: "done",
		output: {
			decision: "block",
			reason
		}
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
var unread;
var init_io = __esmMin((() => {
	init_brand();
	init_text();
	unread = (problem) => ({
		payload: {},
		problem
	});
}));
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
	const descriptor = openSync(file, SAFE_READ);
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
var NO_FOLLOW, NON_BLOCKING, SAFE_READ;
var init_project = __esmMin((() => {
	NO_FOLLOW = constants.O_NOFOLLOW ?? 0;
	NON_BLOCKING = constants.O_NONBLOCK ?? 0;
	SAFE_READ = constants.O_RDONLY | NO_FOLLOW | NON_BLOCKING;
}));
init_brand();
init_io();
init_text();
init_project();
function homeFolder() {
	try {
		return homedir();
	} catch {
		return "";
	}
}
function tempProject() {
	const projectDir = mkdtempSync(path.join(tmpdir(), `${BRAND.npmName}-self-test-`));
	const remove = () => {
		try {
			rmSync(projectDir, {
				recursive: true,
				force: true
			});
		} catch {
			process.stderr.write(`could not remove the self-test folder ${slashed(projectDir)}\n`);
		}
	};
	return {
		context: {
			projectDir,
			home: homeFolder()
		},
		remove
	};
}
function processIo() {
	return {
		argv: process.argv.slice(2),
		input: readInput,
		context: () => ({
			projectDir: projectDirOf(process.env, process.cwd()),
			home: homeFolder()
		}),
		sampleRun: tempProject,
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
function sampleOutcome(hook, sample, io) {
	const run = io.sampleRun();
	try {
		writeSampleFiles(run.context.projectDir, sample.files ?? {});
		return outcomeOf(hook.answer({ payload: sample.payload }, run.context));
	} finally {
		run.remove();
	}
}
function selfTest(name, hook, io) {
	const failures = hook.samples.flatMap((sample) => {
		const got = sampleOutcome(hook, sample, io);
		return got === sample.expect ? [] : [`${name}: ${sample.name}: expected ${sample.expect}, got ${got}`];
	});
	for (const failure of failures) io.streams.stdout(`FAIL ${failure}\n`);
	const passed = hook.samples.length - failures.length;
	io.streams.stdout(`${name}: ${String(passed)} of ${String(hook.samples.length)} samples passed\n`);
	return failures.length === 0 && hook.samples.length > 0 ? 0 : 1;
}
function failure(name, policy, error) {
	const note = `${name}: could not do its job (${error instanceof Error ? error.name : typeof error})`;
	if (policy === "open") return noAnswer(note);
	return {
		...permission("ask", `${name} could not check this call, so it asks. Confirm with the user.`),
		note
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
function exactHash(data) {
	return createHash("sha256").update(data).digest("hex");
}
var init_hash = __esmMin((() => {
	init_text();
}));
function formerName(name) {
	return [...FORMER_SLASH].find(([, now]) => now === name)?.[0];
}
var SLASH, FORMER_SLASH;
var init_slash_names = __esmMin((() => {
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
}));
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
var SHIM;
var init_tools = __esmMin((() => {
	init_project();
	SHIM = /\.(?:cmd|bat)$/i;
}));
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
var SAFE, CALLER_VARIABLES;
var init_git = __esmMin((() => {
	init_project();
	init_tools();
	SAFE = "--no-optional-locks -c core.fsmonitor=false".split(" ");
	CALLER_VARIABLES = /^(?:GIT_(?!CEILING_DIRECTORIES$)|PATH$)/i;
}));
function headerValue(records, header, none) {
	const value = records.find((record) => record.startsWith(header))?.slice(header.length);
	return value === none ? void 0 : value;
}
function pathAfter(record, fields) {
	const words = record.split(" ");
	return words.length > fields ? words.slice(fields).join(" ") : void 0;
}
function entryOf(record, from, prefix) {
	const fields = FIELDS_BEFORE_PATH[record.slice(0, 1)];
	const file = fields === void 0 || record.slice(1, 2) !== " " ? void 0 : pathAfter(record, fields);
	if (file === void 0) return void 0;
	const inProject = (name) => name.startsWith(prefix) ? name.slice(prefix.length) : name;
	return {
		record,
		path: inProject(file),
		from: from === void 0 ? from : inProject(from)
	};
}
function entriesOf(records, prefix) {
	const entries = [];
	for (let index = 0; index < records.length; index += 1) {
		const record = records[index] ?? "";
		const from = record.startsWith("2 ") ? records[index + 1] : void 0;
		if (from !== void 0) index += 1;
		const entry = entryOf(record, from, prefix);
		if (entry !== void 0) entries.push(entry);
	}
	return entries;
}
function parseStatus(stdout, prefix) {
	const records = stdout.split("\0");
	return {
		head: headerValue(records, "# branch.oid ", "(initial)"),
		entries: entriesOf(records, prefix),
		records
	};
}
function projectStatus(projectDir, untracked) {
	const git = gitRunner(projectDir, GIT_BUDGET_MS);
	const prefix = git?.(["rev-parse", "--show-prefix"]);
	if (git === void 0 || prefix?.status !== 0 || unsafeForStatus(git) !== false) return void 0;
	const status = git(`status --porcelain=v2 -z --branch --ignore-submodules=all --untracked-files=${untracked ? "normal" : "no"} -- .`.split(" "));
	return status.status === 0 ? parseStatus(status.stdout, prefix.stdout.replace(/\r?\n$/, "")) : void 0;
}
function changedFiles(status, isWork) {
	return status.entries.map((entry) => entry.path).filter(isWork).sort();
}
var GIT_BUDGET_MS, FIELDS_BEFORE_PATH;
var init_git_status = __esmMin((() => {
	init_git();
	GIT_BUDGET_MS = 3e3;
	FIELDS_BEFORE_PATH = {
		"1": 8,
		"2": 9,
		u: 10,
		"?": 1,
		"!": 1
	};
}));
function refused(folder, problem) {
	throw new Error(`${folder} ${problem}`);
}
function ensureRealFolder(folder, rootReal, create) {
	const stats = lstatSync(folder, { throwIfNoEntry: false });
	if (stats === void 0) {
		if (!create) refused(folder, "does not exist");
		mkdirSync(folder, { mode: PRIVATE_FOLDER });
		return;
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
		renameSync(temp, file);
	} catch (error) {
		rmSync(temp, { force: true });
		throw error;
	}
}
function ensureIgnoreAll(local, rootReal, create) {
	const ignore = path.join(local, IGNORE_FILE);
	if ((hasFile(ignore) ? readRegularFile(ignore, MAX_STATE_BYTES) : null)?.replaceAll("\r", "").trim() === "*") return;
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
function writeState(projectDir, name, content, brand = BRAND) {
	try {
		const [file, rootReal] = stateFile(projectDir, name, brand, true);
		writeExclusively(file, content, rootReal);
		return { written: true };
	} catch (error) {
		return {
			written: false,
			problem: error instanceof Error ? error.message : String(error)
		};
	}
}
function readState(projectDir, name, brand = BRAND) {
	try {
		return readRegularFile(stateFile(projectDir, name, brand, false)[0], MAX_STATE_BYTES);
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
var PRIVATE_FOLDER, PRIVATE_FILE, IGNORE_ALL, IGNORE_FILE, MAX_STATE_BYTES, STATE_NAME, CREATE_FLAGS;
var init_state = __esmMin((() => {
	init_brand();
	init_project();
	PRIVATE_FOLDER = 448;
	PRIVATE_FILE = 384;
	IGNORE_ALL = "*\n";
	IGNORE_FILE = ".gitignore";
	MAX_STATE_BYTES = 1e6;
	STATE_NAME = /^(?!\.{1,2}(?:\/|$))[\w.-]+(?:\/(?!\.{1,2}(?:\/|$))[\w.-]+)*$/;
	CREATE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW;
}));
function isWorkFile(file) {
	return !file.startsWith("docs/") && !file.startsWith(`${BRAND.stateDir}/`) && !DOC_FILE.test(file);
}
function isFeatureWork(file) {
	return isWorkFile(file) && !KIT_FILE.test(file) && !file.endsWith(BRAND.sidecarSuffix);
}
var DOC_FILE, KIT_FILE;
var init_work_files = __esmMin((() => {
	init_brand();
	DOC_FILE = /\.(?:md|mdx|markdown|rst|adoc)$/i;
	KIT_FILE = /^\.(?:(?:claude|agents)(?:\/|$)|(?:git(?:ignore|attributes)|prettierignore)$)/;
}));
var MEMORY_ASKED;
var init_change_set = __esmMin((() => {
	init_hash();
	init_git_status();
	init_state();
	init_work_files();
	MEMORY_ASKED = "memory-stop.json";
}));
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
var MAX_CONFIG_BYTES;
var init_options = __esmMin((() => {
	init_brand();
	init_text();
	init_project();
	MAX_CONFIG_BYTES = 256e3;
}));
function isKits(lock, name) {
	return new RegExp(`"\\.claude/skills/${name}/SKILL\\.md":\\s*\\{[^{}]*"(?:base|pending)":\\s*"`).test(lock);
}
function skillCommand(projectDir, skill, brand = BRAND, none = `/${skill}`) {
	const config = readConfig(projectDir, brand);
	if ("config" in config && isRecord(config.config) && config.config.skills === "plugin") return `/${brand.pluginName}:${skill}`;
	const read = readProjectFile(projectDir, `${brand.stateDir}/lock.json`, MAX_LOCK_BYTES);
	if (!("text" in read)) return `/${skill}`;
	const name = [skill, formerName(skill)].find((one) => one !== void 0 && isKits(read.text, one));
	return name === void 0 ? none : `/${name}`;
}
var MAX_LOCK_BYTES;
var init_skill_command = __esmMin((() => {
	init_brand();
	init_slash_names();
	init_text();
	init_project();
	init_options();
	MAX_LOCK_BYTES = 1e6;
}));
function confirmFirst(action) {
	return `Unless the user chose or confirmed this feature in this session, confirm it with them before ${action}.`;
}
function memoryInProgress(projectDir, name, foundBy) {
	const file = `${FEATURES}/${name}/MEMORY.md`;
	const read = readProjectFile(projectDir, file, MAX_MEMORY_BYTES);
	if (!("text" in read)) return void 0;
	const text = toLf(read.text);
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
	const root = path.join(projectDir, ...FEATURES.split("/"));
	if (!isRealFolder(root) || !isRealFolder(path.join(root, name))) return void 0;
	return memoryInProgress(projectDir, name, "pointer");
}
function featureFolders(projectDir) {
	const root = path.join(projectDir, ...FEATURES.split("/"));
	if (!isRealFolder(root)) return [];
	return unlessAbsent(() => readdirSync(root), []).filter((name) => FEATURE_NAME.test(name)).sort(compareText).slice(0, MAX_SCANNED_FOLDERS).filter((name) => isRealFolder(path.join(root, name)));
}
function saysInProgress(projectDir, name) {
	const read = readProjectFile(projectDir, `${FEATURES}/${name}/MEMORY.md`, STATUS_BYTES, true);
	return "text" in read && IN_PROGRESS.test(read.text);
}
function activeFeature(projectDir) {
	const pointed = pointedFeature(projectDir);
	if (pointed !== void 0) return { memory: pointed };
	const inProgress = featureFolders(projectDir).filter((name) => saysInProgress(projectDir, name));
	const [only] = inProgress;
	if (inProgress.length !== 1 || only === void 0) return { inProgress };
	const memory = memoryInProgress(projectDir, only, "scan");
	return memory === void 0 ? { inProgress: [] } : { memory };
}
var POINTER_STATE, POINTER_FILE, FEATURES, FEATURE_NAME, IN_PROGRESS, MAX_MEMORY_BYTES, STATUS_BYTES, MAX_SCANNED_FOLDERS, ABSENT;
var init_active_feature = __esmMin((() => {
	init_brand();
	init_text();
	init_project();
	init_state();
	POINTER_STATE = "active-feature";
	POINTER_FILE = `${BRAND.stateDir}/local/${POINTER_STATE}`;
	FEATURES = "docs/features";
	FEATURE_NAME = /^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\.)[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
	IN_PROGRESS = /^status:[ \t]*in progress\b/im;
	MAX_MEMORY_BYTES = 1e6;
	STATUS_BYTES = 4096;
	MAX_SCANNED_FOLDERS = 200;
	ABSENT = new Set(["ENOENT", "ENOTDIR"]);
}));
var memory_stop_exports = __exportAll({ memoryStop: () => memoryStop });
function modifiedAt(projectDir, file) {
	try {
		return lstatSync(path.join(projectDir, ...file.split("/")), { throwIfNoEntry: false })?.mtimeMs;
	} catch {
		return;
	}
}
function unsavedWork(projectDir, memory) {
	const savedAt = modifiedAt(projectDir, memory.file);
	const status = savedAt === void 0 ? void 0 : projectStatus(projectDir, false);
	if (savedAt === void 0 || status === void 0) return void 0;
	const work = changedFiles(status, isFeatureWork);
	const files = work.filter((file) => (modifiedAt(projectDir, file) ?? 0) > savedAt);
	if (files.length === 0) return void 0;
	return {
		changeSet: exactHash([
			status.head ?? "",
			memory.file,
			...work
		].join("\0")),
		files
	};
}
function askedBefore(projectDir, changeSet) {
	const state = readJsonState(projectDir, MEMORY_ASKED);
	return isRecord(state) && state.askedFor === changeSet;
}
function reason(projectDir, memory, files) {
	const more = files.length > NAMES_SHOWN ? ` and ${String(files.length - NAMES_SHOWN)} more` : "";
	const changed = `${files.slice(0, NAMES_SHOWN).map(escapeUnprintable).join(", ")}${more}`;
	const command = skillCommand(projectDir, SLASH.save, BRAND, "");
	const ask = `${command === "" ? "Record" : `Run ${command} to record`} Done and Next step there, or tell the user why this needs no memory update.`;
	const file = escapeUnprintable(memory.file);
	return `${BRAND.displayName} feature memory: ${changed} changed after ${file} was last saved. ${ask} ${confirmFirst("editing that file")}`;
}
function answer(input, context) {
	if (input.problem !== void 0) return noAnswer(`memory-stop: ${input.problem}, so it let Claude stop`);
	if (stopHookActive(input.payload)) return noAnswer();
	const found = activeFeature(context.projectDir);
	if (!("memory" in found)) return noAnswer();
	const unsaved = unsavedWork(context.projectDir, found.memory);
	if (unsaved === void 0 || askedBefore(context.projectDir, unsaved.changeSet)) return noAnswer();
	const asked = `${JSON.stringify({ askedFor: unsaved.changeSet })}\n`;
	const saved = writeState(context.projectDir, MEMORY_ASKED, asked);
	if (!saved.written) return noAnswer(`memory-stop: let Claude stop, since it could not record asking: ${slashed(saved.problem)}`);
	return block(reason(context.projectDir, found.memory, unsaved.files));
}
var NAMES_SHOWN, MEMORY, FEATURE, SAMPLES, memoryStop;
var init_memory_stop = __esmMin((() => {
	init_brand();
	init_hash();
	init_slash_names();
	init_text();
	init_change_set();
	init_git_status();
	init_io();
	init_project();
	init_state();
	init_skill_command();
	init_work_files();
	init_active_feature();
	NAMES_SHOWN = 3;
	MEMORY = "# Feature: self-test\n\nStatus: in progress | Branch: main\n\n## Next step\n\nRun the self-test.\n";
	FEATURE = {
		[POINTER_FILE]: "self-test\n",
		"docs/features/self-test/MEMORY.md": MEMORY,
		"a.ts": "x\n"
	};
	SAMPLES = [
		{
			name: "a stop while a Stop hook already keeps Claude working",
			payload: { stop_hook_active: true },
			expect: "allow",
			files: FEATURE
		},
		{
			name: "a stop with no active feature",
			payload: { stop_hook_active: false },
			expect: "allow"
		},
		{
			name: "a stop outside a git repository",
			payload: { stop_hook_active: false },
			expect: "allow",
			files: FEATURE
		}
	];
	memoryStop = {
		answer,
		samples: SAMPLES
	};
}));
process.exitCode = await launch("memory-stop", "open", async () => (await Promise.resolve().then(() => (init_memory_stop(), memory_stop_exports))).memoryStop);
export {};
