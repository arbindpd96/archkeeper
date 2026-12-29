import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
//#region \0rolldown/runtime.js
var __defProp = Object.defineProperty;
var __esmMin = (fn, res, err) => () => {
	if (err) throw err[0];
	try {
		return fn && (res = fn(fn = 0)), res;
	} catch (e) {
		throw err = [e], e;
	}
};
var __exportAll = (all, no_symbols) => {
	let target = {};
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!no_symbols) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return target;
};
//#endregion
//#region src/core/brand.ts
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
		sidecarSuffix: `.${SLUG}-new`,
		disclaimer: "Independent community project; not affiliated with, endorsed by, or sponsored by Anthropic. Claude and Claude Code are trademarks of Anthropic, PBC.",
		legacySlugs: Object.freeze([])
	});
}));
//#endregion
//#region src/core/text.ts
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
function toLf(text) {
	return text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
}
var UNPRINTABLE, UNPRINTABLE_CHARACTER, unicodeEscape, BYTE_ORDER_MARK;
var init_text = __esmMin((() => {
	UNPRINTABLE = String.raw`\p{Cc}\p{Cf}\u2028\u2029`;
	UNPRINTABLE_CHARACTER = new RegExp(`[${UNPRINTABLE}]`, "gu");
	unicodeEscape = (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
	BYTE_ORDER_MARK = String.fromCodePoint(65279);
}));
//#endregion
//#region src/hooks/runtime/io.ts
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
function withNote(answer, note) {
	return answer.kind === "done" ? {
		...answer,
		note
	} : answer;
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
function cutAt(text, cap) {
	const end = Math.max(0, cap);
	const last = text.charCodeAt(end - 1);
	return text.slice(0, last >= 55296 && last <= 56319 ? end - 1 : end);
}
function additionalContext(event, text, cap) {
	const marked = cap >= 13 ? `${cutAt(text, cap - 13)}${TRUNCATED}` : cutAt(text, cap);
	return {
		kind: "done",
		output: { hookSpecificOutput: {
			hookEventName: event,
			additionalContext: text.length <= cap ? text : marked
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
//#endregion
//#region src/hooks/runtime/project.ts
function projectDirOf(env, cwd) {
	const named = env.CLAUDE_PROJECT_DIR;
	return named === void 0 || named === "" ? cwd : named;
}
function slashed(file) {
	return file.replaceAll("\\", "/");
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
var optional, NO_FOLLOW, NON_BLOCKING, SAFE_READ;
var init_project = __esmMin((() => {
	optional = constants;
	NO_FOLLOW = optional.O_NOFOLLOW ?? 0;
	NON_BLOCKING = optional.O_NONBLOCK ?? 0;
	SAFE_READ = constants.O_RDONLY | NO_FOLLOW | NON_BLOCKING;
}));
//#endregion
//#region src/hooks/runtime/launch.ts
init_brand();
init_io();
init_text();
init_project();
const FAILURE_POLICY = {
	"format-on-edit": "open",
	"guard-bash": "ask",
	"guard-secrets": "ask",
	"memory-stop": "open",
	"pre-compact": "open",
	"session-start": "open",
	"stop-check": "open"
};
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
	const specific = isRecord(output.hookSpecificOutput) ? output.hookSpecificOutput : {};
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
	return withNote(permission("ask", `${name} could not check this call, so it asks. Confirm with the user.`), note);
}
async function launch(name, load, io = processIo(), policies = FAILURE_POLICY) {
	const policy = policies[name] ?? "ask";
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
//#endregion
//#region src/hooks/runtime/options.ts
function configFile(brand = BRAND) {
	return `${brand.stateDir}/config.json`;
}
function readConfig(projectDir, brand) {
	const read = readProjectFile(projectDir, configFile(brand), MAX_CONFIG_BYTES);
	if (!("text" in read)) return read;
	try {
		return { config: JSON.parse(withoutByteOrderMark(read.text)) };
	} catch {
		return { problem: "it is not valid JSON" };
	}
}
function configPreset(projectDir, brand = BRAND) {
	const read = readConfig(projectDir, brand);
	const preset = "config" in read && isRecord(read.config) ? read.config.preset : void 0;
	return typeof preset === "string" ? preset : void 0;
}
var MAX_CONFIG_BYTES, withoutByteOrderMark;
var init_options = __esmMin((() => {
	init_brand();
	init_text();
	init_project();
	MAX_CONFIG_BYTES = 256e3;
	withoutByteOrderMark = (text) => text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
}));
//#endregion
//#region src/hooks/runtime/state.ts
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
	const stats = lstatSync(ignore, { throwIfNoEntry: false });
	if (stats !== void 0 && !stats.isFile()) refused(ignore, "is not a regular file");
	if ((stats === void 0 ? null : readRegularFile(ignore, MAX_STATE_BYTES))?.replaceAll("\r", "").trim() === "*") return;
	if (!create) refused(ignore, "does not ignore everything");
	writeExclusively(ignore, IGNORE_ALL, rootReal);
}
function localFolder(projectDir, brand, create) {
	const rootReal = realpathSync.native(projectDir);
	const local = path.join(projectDir, brand.stateDir, "local");
	ensureRealFolder(path.dirname(local), rootReal, create);
	ensureRealFolder(local, rootReal, create);
	ensureIgnoreAll(local, rootReal, create);
	return {
		local,
		rootReal
	};
}
function stateFile(projectDir, name, brand, create) {
	if (!STATE_NAME.test(name) || name === IGNORE_FILE) refused(name, "is not a plain relative state name");
	const { local, rootReal } = localFolder(projectDir, brand, create);
	const parts = name.split("/");
	let folder = local;
	for (const part of parts.slice(0, -1)) {
		folder = path.join(folder, part);
		ensureRealFolder(folder, rootReal, create);
	}
	const file = path.join(folder, parts.at(-1) ?? "");
	const stats = lstatSync(file, { throwIfNoEntry: false });
	if (stats !== void 0 && !stats.isFile()) refused(file, "is not a regular file");
	return {
		file,
		rootReal
	};
}
function prepareLocalState(projectDir, brand = BRAND) {
	try {
		localFolder(projectDir, brand, true);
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
		return readRegularFile(stateFile(projectDir, name, brand, false).file, MAX_STATE_BYTES);
	} catch {
		return null;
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
//#endregion
//#region src/hooks/runtime/memory/active-feature.ts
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
	ABSENT = /* @__PURE__ */ new Set(["ENOENT", "ENOTDIR"]);
}));
//#endregion
//#region src/core/imports.ts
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
//#endregion
//#region src/core/markdown-headings.ts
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
//#endregion
//#region src/hooks/runtime/memory/markdown.ts
function readableMarkdown(text) {
	return withoutComments(toLf(text));
}
function sectionText(markdown, title) {
	const lines = markdown.split("\n");
	const headings = markdownHeadings(lines);
	const wanted = title.toLowerCase();
	const at = headings.findIndex((heading) => heading.level === 2 && heading.title.toLowerCase().startsWith(wanted));
	const start = headings[at];
	if (start === void 0) return void 0;
	const next = headings.slice(at + 1).find((heading) => heading.level <= 2);
	return lines.slice(start.line + 1, next?.line).join("\n").trim();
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
var LIST_ITEM;
var init_markdown = __esmMin((() => {
	init_imports();
	init_markdown_headings();
	init_text();
	LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])[ \t]/;
}));
//#endregion
//#region src/hooks/runtime/tools.ts
var init_tools = __esmMin((() => {
	init_project();
}));
var init_git = __esmMin((() => {
	init_project();
	init_tools();
	"--no-optional-locks -c core.fsmonitor=false".split(" ");
	String.raw`^(filter\..*\.(clean|process)|extensions\.partialclone|remote\..*\.(promisor|partialclonefilter))$`;
}));
//#endregion
//#region src/hooks/runtime/git-status.ts
var init_git_status = __esmMin((() => {
	init_git();
}));
//#endregion
//#region src/hooks/runtime/memory/snapshot.ts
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
	const text = readState(projectDir, SNAPSHOT_STATE);
	if (text === null) return void 0;
	try {
		const snapshot = snapshotOf(JSON.parse(text));
		return snapshot !== void 0 && isRecent(snapshot, now) ? snapshot : void 0;
	} catch {
		return;
	}
}
var SNAPSHOT_STATE, SNAPSHOT_FILE, MAX_AGE_MS, isTime, isCount;
var init_snapshot = __esmMin((() => {
	init_brand();
	init_text();
	init_git_status();
	init_state();
	SNAPSHOT_STATE = "snapshots/latest.json";
	SNAPSHOT_FILE = `${BRAND.stateDir}/local/${SNAPSHOT_STATE}`;
	MAX_AGE_MS = 9e5;
	isTime = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
	isCount = (value) => typeof value === "number" && Number.isInteger(value) && value >= 0;
}));
//#endregion
//#region src/hooks/runtime/memory/session-start.ts
var session_start_exports = /* @__PURE__ */ __exportAll({
	OVERVIEW_PRESETS: () => OVERVIEW_PRESETS,
	SESSION_START_CAPS: () => SESSION_START_CAPS,
	sessionStart: () => sessionStart
});
function memoryHeader(memory) {
	const found = memory.foundBy === "pointer" ? "" : ", the only feature in progress, not chosen on this machine";
	const where = `${escapeUnprintable(memory.file)}${found}`;
	return `${LABEL} the active feature is ${escapeUnprintable(memory.name)} (${where}). Read that file fully before changing code. ${confirmFirst("acting on its Next step")}`;
}
function askLine(inProgress) {
	const ask = "Ask the user which feature this session is for, and offer /new-feature <name>";
	if (inProgress.length === 0) return `${LABEL} no feature is active. ${ask} to start one.`;
	const more = inProgress.length > NAMES_SHOWN ? ` and ${String(inProgress.length - NAMES_SHOWN)} more` : "";
	const names = `${inProgress.slice(0, NAMES_SHOWN).map(escapeUnprintable).join(", ")}${more}`;
	return `${LABEL} no feature is active, since several say Status: in progress (${names}). ${ask} to resume or start one.`;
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
function overviewSection(projectDir) {
	const read = readProjectFile(projectDir, ARCHITECTURE, MAX_DOC_BYTES);
	const overview = "text" in read ? sectionText(readableMarkdown(read.text), "Overview") : void 0;
	return overview === void 0 || overview === "" ? [] : [`## Architecture overview (${ARCHITECTURE})\n${overview}`];
}
function contextText(projectDir, compact, preset) {
	const found = activeFeature(projectDir);
	const snapshot = compact ? snapshotSection(readSnapshot(projectDir, Date.now())) : [];
	if (!("memory" in found)) return [askLine(found.inProgress), ...snapshot].join("\n\n");
	const overview = OVERVIEW_PRESETS.includes(preset) ? overviewSection(projectDir) : [];
	return [
		memoryHeader(found.memory),
		...memorySections(found.memory),
		...snapshot,
		...overview
	].join("\n\n");
}
function presetOf(projectDir) {
	const preset = configPreset(projectDir);
	return isPreset(preset) ? preset : FALLBACK_PRESET;
}
function answer(input, context) {
	const preset = presetOf(context.projectDir);
	const compact = stringField(input.payload, "source") === "compact";
	const prepared = prepareLocalState(context.projectDir);
	const answered = additionalContext("SessionStart", escapeUnprintableKeepingLines(contextText(context.projectDir, compact, preset)), SESSION_START_CAPS[preset]);
	return prepared.written ? answered : withNote(answered, `session-start: ${slashed(prepared.problem)}`);
}
var SESSION_START_CAPS, OVERVIEW_PRESETS, FALLBACK_PRESET, LABEL, DECISIONS_SHOWN, SNAPSHOT_LINES, NAMES_SHOWN, ARCHITECTURE, MAX_DOC_BYTES, isPreset, SAMPLE_MEMORY, MEMORY_FILES, SNAPSHOT, SAMPLES, sessionStart;
var init_session_start = __esmMin((() => {
	init_brand();
	init_text();
	init_io();
	init_options();
	init_project();
	init_state();
	init_active_feature();
	init_markdown();
	init_snapshot();
	SESSION_START_CAPS = {
		small: 1200,
		medium: 3e3,
		full: 4e3
	};
	OVERVIEW_PRESETS = ["medium", "full"];
	FALLBACK_PRESET = "small";
	LABEL = `${BRAND.displayName} feature memory:`;
	DECISIONS_SHOWN = 5;
	SNAPSHOT_LINES = 20;
	NAMES_SHOWN = 5;
	ARCHITECTURE = "docs/architecture.md";
	MAX_DOC_BYTES = 1e6;
	isPreset = (name) => name !== void 0 && Object.hasOwn(SESSION_START_CAPS, name);
	SAMPLE_MEMORY = [
		"# Feature: self-test",
		"",
		"Status: in progress | Branch: main",
		"",
		"## Goal",
		"",
		"The session starts knowing this feature.",
		"",
		"## Decisions (never undo without asking)",
		"",
		"- 2026-10-17: Run the samples in a temp folder. Why: they must never touch the project.",
		"",
		"## Next step",
		"",
		"Run the self-test.",
		""
	].join("\n");
	MEMORY_FILES = {
		[POINTER_FILE]: "self-test\n",
		"docs/features/self-test/MEMORY.md": SAMPLE_MEMORY
	};
	SNAPSHOT = {
		savedAt: (/* @__PURE__ */ new Date()).toISOString(),
		branch: "main",
		status: [" M src/a.ts"],
		more: 0
	};
	SAMPLES = [
		{
			name: "a session with no active feature",
			payload: { source: "startup" },
			expect: "context"
		},
		{
			name: "a resumed session of the feature the pointer names",
			payload: { source: "resume" },
			expect: "context",
			files: MEMORY_FILES
		},
		{
			name: "the first turn after compaction",
			payload: { source: "compact" },
			expect: "context",
			files: {
				...MEMORY_FILES,
				[SNAPSHOT_FILE]: JSON.stringify(SNAPSHOT)
			}
		},
		{
			name: "a payload with no source",
			payload: {},
			expect: "context"
		}
	];
	sessionStart = {
		answer,
		samples: SAMPLES
	};
}));
//#endregion
//#region src/hooks/session-start.ts
process.exitCode = await launch("session-start", async () => (await Promise.resolve().then(() => (init_session_start(), session_start_exports))).sessionStart);
//#endregion
export {};
