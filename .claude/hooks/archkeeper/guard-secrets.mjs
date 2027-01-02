/* eslint max-lines: [2, 1] */
/* eslint-disable */
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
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
var NO_FOLLOW, NON_BLOCKING;
var init_project = __esmMin((() => {
	NO_FOLLOW = constants.O_NOFOLLOW ?? 0;
	NON_BLOCKING = constants.O_NONBLOCK ?? 0;
}));
init_brand();
init_io();
init_text();
init_project();
const ask$1 = (name) => permission("ask", `${name} could not check this call, so it asks. Confirm with the user.`);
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
function bitsPerCharacter(value) {
	const counts = new Map();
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
	for (const [, name = "", value = "", call = ""] of line.matchAll(ASSIGNMENT)) if ((SECRET_NAME.test(name) || isCamelCaseSecret(name, value, call)) && looksRandom(value)) return true;
	return false;
}
function secretKinds(line) {
	const kinds = SECRET_PATTERNS.filter(([, pattern]) => pattern.test(line)).map(([name]) => name);
	return hasAssignedSecret(line) ? [...kinds, ASSIGNED_SECRET] : kinds;
}
var SECRET_PATTERNS, ASSIGNED_SECRET, ASSIGNMENT, SECRET_NAME, CAMEL_CASE_SECRET_NAME, WORDS, PLACEHOLDER_WORD, HEX, isCamelCaseSecret;
var init_secrets = __esmMin((() => {
	SECRET_PATTERNS = [
		["AWS access key", /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
		["AWS secret key", /aws_secret_access_key\s*[=:]\s*['"]?[A-Za-z0-9/+=]{40}/i],
		["GitHub token", /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})/],
		["Anthropic API key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
		["OpenAI API key", /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/],
		["Slack token", /\b(xox[abprs]-[A-Za-z0-9-]{10,}|xapp-\d-[A-Za-z0-9-]{10,})/],
		["Slack webhook", /^[^]*https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]{20,}/],
		["Stripe secret", /\b([sr]k_live_[0-9a-zA-Z]{24,}|whsec_[A-Za-z0-9]{24,})/],
		["Google API key", /\bAIza[0-9A-Za-z_-]{35}/],
		["npm token", /\bnpm_[A-Za-z0-9]{36}|_authToken\s*=\s*[^\s$]{8,}/],
		["private key", /-----BEGIN ([A-Z]+ )*PRIVATE KEY( BLOCK)?-----/],
		["JWT", /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
		["credentialed URL", /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]{0,31}:\/\/[^\s:/@]+:(?![$<{]|(password|pass|secret|changeme)@)[^\s@/]{3,}@/i]
	];
	ASSIGNED_SECRET = "high-entropy value assigned to a key, secret, token or password";
	ASSIGNMENT = /(?<![\w-])([A-Za-z_][\w-]*)["']?\s*(?::=|[=:])\s*["']?([A-Za-z0-9+/=_-]+)(\(?)/g;
	SECRET_NAME = /[A-Za-z0-9][_-](?:KEY|SECRET|TOKEN)$|PASSWORD$/i;
	CAMEL_CASE_SECRET_NAME = /[a-z\d](?:(?<!ublic)Key|Secret|Token)$/;
	WORDS = /^[/_-]*(?:[A-Za-z]+\d{0,2}|\d{1,4})(?:[/_-]+(?:[A-Za-z]+\d{0,2}|\d{1,4}))+[/_-]*$/;
	PLACEHOLDER_WORD = /example|sample|placeholder|dummy|fake|test|your|change|replace|redacted|insert|here|xxxx/i;
	HEX = /^[0-9a-f]+$/i;
	isCamelCaseSecret = (name, value, call) => CAMEL_CASE_SECRET_NAME.test(name) && call === "" && !WORDS.test(value);
}));
function isEnvFileName(name) {
	return ENV_FILE.test(name) && !ENV_TEMPLATE.test(name);
}
var ENV_FILE, ENV_TEMPLATE;
var init_env_files = __esmMin((() => {
	ENV_FILE = /^\.env(?:rc)?(?![a-z0-9_-])/i;
	ENV_TEMPLATE = /^\.env\.(?:example|sample|template)$/i;
}));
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
var guardFile, GUARD_FILES, equal;
var init_guard_files = __esmMin((() => {
	init_brand();
	guardFile = (file, folder = false) => ({
		segments: file.split("/"),
		folder
	});
	GUARD_FILES = [
		guardFile(".claude/hooks", true),
		guardFile(".claude/settings.json"),
		guardFile(".claude/settings.local.json"),
		guardFile(`${BRAND.stateDir.toLowerCase()}/config.json`)
	];
	equal = (actual, protectedSegment) => actual === protectedSegment;
}));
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
function matchedWith(search, borders, matched, next) {
	let length = matched;
	while (length > 0 && search.charCodeAt(length) !== next) length = borders[length - 1] ?? 0;
	return search.charCodeAt(length) === next ? length + 1 : length;
}
function bordersOf(search) {
	const borders = new Uint32Array(search.length);
	for (let at = 1; at < search.length; at += 1) borders[at] = matchedWith(search, borders, borders[at - 1] ?? 0, search.charCodeAt(at));
	return borders;
}
function partsAround(text, search, isAll) {
	if (search.length > text.length) return [text];
	const borders = bordersOf(search);
	const parts = [];
	let from = 0;
	let matched = 0;
	for (let at = 0; at < text.length && (isAll || parts.length === 0); at += 1) {
		matched = matchedWith(search, borders, matched, text.charCodeAt(at));
		if (matched < search.length) continue;
		parts.push(text.slice(from, at + 1 - matched));
		from = at + 1;
		matched = 0;
	}
	return [...parts, text.slice(from)];
}
function folded(text) {
	return text.replace(/\\u([\da-f]{4})/gi, (_, code) => String.fromCharCode(Number.parseInt(code, 16))).replace(/[‘’]/g, "'").replace(/[“”]/g, "\"");
}
function foldedEdit(edit) {
	if (!isRecord(edit) || typeof edit.old_string !== "string" || typeof edit.new_string !== "string") return edit;
	return {
		...edit,
		old_string: folded(edit.old_string),
		new_string: folded(edit.new_string)
	};
}
function applyEdit(text, edit, skipsMissing) {
	if (!isRecord(edit) || typeof edit.old_string !== "string" || typeof edit.new_string !== "string") return { cause: "an edit has no old_string or new_string" };
	if (edit.replace_all !== void 0 && typeof edit.replace_all !== "boolean") return { cause: "replace_all is not true or false" };
	const search = edit.old_string.replaceAll("\r\n", "\n");
	const replacement = edit.new_string.replaceAll("\r\n", "\n");
	if (search === "") return text === "" ? { text: replacement } : { cause: "an old_string is empty" };
	const parts = partsAround(text, search, edit.replace_all === true);
	if (parts.length > 1) return { text: parts.join(replacement) };
	return skipsMissing ? { text } : { cause: NOT_THERE };
}
function oldLength(edit) {
	return isRecord(edit) && typeof edit.old_string === "string" ? edit.old_string.length : 0;
}
function replayed(text, edits) {
	const deadline = performance.now() + MAX_REPLAY_MS;
	const after = editedText(text, edits, deadline);
	if (!("cause" in after) || after.cause !== NOT_THERE) return {
		before: text,
		after
	};
	const before = folded(text);
	return {
		before,
		after: editedText(before, edits.map(foldedEdit), deadline, true)
	};
}
function editedText(text, edits, deadline, skipsMissing = false) {
	let result = { text };
	let work = 0;
	for (const edit of edits) {
		if (!("text" in result)) return result;
		work += result.text.length + oldLength(edit);
		if (work > MAX_REPLAY_WORK || performance.now() > deadline) return { cause: "its edits are too many to replay in time" };
		result = applyEdit(result.text, edit, skipsMissing);
		if ("text" in result && result.text.length > 1e6) return { cause: "the edited file would be over 1 MB" };
	}
	return result;
}
var MAX_REPLAY_WORK, MAX_REPLAY_MS, NOT_THERE;
var init_edits = __esmMin((() => {
	init_text();
	init_target();
	MAX_REPLAY_WORK = 5e7;
	MAX_REPLAY_MS = 3e3;
	NOT_THERE = "an old_string is not in the file";
}));
var guard_exports = __exportAll({ guardSecrets: () => guardSecrets });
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
	const { before, after } = "text" in found ? replayed(found.text.replaceAll("\r\n", "\n"), edits) : {
		before: "",
		after: found
	};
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
var PRAGMA, hasPragma, hasSecret, kindsIn, linesOf, ask, newPragma, namesOf, envName, isGuardFile, TOOL_FOLDERS, write, TOKEN, SAMPLES, guardSecrets;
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
	PRAGMA = `${BRAND.markerPrefix}:allow-secret`;
	hasPragma = (line) => line.includes(PRAGMA);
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
process.exitCode = await launch("guard-secrets", ask$1, async () => (await Promise.resolve().then(() => (init_guard(), guard_exports))).guardSecrets);
export {};
