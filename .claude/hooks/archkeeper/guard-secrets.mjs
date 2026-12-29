import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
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
function escapeUnprintable(text) {
	return text.replace(UNPRINTABLE_CHARACTER, unicodeEscape);
}
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
var UNPRINTABLE, UNPRINTABLE_CHARACTER, unicodeEscape;
var init_text = __esmMin((() => {
	UNPRINTABLE = String.raw`\p{Cc}\p{Cf}\u2028\u2029`;
	UNPRINTABLE_CHARACTER = new RegExp(`[${UNPRINTABLE}]`, "gu");
	unicodeEscape = (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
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
function respond(answer, streams) {
	if (answer.kind === "refuse") {
		streams.stderr(`${answer.message}\n`);
		return 2;
	}
	if (answer.note !== void 0) streams.stderr(`${answer.note}\n`);
	if (answer.output !== void 0) streams.stdout(JSON.stringify(answer.output));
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
//#endregion
//#region src/hooks/runtime/project.ts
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
//#region src/core/secrets.ts
function bitsPerCharacter(value) {
	const counts = /* @__PURE__ */ new Map();
	for (const character of value) counts.set(character, (counts.get(character) ?? 0) + 1);
	let bits = 0;
	for (const count of counts.values()) bits -= count / value.length * Math.log2(count / value.length);
	return bits;
}
function looksRandom(value) {
	if (!/[A-Za-z]/.test(value) || !/\d/.test(value) || PLACEHOLDER_WORD.test(value)) return false;
	return HEX.test(value) ? value.length >= 32 && bitsPerCharacter(value) >= 3 : value.length >= 20 && bitsPerCharacter(value) >= 3.5;
}
function hasAssignedSecret(line) {
	for (const [, name = "", value = ""] of line.matchAll(ASSIGNMENT)) if (SECRET_NAME.test(name) && looksRandom(value)) return true;
	return false;
}
function secretKinds(line) {
	const kinds = SECRET_PATTERNS.filter(({ pattern }) => pattern.test(line)).map(({ name }) => name);
	return hasAssignedSecret(line) ? [...kinds, ASSIGNED_SECRET] : kinds;
}
var SECRET_PATTERNS, ASSIGNED_SECRET, ASSIGNMENT, SECRET_NAME, PLACEHOLDER_WORD, HEX;
var init_secrets = __esmMin((() => {
	SECRET_PATTERNS = [
		{
			name: "AWS access key",
			pattern: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/
		},
		{
			name: "AWS secret key",
			pattern: /aws_secret_access_key\s*[=:]\s*['"]?[A-Za-z0-9/+=]{40}/i
		},
		{
			name: "GitHub token",
			pattern: /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})/
		},
		{
			name: "Anthropic API key",
			pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/
		},
		{
			name: "OpenAI API key",
			pattern: /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/
		},
		{
			name: "Slack token",
			pattern: /\b(xox[abprs]-[A-Za-z0-9-]{10,}|xapp-\d-[A-Za-z0-9-]{10,})/
		},
		{
			name: "Slack webhook",
			pattern: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]{20,}/
		},
		{
			name: "Stripe secret",
			pattern: /\b([sr]k_live_[0-9a-zA-Z]{24,}|whsec_[A-Za-z0-9]{24,})/
		},
		{
			name: "Google API key",
			pattern: /\bAIza[0-9A-Za-z_-]{35}/
		},
		{
			name: "npm token",
			pattern: /\bnpm_[A-Za-z0-9]{36}|_authToken\s*=\s*[^\s$]{8,}/
		},
		{
			name: "private key",
			pattern: /-----BEGIN ([A-Z]+ )*PRIVATE KEY( BLOCK)?-----/
		},
		{
			name: "JWT",
			pattern: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/
		},
		{
			name: "credentialed URL",
			pattern: /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]{0,31}:\/\/[^\s:/@]+:(?![$<{]|(password|pass|secret|changeme)@)[^\s@/]{3,}@/i
		}
	];
	ASSIGNED_SECRET = "high-entropy value assigned to a key, secret, token or password";
	ASSIGNMENT = /(?<![\w-])([A-Za-z_][\w-]*)["']?\s*(?::=|[=:])\s*["']?([A-Za-z0-9+/=_-]+)/g;
	SECRET_NAME = /[A-Za-z0-9][_-](?:KEY|SECRET|TOKEN)$|PASSWORD$/i;
	PLACEHOLDER_WORD = /example|sample|placeholder|dummy|fake|test|your|change|replace|redacted|insert|here|xxxx/i;
	HEX = /^[0-9a-f]+$/i;
}));
//#endregion
//#region src/hooks/runtime/env-files.ts
function isEnvFileName(name) {
	return ENV_FILE.test(name) && !ENV_TEMPLATE.test(name);
}
var ENV_FILE, ENV_TEMPLATE;
var init_env_files = __esmMin((() => {
	ENV_FILE = /^\.env(?:rc)?(?![a-z0-9_-])/i;
	ENV_TEMPLATE = /^\.env\.(?:example|sample|template)$/i;
}));
//#endregion
//#region src/hooks/runtime/guard-files.ts
function matchAt(tail, guard, same) {
	const { segments, folder } = guard;
	const shared = Math.min(tail.length, segments.length);
	if (!tail.slice(0, shared).every((segment, index) => same(segment, segments[index] ?? ""))) return null;
	if (tail.length < segments.length) return "holds";
	return folder || tail.length === segments.length ? "inside" : null;
}
function guardFileMatch(segments, same = equal) {
	let found = null;
	for (let start = 0; start < segments.length; start += 1) {
		const tail = segments.slice(start);
		for (const guard of GUARD_FILES) {
			const match = matchAt(tail, guard, same);
			if (match === "inside") return match;
			found ??= match;
		}
	}
	return found;
}
var GUARD_FILES, equal;
var init_guard_files = __esmMin((() => {
	init_brand();
	GUARD_FILES = [
		{
			segments: [".claude", "hooks"],
			folder: true
		},
		{
			segments: [".claude", "settings.json"],
			folder: false
		},
		{
			segments: [".claude", "settings.local.json"],
			folder: false
		},
		{
			segments: [...BRAND.stateDir.toLowerCase().split("/"), "config.json"],
			folder: false
		}
	];
	equal = (actual, protectedSegment) => actual === protectedSegment;
}));
//#endregion
//#region src/hooks/runtime/secrets/target.ts
function locate(target, baseDir) {
	if (typeof target !== "string" || target === "") return {
		file: "",
		cause: "the call names no file"
	};
	const file = path.resolve(baseDir, target);
	try {
		return {
			file,
			real: lstatSync(file, { throwIfNoEntry: false }) !== void 0 ? realpathSync.native(file) : null
		};
	} catch {
		return {
			file,
			cause: "its path could not be resolved"
		};
	}
}
function readTarget(location) {
	if ("cause" in location) return location;
	if (location.real === null) return { text: "" };
	try {
		const stats = lstatSync(location.real);
		if (!stats.isFile()) return { cause: "it is not a regular file" };
		if (stats.size > 1e6) return { cause: "it is over 1 MB" };
		const text = readRegularFile(location.real, MAX_CHECKED_SIZE);
		return text === null ? { cause: "it changed while being read" } : { text };
	} catch {
		return { cause: "it could not be read" };
	}
}
var MAX_CHECKED_SIZE;
var init_target = __esmMin((() => {
	init_project();
	MAX_CHECKED_SIZE = 1e6;
}));
//#endregion
//#region src/hooks/runtime/secrets/edits.ts
function writtenText(toolInput) {
	const edits = Array.isArray(toolInput.edits) ? toolInput.edits : [];
	return [
		toolInput.content,
		toolInput.new_string,
		toolInput.new_source,
		...edits.map((edit) => isRecord(edit) ? edit.new_string : void 0)
	].filter((value) => typeof value === "string").join("\n");
}
function editsOf(toolInput) {
	if (Array.isArray(toolInput.edits)) return toolInput.edits;
	return typeof toolInput.old_string === "string" || typeof toolInput.new_string === "string" ? [toolInput] : null;
}
function applyEdit(text, edit) {
	if (!isRecord(edit) || typeof edit.old_string !== "string" || typeof edit.new_string !== "string") return { cause: "an edit has no old_string or new_string" };
	if (edit.replace_all !== void 0 && typeof edit.replace_all !== "boolean") return { cause: "replace_all is not true or false" };
	const search = edit.old_string.replaceAll("\r\n", "\n");
	const replacement = edit.new_string.replaceAll("\r\n", "\n");
	if (search === "") return text === "" ? { text: replacement } : { cause: "an old_string is empty" };
	if (!text.includes(search)) return { cause: "an old_string is not in the file" };
	if (edit.replace_all === true) return { text: text.split(search).join(replacement) };
	return { text: text.replace(search, () => replacement) };
}
function oldLength(edit) {
	return isRecord(edit) && typeof edit.old_string === "string" ? edit.old_string.length : 0;
}
function editedText(text, edits) {
	let result = { text };
	let work = 0;
	for (const edit of edits) {
		if (!("text" in result)) return result;
		work += result.text.length + oldLength(edit);
		if (work > MAX_REPLAY_WORK) return { cause: "its edits are too many to replay in time" };
		result = applyEdit(result.text, edit);
		if ("text" in result && result.text.length > 1e6) return { cause: "the edited file would be over 1 MB" };
	}
	return result;
}
var MAX_REPLAY_WORK;
var init_edits = __esmMin((() => {
	init_text();
	init_target();
	MAX_REPLAY_WORK = 5e7;
}));
//#endregion
//#region src/hooks/runtime/secrets/guard.ts
var guard_exports = /* @__PURE__ */ __exportAll({ guardSecrets: () => guardSecrets });
function shown(file, projectDir) {
	const relative = path.relative(projectDir, file);
	return escapeUnprintable(slashed(relative !== "" && isInside(projectDir, file) ? relative : file));
}
function judgeMarkedLines(lines, location, file) {
	const marked = lines.filter((line) => hasPragma(line) && hasSecret(line));
	if (marked.length === 0) return null;
	const found = readTarget(location);
	if ("cause" in found) return ask(`could not check the marked line in ${file} because ${found.cause}. Confirm with the user.`);
	const onDisk = new Set(linesOf(found.text));
	return marked.every((line) => onDisk.has(line)) ? null : newPragma(file);
}
function judgeEdits(location, edits, file) {
	const found = readTarget(location);
	const before = "text" in found ? found.text.replaceAll("\r\n", "\n") : "";
	const after = "text" in found ? editedText(before, edits) : found;
	if ("cause" in after) return ask(`could not check this edit of ${file} because ${after.cause}. Confirm with the user.`);
	const original = new Set(linesOf(before));
	const added = linesOf(after.text).filter((line) => !original.has(line) && hasSecret(line));
	if (added.length === 0) return null;
	if (added.some(hasPragma)) return newPragma(file);
	return ask(`this edit leaves a new line in ${file} with a possible ${kindsIn(added)}. Confirm with the user.`);
}
function inToolFolder(location, projectDir) {
	const real = "real" in location ? location.real : null;
	return [[projectDir, location.file], [realOrUndefined(projectDir), real]].some(([root, name]) => {
		if (root === void 0 || name === null) return false;
		const first = slashed(path.relative(root, name)).toLowerCase().split("/")[0] ?? "";
		return TOOL_FOLDERS.includes(first);
	});
}
function judgeHookFiles(location, file, projectDir) {
	if (isGuardFile(location)) return ask(`${file} keeps the guards running or holds their options. Confirm with the user before changing it.`);
	if (!inToolFolder(location, projectDir)) return null;
	return ask(`${file} is in a folder the format-on-edit and stop-check hooks run tools from. Confirm with the user before changing it.`);
}
function judgeWrite(toolInput, location, file) {
	const text = writtenText(toolInput);
	if (text.length > 1e6) return ask(`the text written to ${file} is over 1 MB. Confirm with the user.`);
	const lines = linesOf(text);
	const unmarked = lines.filter((line) => !hasPragma(line));
	if (unmarked.some(hasSecret)) return permission("deny", `possible ${kindsIn(unmarked)} in the text written to ${file}. Use an env var instead.`);
	const edits = editsOf(toolInput);
	return edits === null ? judgeMarkedLines(lines, location, file) : judgeEdits(location, edits, file);
}
function judge(input, context) {
	if (input.problem !== void 0) return ask(`could not check this write because ${input.problem}. Confirm with the user.`);
	const toolInput = isRecord(input.payload.tool_input) ? input.payload.tool_input : {};
	const cwd = stringField(input.payload, "cwd");
	const baseDir = cwd !== void 0 && path.isAbsolute(cwd) ? cwd : context.projectDir;
	const location = locate(toolInput.file_path ?? toolInput.notebook_path, baseDir);
	if ("cause" in location) return ask(`could not check this write because ${location.cause}. Confirm with the user.`);
	const name = envName(location);
	if (name !== void 0) return ask(`${escapeUnprintable(name)} holds secrets. Confirm with the user before editing it.`);
	const file = shown(location.file, context.projectDir);
	return judgeWrite(toolInput, location, file) ?? judgeHookFiles(location, file, context.projectDir);
}
function answer(input, context) {
	return judge(input, context) ?? noAnswer();
}
var PRAGMAS, PRAGMA, hasPragma, hasSecret, kindsIn, linesOf, ask, newPragma, namesOf, envName, isGuardFile, TOOL_FOLDERS, write, TOKEN, SAMPLES, guardSecrets;
var init_guard = __esmMin((() => {
	init_brand();
	init_secrets();
	init_text();
	init_env_files();
	init_guard_files();
	init_io();
	init_project();
	init_edits();
	init_target();
	PRAGMAS = [BRAND.markerPrefix, ...BRAND.legacySlugs].map((prefix) => `${prefix}:allow-secret`);
	PRAGMA = PRAGMAS[0] ?? "";
	hasPragma = (line) => PRAGMAS.some((pragma) => line.includes(pragma));
	hasSecret = (line) => secretKinds(line).length > 0;
	kindsIn = (lines) => [...new Set(lines.flatMap(secretKinds))].join(", ");
	linesOf = (text) => text.split("\n").map((line) => line.replace(/\r$/, ""));
	ask = (reason) => permission("ask", reason);
	newPragma = (file) => ask(`a new line in ${file} marks a likely secret with ${PRAGMA}. Confirm with the user that it is a fixture.`);
	namesOf = (location) => [location.file, "real" in location ? location.real : null].filter((name) => name !== null && name !== "");
	envName = (location) => namesOf(location).map((name) => path.basename(name)).find(isEnvFileName);
	isGuardFile = (location) => namesOf(location).some((name) => guardFileMatch(slashed(name).toLowerCase().split("/")) === "inside");
	TOOL_FOLDERS = ["node_modules", ".venv"];
	write = (file_path, content) => ({
		tool_name: "Write",
		tool_input: {
			file_path,
			content
		}
	});
	TOKEN = `ghp_${"a".repeat(36)}`;
	SAMPLES = [
		{
			name: "ordinary code",
			payload: write("self-test/a.ts", "export const answer = 42;\n"),
			expect: "allow"
		},
		{
			name: "a likely secret",
			payload: write("self-test/a.ts", `const token = '${TOKEN}';\n`),
			expect: "deny"
		},
		{
			name: "a new marked line",
			payload: write("self-test/a.ts", `'${TOKEN}'; // ${PRAGMA}\n`),
			expect: "ask"
		},
		{
			name: "a .env file",
			payload: write("self-test/.env.local", "KEY=value\n"),
			expect: "ask"
		},
		{
			name: "an env template",
			payload: write("self-test/.env.example", "KEY=\n"),
			expect: "allow"
		},
		{
			name: "an edit of a folder",
			payload: {
				tool_name: "Edit",
				tool_input: {
					file_path: ".",
					old_string: "a",
					new_string: "b"
				}
			},
			expect: "ask"
		},
		{
			name: "a call that names no file",
			payload: { tool_name: "Write" },
			expect: "ask"
		}
	];
	guardSecrets = {
		answer,
		samples: SAMPLES
	};
}));
//#endregion
//#region src/hooks/guard-secrets.ts
process.exitCode = await launch("guard-secrets", async () => (await Promise.resolve().then(() => (init_guard(), guard_exports))).guardSecrets);
//#endregion
export {};
