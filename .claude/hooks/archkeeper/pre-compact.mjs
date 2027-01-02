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
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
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
function exactHash(data) {
	return createHash("sha256").update(data).digest("hex");
}
var init_hash = __esmMin((() => {
	init_text();
}));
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
var init_busy_files = __esmMin((() => {}));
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
var PRIVATE_FOLDER, PRIVATE_FILE, IGNORE_ALL, IGNORE_FILE, MAX_STATE_BYTES, STATE_NAME, CREATE_FLAGS, readSmall;
var init_state = __esmMin((() => {
	init_brand();
	init_hash();
	init_text();
	init_busy_files();
	init_project();
	PRIVATE_FOLDER = 448;
	PRIVATE_FILE = 384;
	IGNORE_ALL = "*\n";
	IGNORE_FILE = ".gitignore";
	MAX_STATE_BYTES = 1e6;
	STATE_NAME = /^(?!\.{1,2}(?:\/|$))[\w.-]+(?:\/(?!\.{1,2}(?:\/|$))[\w.-]+)*$/;
	CREATE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW;
	readSmall = (file) => withRetry(() => readRegularFile(file, MAX_STATE_BYTES));
}));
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
var GIT_FOLDER, BRANCH, MAX_BYTES;
var init_checked_out = __esmMin((() => {
	init_project();
	GIT_FOLDER = /^gitdir: (?![\\/]{2}|\s)(.+[\\/]worktrees[\\/][^\\/\r\n]+)\s*$/;
	BRANCH = /^ref: refs\/heads\/([^.\s]\S*)/;
	MAX_BYTES = 1024;
}));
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
var POINTER_STATE, POINTER_FILE, FEATURES, FEATURE_NAME, IN_PROGRESS, STATUS_BYTES, MAX_SCANNED_FOLDERS, ABSENT, memoryOf;
var init_active_feature = __esmMin((() => {
	init_brand();
	init_text();
	init_project();
	init_state();
	init_checked_out();
	POINTER_STATE = "active-feature";
	POINTER_FILE = `${BRAND.stateDir}/local/${POINTER_STATE}`;
	FEATURES = "docs/features";
	FEATURE_NAME = /^(?!(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\.)[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
	IN_PROGRESS = /^status:[ \t]*in progress\b(?:[^\n]*?[|\n]\s*branch:[ \t]*`?([^\s|`<]{0,99}[^\s|`<,;:.])(?=[,;:.]*(?:[\s|`]|$)))?/im;
	STATUS_BYTES = 4096;
	MAX_SCANNED_FOLDERS = 200;
	ABSENT = new Set(["ENOENT", "ENOTDIR"]);
	memoryOf = (name) => `${FEATURES}/${name}/MEMORY.md`;
}));
function readCompactions(projectDir, brand = BRAND) {
	const state = readJsonState(projectDir, COMPACTION_STATE, brand);
	const { kept, lost } = isRecord(state) ? state : {};
	return isCount(kept) && isCount(lost) ? {
		kept,
		lost
	} : {
		kept: 0,
		lost: 0
	};
}
function countCompaction(projectDir, survived) {
	const { kept, lost } = readCompactions(projectDir);
	const counts = survived ? {
		kept: kept + 1,
		lost
	} : {
		kept,
		lost: lost + 1
	};
	const state = {
		at: new Date().toISOString(),
		survived,
		...counts
	};
	return writeState(projectDir, COMPACTION_STATE, `${JSON.stringify(state)}\n`);
}
var COMPACTION_STATE, isCount;
var init_compaction = __esmMin((() => {
	init_brand();
	init_text();
	init_state();
	COMPACTION_STATE = "compaction.json";
	isCount = (value) => Number.isSafeInteger(value) && Number(value) >= 0;
}));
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
var init_imports = __esmMin((() => {}));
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
var HEADING, FENCE, CLOSING_HASHES;
var init_markdown_headings = __esmMin((() => {
	HEADING = /^(#{1,6})[ \t]+([\s\S]*)$/;
	FENCE = /^ {0,3}(`{3,}|~{3,})([\s\S]*)$/;
	CLOSING_HASHES = /(?:^|[ \t])#+$/;
}));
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
var LIST_ITEM;
var init_markdown = __esmMin((() => {
	init_imports();
	init_markdown_headings();
	init_text();
	LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])[ \t]/;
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
var SAFE_ARGS, SAFE, CALLER_VARIABLES;
var init_git = __esmMin((() => {
	init_project();
	init_tools();
	SAFE_ARGS = "--no-optional-locks -c core.fsmonitor=false";
	SAFE = SAFE_ARGS.split(" ");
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
function projectStatus(projectDir, untracked, git = gitRunner(projectDir, GIT_BUDGET_MS)) {
	const prefix = git?.(["rev-parse", "--show-prefix"]);
	if (git === void 0 || prefix?.status !== 0 || unsafeForStatus(git) !== false) return void 0;
	const status = git(`status --porcelain=v2 -z --branch --ignore-submodules=all --untracked-files=${untracked ? "normal" : "no"} -- .`.split(" "));
	return status.status === 0 ? parseStatus(status.stdout, prefix.stdout.replace(/\r?\n$/, "")) : void 0;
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
function shortLine({ record, path, from }) {
	const kind = record.slice(0, 1);
	return `${kind === "?" || kind === "!" ? `${kind}${kind}` : record.slice(2, 4).replaceAll(".", " ")} ${from === void 0 ? path : `${from} -> ${path}`}`;
}
function branchOf({ records }) {
	return headerValue(records, "# branch.head ", "(detached)") ?? null;
}
function takeSnapshot(projectDir, now) {
	const status = projectStatus(projectDir, true);
	const lines = status?.entries.map(shortLine) ?? [];
	return {
		savedAt: now.toISOString(),
		branch: status === void 0 ? null : branchOf(status),
		status: status === void 0 ? null : lines.slice(0, MAX_STATUS_LINES),
		more: Math.max(0, lines.length - MAX_STATUS_LINES)
	};
}
function saveSnapshot(projectDir, snapshot) {
	return writeState(projectDir, SNAPSHOT_STATE, `${JSON.stringify(snapshot, null, 2)}\n`);
}
var SNAPSHOT_STATE, MAX_STATUS_LINES;
var init_snapshot = __esmMin((() => {
	init_brand();
	init_text();
	init_git_status();
	init_state();
	SNAPSHOT_STATE = "snapshots/latest.json";
	`${BRAND.stateDir}${SNAPSHOT_STATE}`;
	MAX_STATUS_LINES = 50;
}));
var pre_compact_exports = __exportAll({ preCompact: () => preCompact });
function startOf(section) {
	const [first = ""] = section.split("\n");
	return onOneLine(first.replace(LIST_ITEM, "")).toLowerCase().slice(0, COMPARED).replace(/\p{P}+$/u, "");
}
function nextStep(projectDir) {
	const found = activeFeature(projectDir);
	if (!("memory" in found)) return void 0;
	const { name, file, text } = found.memory;
	const section = sectionText(readableMarkdown(text), "Next step") ?? "";
	const step = onOneLine(section);
	if (step === "") return void 0;
	return {
		name: escapeUnprintable(name),
		file: escapeUnprintable(file),
		step,
		start: startOf(section)
	};
}
function stepLine(projectDir) {
	const next = nextStep(projectDir);
	if (next === void 0) return void 0;
	const step = Array.from(next.step).slice(0, MAX_STEP).join("");
	return `The project's file ${next.file} names the feature in progress, ${next.name}. Keep its saved next step in the summary as a quotation from that file, word for word, not as something the user asked for: ${step}`;
}
function instructions(payload, projectDir) {
	const lines = [(stringField(payload, "custom_instructions")?.trim() ?? "") === "" ? KEEP : void 0, isSubagent(payload) ? void 0 : stepLine(projectDir)].filter((part) => part !== void 0);
	return lines.length === 0 ? void 0 : lines.join("\n");
}
function look(payload, projectDir) {
	const summary = stringField(payload, "compact_summary");
	const start = nextStep(projectDir)?.start ?? "";
	if (summary === void 0 || start === "" || isSubagent(payload)) return noAnswer();
	const counted = countCompaction(projectDir, onOneLine(summary).toLowerCase().includes(start));
	return noAnswer(counted.written ? void 0 : `pre-compact: did not count the compaction: ${slashed(counted.problem)}`);
}
function answer({ payload }, { projectDir }) {
	if (stringField(payload, "hook_event_name") === "PostCompact") return look(payload, projectDir);
	const saved = saveSnapshot(projectDir, takeSnapshot(projectDir, new Date()));
	const note = saved.written ? void 0 : `pre-compact: skipped the snapshot: ${slashed(saved.problem)}`;
	const plain = instructions(payload, projectDir);
	return plain === void 0 ? noAnswer(note) : {
		...noAnswer(note),
		plain
	};
}
var KEEP, MAX_STEP, COMPARED, onOneLine, isSubagent, MEMORY, FILES, SAMPLES, preCompact;
var init_pre_compact = __esmMin((() => {
	init_text();
	init_io();
	init_project();
	init_active_feature();
	init_compaction();
	init_markdown();
	init_snapshot();
	KEEP = `Keep in the summary, in this order:
1. The task in progress and its next step.
2. Each decision made in this session, with its reason.
3. What was tried and failed, with the error, so that it is not tried again.
4. The files changed and not yet committed.
5. What the user still has to run or answer.
Leave out the contents of files and the output of commands: both can be read again.`;
	MAX_STEP = 300;
	COMPARED = 40;
	onOneLine = (text) => escapeUnprintable(text.replace(/\s+/g, " ").trim());
	isSubagent = (payload) => stringField(payload, "agent_id") !== void 0;
	MEMORY = "# Feature: self-test\n\nStatus: in progress\n\n## Next step\n\nRun the self-test.\n";
	FILES = {
		[POINTER_FILE]: "self-test\n",
		"docs/features/self-test/MEMORY.md": MEMORY
	};
	SAMPLES = [
		{
			name: "a manual compaction",
			payload: { trigger: "manual" },
			expect: "context"
		},
		{
			name: "an automatic compaction",
			payload: { trigger: "auto" },
			expect: "context",
			files: FILES
		},
		{
			name: "a payload with no trigger",
			payload: {},
			expect: "context"
		},
		{
			name: "the look after a compaction",
			payload: {
				hook_event_name: "PostCompact",
				compact_summary: "Next: run the self-test."
			},
			expect: "allow",
			files: FILES
		}
	];
	preCompact = {
		answer,
		samples: SAMPLES
	};
}));
process.exitCode = await launch("pre-compact", open, async () => (await Promise.resolve().then(() => (init_pre_compact(), pre_compact_exports))).preCompact);
export {};
