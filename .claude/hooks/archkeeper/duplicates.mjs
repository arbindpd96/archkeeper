/* eslint max-lines: [2, 1] */
/* eslint-disable */
import { accessSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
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
function escapeUnprintable(text) {
	return text.replace(UNPRINTABLE_CHARACTER, unicodeEscape);
}
function quoted(text) {
	return escapeUnprintable(JSON.stringify(text));
}
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function withoutBom(text) {
	return text.startsWith("﻿") ? text.slice(1) : text;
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
function isOp(token, text) {
	return token?.kind === "op" && token.text === text;
}
function isOneOf(token, texts) {
	return token?.kind === "op" && texts.has(token.text);
}
function startsRegex(previous) {
	if (previous?.kind === "word") return BEFORE_REGEX.has(previous.text);
	return previous === void 0 || previous.kind === "op" && !CLOSERS.has(previous.text);
}
function matchAt(pattern, source, at) {
	pattern.lastIndex = at;
	return pattern.exec(source);
}
function kindOf(match) {
	return KINDS[match?.findIndex((group, index) => index > 0 && group) ?? 1] ?? "";
}
function tokenize(source, language) {
	const common = new RegExp(PATTERNS[language], "uy");
	const tokens = [];
	const templates = [];
	let depth = 0;
	let line = 1;
	const readJsOnly = (at) => {
		const character = source[at];
		if (character === "/") return startsRegex(tokens.at(-1)) ? matchAt(REGEX, source, at) : null;
		const goesOn = character === "}" && templates.at(-1) === depth;
		if (goesOn) templates.pop();
		if (!goesOn && character !== "`") return null;
		const match = matchAt(TEMPLATE, source, at);
		if (match?.[0].endsWith("${") === true) templates.push(depth);
		return match;
	};
	for (let at = 0; at < source.length;) {
		const match = (language === "js" ? readJsOnly(at) : null) ?? matchAt(common, source, at);
		const text = match?.[0] ?? " ";
		const kind = kindOf(match);
		const first = at === 0 || source[at - 1] === "\n";
		if (kind !== "skip") {
			const bare = kind === "string" ? text.replace(QUOTES, "") : text;
			tokens.push({
				kind,
				text: bare,
				line,
				at,
				end: at + text.length,
				first
			});
		}
		if (kind === "op") depth += Number(text === "{") - Number(text === "}");
		line += text.split("\n").length - 1;
		at += text.length;
	}
	return tokens;
}
function step(tokens, from, openers = OPENERS, closers = CLOSERS) {
	let depth = 0;
	for (let index = from; index < tokens.length; index += 1) {
		if (isOneOf(tokens[index], openers)) depth += 1;
		else if (index > from && isOneOf(tokens[index], closers)) depth -= 1;
		if (depth === 0) return index + 1;
	}
	return tokens.length;
}
function seek(tokens, from, wanted, stop = () => false) {
	for (let index = from; index < tokens.length; index = step(tokens, index)) {
		const token = tokens[index];
		if (token === void 0 || wanted(token, index)) return index;
		if (stop(token)) return -1;
	}
	return tokens.length;
}
function paramsAt(tokens, from) {
	if (tokens[from]?.kind === "word" && isOp(tokens[from + 1], "=>")) return [from, from + 1];
	const open = isOp(tokens[from], "<") ? step(tokens, from, setOf("<"), setOf(">")) : from;
	return isOp(tokens[open], "(") ? [open + 1, step(tokens, open) - 1] : void 0;
}
function opensBody(tokens, index) {
	return isOp(tokens[index], "{") && !TYPE_GOES_ON.has(tokens[index - 1]?.text ?? "");
}
function bodyAt(tokens, from) {
	return seek(tokens, from, (_token, index) => opensBody(tokens, index), endsStatement);
}
function jsBody(tokens, end, isArrow) {
	const from = isOp(tokens[end], ")") ? end + 1 : end;
	if (isArrow && !isOneOf(tokens[from], ARROW_STARTS)) return void 0;
	const isArrowSign = (token) => isOp(token, "=>");
	const found = isArrow ? seek(tokens, from, isArrowSign, endsStatement) : bodyAt(tokens, from);
	const start = isArrow ? found + 1 : found;
	if (found === -1 || start >= tokens.length) return void 0;
	return isOp(tokens[start], "{") ? [start + 1, step(tokens, start) - 1] : [start, seek(tokens, start, endsStatement)];
}
function valueAt(tokens, from) {
	const value = seek(tokens, from, (token) => isOp(token, "="), endsStatement) + 1;
	return isWord(tokens[value], "async") ? value + 1 : value;
}
function jsFunctionAt(tokens, index) {
	const name = isOp(tokens[index + 1], "*") ? index + 2 : index + 1;
	const value = DECLARES.has(tokens[index]?.text ?? "") ? valueAt(tokens, name + 1) : index;
	const isArrow = !isWord(tokens[value], "function");
	if (value < index || isArrow && value === index) return [name, []];
	const params = paramsAt(tokens, isArrow ? value : seek(tokens, value, (token) => isOp(token, "(") || isOp(token, "<")));
	return [name, params ? [params, jsBody(tokens, params[1], isArrow)] : []];
}
function pyFunctionAt(tokens, index) {
	const def = isWord(tokens[index], "async") ? index + 1 : index;
	if (tokens[index]?.first !== true || !isWord(tokens[def], "def")) return [def, []];
	const params = paramsAt(tokens, def + 2);
	if (params === void 0) return [def, []];
	const colon = seek(tokens, params[1] + 1, (token) => isOp(token, ":"), isFirst);
	const start = tokens[colon + 1]?.kind === "string" ? colon + 2 : colon + 1;
	return [def + 1, [params, colon === -1 ? void 0 : [start, seek(tokens, start, isFirst)]]];
}
function functionsIn(source, language) {
	return functionsOf(tokenize(source, language), language);
}
function functionsOf(tokens, language) {
	const functions = [];
	let index = 0;
	let declarations = 0;
	while (index < tokens.length && declarations < MAX_DECLARATIONS) {
		declarations += Number(DECLARATIONS.has(tokens[index]?.text ?? ""));
		const [at, [params, body]] = (language === "js" ? jsFunctionAt : pyFunctionAt)(tokens, index);
		const name = tokens[at];
		if (name?.kind === "word" && params !== void 0 && body !== void 0) {
			const { text, line } = name;
			functions.push({
				name: text,
				line,
				params: tokens.slice(...params),
				body: tokens.slice(...body)
			});
			index = body[1];
		} else index = step(tokens, index);
	}
	return functions;
}
var setOf, MEMBER, OPENERS, CLOSERS, KINDS, QUOTED, REST, PATTERNS, REGEX, TEMPLATE, QUOTES, BEFORE_REGEX, TYPE_GOES_ON, ARROW_STARTS, isWord, isFirst, GOES_ON, endsStatement, DECLARES, DECLARATIONS, MAX_DECLARATIONS;
var init_functions = __esmMin((() => {
	setOf = (list) => new Set(list.split(" "));
	MEMBER = setOf(". ?.");
	OPENERS = setOf("( [ {");
	CLOSERS = setOf(") ] }");
	KINDS = " skip string word number op".split(" ");
	QUOTED = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"`;
	REST = String.raw`([\p{L}_$][\p{L}\p{N}_$]*)|(\d[\w.]*|\.\d\w*)|(=>|->|:=|\?\.|\?\?|&&|\|\||[=!]==?|<=|>=|\*\*|\/\/|\+\+|--|[-+*/%&|^]=|\S)`;
	PATTERNS = {
		js: String.raw`(\s+|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(${QUOTED})|${REST}`,
		py: String.raw`(\s+|#[^\n]*|\\\n)|([rbfuRBFU]{0,2}(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|${QUOTED}))|${REST}`
	};
	REGEX = /()(\/(?![/*])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*)/y;
	TEMPLATE = /()([`}](?:[^`\\$]|\\[\s\S]|\$(?!\{))*(?:`|\$\{)?)/y;
	QUOTES = /^[rbfu]{0,2}(?:"""|'''|['"`}])|(?:"""|'''|['"`]|\$\{)$/gi;
	BEFORE_REGEX = setOf("return typeof case in of delete void throw new else");
	TYPE_GOES_ON = setOf(": | & => < , ? is keyof extends");
	ARROW_STARTS = setOf(": =>");
	isWord = (token, text) => token?.kind === "word" && token.text === text;
	isFirst = (token) => token.first;
	GOES_ON = setOf(") ] } >");
	endsStatement = (token) => isOp(token, ";") || token.first && !isOneOf(token, GOES_ON);
	DECLARES = setOf("const let var");
	DECLARATIONS = setOf("const let var function def");
	MAX_DECLARATIONS = 500;
}));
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
function readOwnState(projectDir, name) {
	try {
		const [file, rootReal] = stateFile(projectDir, name, BRAND, false);
		const value = JSON.parse(readSmall(file) ?? "");
		return isRecord(value) && value.place === exactHash(placeOf(rootReal, BRAND)) ? {
			...value,
			place: void 0
		} : void 0;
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
function wordAt({ tokens }, index) {
	const token = tokens[index];
	return token?.kind === "word" ? token.text : "";
}
function defaultValues() {
	let depth = 0;
	let from = -1;
	return (token) => {
		depth += Number(isOneOf(token, OPENERS)) - Number(isOneOf(token, CLOSERS));
		const isOver = from === 0 ? isOp(token, "(") : depth < from || depth === from && isOp(token, ",");
		if (from < 0 || isOver) from = isOp(token, "=") ? depth : -1;
		else if (from > 0 && HIDES_COMMAS.test(token.text)) depth = 1e400;
		return from >= 0;
	};
}
function oneLine({ source, tokens }, start, end) {
	const isKept = (token, index) => !isOp(token, ",") || !isOneOf(tokens[start + index + 1], CLOSERS);
	const kept = tokens.slice(start, end).filter(isKept);
	const isDefault = defaultValues();
	const isText = ({ kind }, raw, isInDefault) => kind === "string" && (isInDefault || !PLAIN_WORD.test(raw));
	let text = "";
	for (const [index, token] of kept.entries()) {
		const before = kept[index - 1];
		const isTight = before?.end === token.at || isOneOf(before, OPENS) || isOneOf(token, CLOSES);
		text += isTight || index === 0 ? "" : " ";
		if (isOneOf(token, LONE_QUOTE)) return text + HIDDEN_TEXT;
		const raw = source.slice(token.at, token.end);
		text += isText(token, raw, isDefault(token)) ? HIDDEN_TEXT : raw;
		if (text.length > MAX_TEXT) break;
	}
	return text;
}
function declarationAt(code, { from, name, end, owner }) {
	const before = code.tokens.slice(from, name).filter(({ text }) => KEPT_BEFORE_METHOD.has(text));
	const text = owner === void 0 ? oneLine(code, from, end) : `${before.map((token) => `${token.text} `).join("")}${owner}.${oneLine(code, name, end)}`;
	return {
		name: wordAt(code, name),
		line: code.tokens[name]?.line ?? 1,
		text: text.length > MAX_TEXT ? `${text.slice(0, 159)}…` : text,
		member: owner !== void 0
	};
}
function endOfStatement({ tokens }, from) {
	return seek(tokens, from, endsStatement);
}
function equalsAt(code, name) {
	const found = seek(code.tokens, name + 1, (token) => isOp(token, "="), endsStatement);
	return found === -1 ? endOfStatement(code, name + 1) : found;
}
function typeEnd(code, name) {
	const equals = equalsAt(code, name);
	return isOp(code.tokens[equals + 1], "{") ? equals : endOfStatement(code, name + 1);
}
function functionEnd({ tokens }, body) {
	return isOp(tokens[body - 2], "=>") ? body - 2 : body - 1;
}
function jsEnd(code, keyword, name, isExported) {
	if (WITH_BODY.has(keyword)) return bodyAt(code.tokens, name + 1);
	if (keyword === "type") return isOneOf(code.tokens[name + 1], TYPE_STARTS) ? typeEnd(code, name) : void 0;
	if (keyword === "function") return endOfStatement(code, name + 1);
	return isExported && VARIABLES.has(keyword) ? equalsAt(code, name) : void 0;
}
function jsPlace(code, from) {
	let at = from;
	while (JS_BEFORE.has(wordAt(code, at))) at += 1;
	if (wordAt(code, at) === "const" && wordAt(code, at + 1) === "enum") at += 1;
	const [name, [, body]] = jsFunctionAt(code.tokens, at);
	if (NO_NAMES.has(wordAt(code, name))) return void 0;
	const isExported = wordAt(code, from) === "export";
	const end = body ? functionEnd(code, body[0]) : jsEnd(code, wordAt(code, at), name, isExported);
	return end === void 0 ? void 0 : {
		from,
		name,
		end: Math.max(end, name + 1)
	};
}
function startsMember(tokens, index) {
	const [before, token] = [tokens[index - 1], tokens[index]];
	if (before === void 0 || token === void 0 || isOp(before, ";")) return true;
	if (token.kind === "op" && !isOneOf(token, MEMBER_OPENS)) return false;
	if (isOp(before, "}")) return true;
	return token.line > before.line && (before.kind !== "op" || isOneOf(before, BEFORE_MEMBER));
}
function memberName(code, from) {
	const isNext = (index) => wordAt(code, index) !== "" || isOneOf(code.tokens[index], MEMBER_GOES_ON);
	let at = from;
	while (MEMBER_BEFORE.has(wordAt(code, at)) && isNext(at + 1)) {
		if (wordAt(code, at) === "private") return void 0;
		at += 1;
	}
	return isOp(code.tokens[at], "*") ? at + 1 : at;
}
function memberEnd(tokens, from) {
	const isEnd = (token, index) => opensBody(tokens, index) || isOneOf(token, AFTER_MEMBER) || startsMember(tokens, index);
	return seek(tokens, from, isEnd);
}
function jsMember(code, from) {
	const { tokens } = code;
	const name = memberName(code, from);
	if (name === void 0 || wordAt(code, name) === "") return void 0;
	const params = paramsAt(tokens, isOp(tokens[name + 1], "?") ? name + 2 : name + 1);
	if (params === void 0) return void 0;
	return {
		from,
		name,
		end: memberEnd(tokens, params[1] + 1)
	};
}
function pyPlace(code, from, words) {
	const at = wordAt(code, from) === "async" ? from + 1 : from;
	if (!words.has(wordAt(code, at)) || wordAt(code, at + 1) === "") return void 0;
	const end = seek(code.tokens, at + 2, isColon, isFirst);
	return end === -1 ? void 0 : {
		from,
		name: at + 1,
		end
	};
}
function pyMember(code, from) {
	const place = pyPlace(code, from, DEF);
	return place && !HIDDEN.test(wordAt(code, place.name)) ? place : void 0;
}
function columnOf({ source, tokens }, index) {
	const at = tokens[index]?.at ?? 0;
	return at - source.lastIndexOf("\n", at);
}
function membersOf(code, reader, [start, end], owner) {
	const places = [];
	for (let index = start; index < end;) {
		const place = reader.startsMember(code, index, start) ? reader.member(code, index) : void 0;
		if (place) places.push({
			...place,
			owner
		});
		index = place?.end ?? step(code.tokens, index);
	}
	return places;
}
function declarationsIn(source, tokens, language) {
	const code = {
		source,
		tokens
	};
	const reader = READERS[language];
	const places = [];
	for (let index = 0; index < tokens.length && places.length < MAX_PER_FILE;) {
		const place = tokens[index]?.first === true ? reader.top(code, index) : void 0;
		if (place) places.push(place);
		if (place && wordAt(code, place.name - 1) === "class") {
			const end = reader.classEnd(code, place.end);
			places.push(...membersOf(code, reader, [place.end + 1, end], wordAt(code, place.name)));
			index = end;
		} else index = place?.end ?? step(tokens, index);
	}
	return places.slice(0, MAX_PER_FILE).map((place) => declarationAt(code, place));
}
var MAX_TEXT, MAX_PER_FILE, OPENS, CLOSES, HIDDEN_TEXT, PLAIN_WORD, LONE_QUOTE, HIDES_COMMAS, KEPT_BEFORE_METHOD, JS_BEFORE, WITH_BODY, VARIABLES, TYPE_STARTS, NO_NAMES, MEMBER_BEFORE, MEMBER_GOES_ON, MEMBER_OPENS, AFTER_MEMBER, BEFORE_MEMBER, isColon, DEF, DEF_OR_CLASS, HIDDEN, READERS;
var init_declarations = __esmMin((() => {
	init_functions();
	MAX_TEXT = 160;
	MAX_PER_FILE = 500;
	OPENS = setOf("( [");
	CLOSES = setOf(") ]");
	HIDDEN_TEXT = "\"…\"";
	PLAIN_WORD = /^(["'])[\w-]{1,16}\1$/;
	LONE_QUOTE = setOf(`' " \``);
	HIDES_COMMAS = /^(?:<|lambda)$/;
	KEPT_BEFORE_METHOD = setOf("static async get set");
	JS_BEFORE = setOf("export default declare abstract async");
	WITH_BODY = setOf("class interface enum");
	VARIABLES = setOf("const let var");
	TYPE_STARTS = setOf("= <");
	NO_NAMES = new Set([
		"",
		"extends",
		"implements"
	]);
	MEMBER_BEFORE = setOf("public protected private static abstract override async readonly get set");
	MEMBER_GOES_ON = setOf("* #");
	MEMBER_OPENS = setOf("* # @ [");
	AFTER_MEMBER = setOf("; }");
	BEFORE_MEMBER = setOf(") ] >");
	isColon = (token) => isOp(token, ":");
	DEF = setOf("def");
	DEF_OR_CLASS = setOf("def class");
	HIDDEN = /^__(?!init__$)/;
	READERS = {
		js: {
			top: jsPlace,
			member: jsMember,
			startsMember: (code, index, start) => index === start || startsMember(code.tokens, index),
			classEnd: (code, opener) => step(code.tokens, opener) - 1
		},
		py: {
			top: (code, index) => pyPlace(code, index, DEF_OR_CLASS),
			member: pyMember,
			startsMember: (code, index, start) => columnOf(code, index) === columnOf(code, start),
			classEnd: (code, opener) => seek(code.tokens, opener + 1, isFirst)
		}
	};
}));
function isComparable({ shape, useKeys }) {
	return shape.length >= 5 && useKeys.length >= 2;
}
function hashOf(text) {
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
	return hash >>> 8;
}
function nameWords(name) {
	const words = name.replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2").replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2").toLowerCase().match(/[^\s_$]+/g);
	return [...new Set(words?.map((word) => SYNONYMS.get(singular(word)) ?? STEMS.get(stem(word)) ?? stem(word)))];
}
function nameKeysOf(name) {
	return nameWords(name).map((word) => hashOf(`name ${word}`));
}
function wordsOf(tokens) {
	return tokens.filter((token, index) => token.kind === "word" && !isOneOf(tokens[index - 1], MEMBER)).map((token) => token.text);
}
function wordsTo(tokens, from, ends) {
	const near = tokens.slice(from, from + NEAR);
	return wordsOf(near.slice(0, seek(near, 0, ends)));
}
function arrowParams(tokens, arrow) {
	let depth = 0;
	for (let index = arrow - 1; index >= arrow - NEAR; index -= 1) {
		if (isOp(tokens[index], ")")) depth += 1;
		if (isOp(tokens[index], "(")) depth -= 1;
		if (depth === 0) return tokens.slice(index, arrow);
	}
	return [];
}
function jsLocalsAt(tokens, index) {
	const token = tokens[index];
	if (isOp(token, "=>")) return wordsOf(arrowParams(tokens, index));
	if (token?.kind !== "word" || !JS_DECLARES.has(token.text)) return [];
	return isOp(tokens[index + 1], "{") ? wordsTo(tokens, index + 2, (next) => isOp(next, "}")) : wordsTo(tokens, index + 1, (next) => isOneOf(next, JS_NAME_ENDS) || /^(?:of|in)$/.test(next.text));
}
function pyLocalsAt(tokens, index) {
	const token = tokens[index];
	if (token?.kind !== "word") return [];
	if (token.text === "for") return wordsTo(tokens, index + 1, (next) => next.text === "in");
	if (token.text === "lambda") return wordsTo(tokens, index + 1, (next) => isOp(next, ":"));
	if (token.text === "as") return wordsOf(tokens.slice(index + 1, index + 2));
	return isOneOf(tokens[index + 1], PY_ASSIGNS) && !isOneOf(tokens[index - 1], NOT_ASSIGNED) ? [token.text] : [];
}
function readWord(text, locals) {
	if (locals.has(text)) return ["$"];
	const shape = SAME.get(text) ?? text;
	return KEYWORDS.has(text) ? [shape] : [shape, text];
}
function readToken({ kind, text }, isProperty, locals) {
	if (kind === "string") return [text === "" ? ["\""] : ["\"", `"${text}`]];
	if (kind === "number" || isProperty && kind === "word") return [[text, text]];
	if (DROPPED.has(text)) return [];
	return [kind === "op" ? [SAME.get(text) ?? text] : readWord(text, locals)];
}
function profileOf({ name, params, body }, language) {
	const localsAt = language === "js" ? jsLocalsAt : pyLocalsAt;
	const locals = new Set([
		name,
		...wordsOf(params),
		...body.flatMap((_, index) => localsAt(body, index))
	]);
	const read = body.flatMap((token, index) => readToken(token, isOneOf(body[index - 1], MEMBER), locals));
	const uses = read.flatMap(([, use]) => use === void 0 ? [] : hashOf(use));
	return {
		nameKeys: nameKeysOf(name),
		shape: read.map(([shape], index) => hashOf(`${shape} ${read[index + 1]?.[0] ?? ""}`)),
		uses,
		useKeys: [...new Set(uses)]
	};
}
var singular, stem, ALONE, SAME_MEANING, SYNONYMS, STEMS, NEAR, JS_DECLARES, JS_NAME_ENDS, PY_ASSIGNS, NOT_ASSIGNED, DROPPED, KEYWORDS, SAME;
var init_profile = __esmMin((() => {
	init_functions();
	singular = (word) => word.replace(/(?<=\w{3}[^s])s$/, "");
	stem = (word) => singular(word).slice(0, 5);
	ALONE = "country extra confirm transaction transfer changelog optional";
	SAME_MEANING = [
		"get fetch load read retrieve find lookup obtain query",
		"make create build generate new construct",
		"remove delete drop strip clear erase",
		"is has check validate ensure verify assert test can should",
		"to as convert into transform from",
		"format fmt render stringify normalize clean sanitize",
		"parse decode extract",
		"calculate compute",
		"str string text",
		"num number count",
		"arr array list items collection",
		"avg mean",
		"sum total",
		"dir folder",
		"file path",
		"msg notification",
		"err exception",
		"uniq dedupe distinct duplicate",
		"truncate shorten ellipsize",
		"merge combine join concat",
		"sleep delay wait pause",
		"run execute invoke call",
		"send notify post emit mail",
		"setup init",
		"save write store persist dump",
		"update set change modify",
		"walk traverse visit",
		"copy clone",
		"hash checksum digest",
		"config settings options",
		"auth login"
	];
	SYNONYMS = new Map([...ALONE.split(" "), ...SAME_MEANING].flatMap((group) => group.split(" ").map((word, _index, [first = word]) => [word, first])));
	STEMS = new Map([...SYNONYMS].map(([word, first]) => [stem(word), first]));
	NEAR = 100;
	JS_DECLARES = setOf("const let var catch");
	JS_NAME_ENDS = setOf("= : ; {");
	PY_ASSIGNS = setOf("= :=");
	NOT_ASSIGNED = setOf("( , .");
	DROPPED = setOf("; , ( ) { } : -> => const let var await async return function def pass as string number boolean unknown void any never str int bool");
	KEYWORDS = setOf("if else elif for while do switch case default break continue try catch except finally raise throw new typeof instanceof in of is not and or lambda with yield from import global nonlocal del assert this self null undefined None true false True False");
	SAME = new Map("=== ==,!== !=,and &&,or ||,not !".split(",").map((pair) => pair.split(" ")));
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
var SAFE_ARGS, SAFE, CALLER_VARIABLES;
var init_git = __esmMin((() => {
	init_project();
	init_tools();
	SAFE_ARGS = "--no-optional-locks -c core.fsmonitor=false";
	SAFE = SAFE_ARGS.split(" ");
	CALLER_VARIABLES = /^(?:GIT_(?!CEILING_DIRECTORIES$)|PATH$)/i;
}));
function languageOf(relative) {
	if (SKIPPED_FOLDER.test(relative) || SKIPPED_FILE.test(relative)) return void 0;
	if (/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(relative)) return "js";
	return /\.py$/i.test(relative) ? "py" : void 0;
}
function sourceFilesOf(projectDir, edited) {
	const git = gitRunner(projectDir, 1e3, 16e6);
	const files = [];
	for (const which of ["--cached", "--others --exclude-standard"]) {
		const only = edited !== "" && files.length > 3e3 ? ["--", `:(literal)${edited}`] : [];
		const listed = git?.([...`ls-files -z ${which}`.split(" "), ...only]);
		if (listed?.status === null) return void 0;
		if (listed?.status !== 0) return [];
		files.push(...new Set(listed.stdout.split("\0").filter(languageOf)));
	}
	const top = edited.slice(0, edited.indexOf("/") + 1);
	const isNear = (file) => Number(file === edited) + Number(file.startsWith(top));
	return files.sort((a, b) => isNear(b) - isNear(a));
}
var MAX_FILES, SKIPPED_FOLDER, SKIPPED_FILE;
var init_source_files = __esmMin((() => {
	init_git();
	MAX_FILES = 3e3;
	SKIPPED_FOLDER = /(?:^|\/)(?:\.[^/]*|node_modules|bower_components|vendor|third_party|dist|build|out|target|coverage|_*generated_*|__pycache__|venv|env|site-packages|migrations|_*tests?_*|__mocks__|spec|e2e|fixtures|examples)\//i;
	SKIPPED_FILE = /(?:\.d\.[cm]?ts|\.min\.[cm]?js|[._-](?:generated|gen|test|spec|stories)\.\w+|_pb2(?:_grpc)?\.py|(?:^|\/)(?:test_[^/]*|conftest|secrets?|credentials?)\.\w+)$/i;
}));
function versionOf(projectDir, relative) {
	try {
		const stats = lstatSync(path.join(projectDir, relative), { throwIfNoEntry: false });
		return stats?.isFile() === true ? `${String(stats.size)} ${String(stats.ctimeMs)}` : void 0;
	} catch {
		return;
	}
}
function readSource(projectDir, relative) {
	const read = readProjectFile(projectDir, relative, MAX_FILE_BYTES);
	if (!("text" in read) || GENERATED_MARK.test(read.text.slice(0, 500))) return "";
	return read.text.split("\n").some((line) => line.length > MAX_LINE) ? "" : read.text;
}
function readShard(projectDir, shard) {
	const stored = readOwnState(projectDir, shardName(shard));
	const files = stored?.format === FORMAT ? stored.files : void 0;
	return isRecord(files) && Object.values(files).every(isEntry) ? files : {};
}
function readEntry(projectDir, file, version) {
	const language = languageOf(file) ?? "js";
	const source = readSource(projectDir, file);
	const tokens = tokenize(source, language);
	return [
		version,
		functionsOf(tokens, language).map((code) => {
			const profile = profileOf(code, language);
			const keys = isComparable(profile) ? [profile.nameKeys, profile.useKeys] : [[], []];
			return [code.name, ...keys];
		}),
		declarationsIn(source, tokens, language)
	];
}
function writeShards(projectDir, shards, changed) {
	for (const shard of changed) {
		const content = {
			format: FORMAT,
			files: shards[shard]
		};
		if (JSON.stringify(content).length < MAX_SHARD_LENGTH) writeState(projectDir, shardName(shard), content);
	}
}
function filesToHold(all, held, edited) {
	const isKept = (file) => file === edited || held.has(file);
	let room = MAX_FILES - all.filter(isKept).length;
	return all.filter((file) => isKept(file) || room-- > 0);
}
function withHeld(listed, held, edited) {
	if (listed === void 0) return held;
	return edited !== "" && listed.length > 3e3 ? [...new Set([...listed, ...held])] : listed;
}
function projectIndex(projectDir, listed, edited, budgetMs) {
	if (listed?.length === 0) return void 0;
	const deadline = listed === void 0 ? 0 : performance.now() + budgetMs;
	const shards = Array.from({ length: SHARDS }, (_, shard) => readShard(projectDir, shard));
	const held = new Set(shards.flatMap((shard) => Object.keys(shard)));
	const all = withHeld(listed, [...held].filter(languageOf), edited);
	const files = filesToHold(all, held, edited);
	const entries = files.flatMap((file) => {
		const version = versionOf(projectDir, file);
		if (version === void 0) return [];
		const known = shards[shardOf(file)]?.[file];
		const isKnown = known?.[0] === version;
		const isRead = !isKnown && performance.now() < deadline;
		return [{
			file,
			entry: isRead ? readEntry(projectDir, file, version) : known,
			isRead,
			isCurrent: isKnown || isRead
		}];
	});
	const next = shards.map(() => ({}));
	for (const { file, entry } of entries) Object.assign(next[shardOf(file)] ?? {}, { [file]: entry });
	const read = entries.filter(({ isRead }) => isRead).map(({ file }) => file);
	const gone = [...held].filter((file) => !next[shardOf(file)]?.[file]);
	writeShards(projectDir, next, new Set([...read, ...gone].map(shardOf)));
	const current = entries.filter(({ isCurrent }) => isCurrent);
	return {
		functions: entries.flatMap(({ file, entry }) => (entry?.[1] ?? []).map(([name, nameKeys, useKeys]) => ({
			file,
			name,
			nameKeys,
			useKeys
		}))),
		namesBefore: shards[shardOf(edited)]?.[edited]?.[1].map(([name]) => name),
		declared: current.map(({ file, entry }) => [file, entry?.[2] ?? []]),
		unread: all.length - files.length + entries.length - current.length,
		isListed: listed !== void 0
	};
}
var MAX_FILE_BYTES, MAX_LINE, GENERATED_MARK, FORMAT, SHARDS, MAX_SHARD_LENGTH, shardName, shardOf, isEntry;
var init_index_store = __esmMin((() => {
	init_text();
	init_project();
	init_state();
	init_declarations();
	init_functions();
	init_profile();
	init_source_files();
	MAX_FILE_BYTES = 2e5;
	MAX_LINE = 1e3;
	GENERATED_MARK = /@generated|DO NOT EDIT|auto-?generated/i;
	FORMAT = 4;
	SHARDS = 24;
	MAX_SHARD_LENGTH = 999900;
	shardName = (shard) => `duplicates/index-${String(shard)}.json`;
	shardOf = (file) => hashOf(file) % SHARDS;
	isEntry = (value) => Array.isArray(value) && Array.isArray(value[1]) && value[1].every((item) => Array.isArray(item) && Array.isArray(item[1]) && Array.isArray(item[2])) && Array.isArray(value[2]) && value[2].every((item) => isRecord(item) && typeof item.text === "string");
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
function readModuleOptions(projectDir, moduleId, brand = BRAND) {
	const read = readConfig(projectDir, brand);
	if ("problem" in read) return { problem: read.problem };
	const options = "config" in read && isRecord(read.config) ? read.config.options : void 0;
	const values = isRecord(options) ? options[moduleId] : void 0;
	if (values === void 0) return { values: {} };
	return isRecord(values) ? { values } : { problem: `options.${moduleId} is not an object` };
}
function booleanOption(values, name, fallback) {
	const value = values[name];
	if (value === void 0) return fallback;
	return typeof value === "boolean" ? value : void 0;
}
var MAX_CONFIG_BYTES;
var init_options = __esmMin((() => {
	init_brand();
	init_text();
	init_project();
	MAX_CONFIG_BYTES = 256e3;
}));
function keepsList(projectDir) {
	const options = readModuleOptions(projectDir, MODULE);
	return "values" in options && booleanOption(options.values, "codeList", true) === true;
}
function lineOf(file, { name, line, text }) {
	const whole = `${name} ${/[\s:"]/.test(file) ? quoted(file) : file}:${String(line)} ${text}`;
	return name.length > MAX_NAME || file.length > MAX_PATH || UNSEEN.test(whole) ? [] : [escapeUnprintable(whole)];
}
function firstLines(lines, maxLength) {
	let length = 0;
	const cut = lines.findIndex((line) => (length += line.length + 1) > maxLength);
	return cut === -1 ? lines : lines.slice(0, cut);
}
function listText({ declared, unread, isListed }, maxLength = MAX_LIST_LENGTH) {
	const linesOf = (withMembers) => declared.flatMap(([file, declarations]) => declarations.filter(({ member }) => withMembers || !member).flatMap((one) => lineOf(file, one))).sort();
	const whole = linesOf(true);
	const isWhole = firstLines(whole, maxLength) === whole;
	const names = isWhole ? whole : linesOf(false);
	const lines = firstLines(names, maxLength);
	const notRead = unread > 0 ? `, ${counted(unread, "file")} not read yet` : "";
	const cut = names.length > lines.length ? ` and the last ${counted(names.length - lines.length, "name")}` : "";
	return `${[[
		`# name file:line first-line (${counted(lines.length, "declaration")}${notRead})`,
		isWhole ? "" : `, methods${cut} left out`,
		isListed ? "" : "; git was slow, so new files are missing"
	].join(""), ...lines].join("\n")}\n`;
}
function updateList(projectDir, index) {
	const text = index && keepsList(projectDir) ? listText(index) : "";
	const stored = readProjectFile(projectDir, LIST_PATH, Buffer.byteLength(text));
	if ("missing" in stored ? text === "" : "text" in stored && stored.text === text) return void 0;
	return writeState(projectDir, LIST, text);
}
var MODULE, LIST, LIST_PATH, MAX_LIST_LENGTH, MAX_NAME, MAX_PATH, UNSEEN, counted;
var init_list = __esmMin((() => {
	init_brand();
	init_text();
	init_project();
	init_options();
	init_state();
	MODULE = "duplicate-check";
	LIST = "code-index.txt";
	LIST_PATH = `${BRAND.stateDir}/local/${LIST}`;
	MAX_LIST_LENGTH = 2e6;
	MAX_NAME = 80;
	MAX_PATH = 200;
	UNSEEN = /\p{Default_Ignorable_Code_Point}/u;
	counted = (count, one) => `${String(count)} ${one}${count === 1 ? "" : "s"}`;
}));
function countsOf(keys) {
	const counts = new Map();
	for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
	return counts;
}
function rarity(functions) {
	const counts = countsOf(functions.flatMap(({ nameKeys, useKeys }) => [...nameKeys, ...useKeys]));
	const scale = Math.log(functions.length + 20);
	return (key) => Math.max(.05, 1 - Math.log(counts.get(key) ?? 1) / scale) * (GENERIC.has(key) ? .4 : 1);
}
function overlap(left, right, weight) {
	const counts = countsOf(right);
	const shared = left.filter((key) => {
		const count = counts.get(key) ?? 0;
		counts.set(key, count - 1);
		return count > 0;
	});
	const total = sum(left, weight) + sum(right, weight);
	return total === 0 ? 0 : 2 * sum(shared, weight) / total;
}
function scoreOf(left, right, weight) {
	const shape = overlap(left.shape, right.shape, () => 1);
	const uses = overlap(left.uses, right.uses, weight);
	const score = .35 * overlap(left.nameKeys, right.nameKeys, weight) + .25 * shape + .4 * uses;
	const isShort = Math.min(left.shape.length, right.shape.length) < 12;
	return !isShort && .4 * shape + .6 * uses >= .76 || score >= (isShort ? .65 : .58) ? score : 0;
}
function candidates(written, functions, weight) {
	const uses = new Set(written.useKeys);
	const rankOf = ({ nameKeys, useKeys }) => overlap(written.nameKeys, nameKeys, weight) + 2 * overlap(written.useKeys, useKeys, weight);
	return functions.filter(({ useKeys }) => useKeys.some((key) => uses.has(key))).map((other) => [rankOf(other), other]).sort(([a], [b]) => b - a).slice(0, MAX_CANDIDATES).map(([, other]) => other);
}
function isProtocolName(name, functions) {
	const files = new Set(functions.filter((other) => other.name === name).map(({ file }) => file));
	return PROTOCOL_NAME.test(name) || files.size >= PROTOCOL_FILES;
}
function findMatches(written, language, project, read) {
	const others = project.filter(({ file, useKeys }) => useKeys.length > 0 && languageOf(file) === language);
	const weight = rarity(others);
	const parsed = new Map();
	const functionsOf = (file) => {
		const functions = parsed.get(file) ?? functionsIn(read(file), language);
		parsed.set(file, functions);
		return functions;
	};
	const matchesOf = (code) => {
		const profile = profileOf(code, language);
		if (!isComparable(profile) || isProtocolName(code.name, project)) return [];
		return candidates(profile, others, weight).flatMap(({ file, name }) => {
			const existing = functionsOf(file).find((other) => other.name === name);
			if (existing === void 0) return [];
			const other = profileOf(existing, language);
			const score = isComparable(other) ? scoreOf(profile, other, weight) : 0;
			return score > 0 ? [{
				written: code,
				file,
				existing,
				score
			}] : [];
		});
	};
	return written.slice(0, MAX_WRITTEN).flatMap(matchesOf).sort((a, b) => b.score - a.score);
}
var GENERIC, sum, MAX_CANDIDATES, MAX_WRITTEN, PROTOCOL_FILES, PROTOCOL_NAME;
var init_matches = __esmMin((() => {
	init_functions();
	init_profile();
	init_source_files();
	GENERIC = new Set(nameKeysOf([
		"get make remove format parse calculate truncate merge run send setup save update walk copy handle process",
		"is to by of in for with the a and or on at from all",
		"str num arr max min avg sum err uniq",
		"data value item object array key name result",
		"fn func function helper util"
	].join(" ")));
	sum = (keys, weight) => keys.reduce((total, key) => total + weight(key), 0);
	MAX_CANDIDATES = 10;
	MAX_WRITTEN = 20;
	PROTOCOL_FILES = 3;
	PROTOCOL_NAME = /^(?:_?(?:main|test)|setup|teardown|handler|run)$/;
}));
var duplicates_exports = __exportAll({
	catchUp: () => catchUp,
	checkEdit: () => checkEdit,
	duplicates: () => duplicates
});
function addedFunctions({ tool_input: input, tool_response: response }, source, language, known) {
	if (source === "") return [];
	const before = stringField(response, "type") === "create" ? [] : known;
	const several = input?.edits;
	const edits = Array.isArray(several) ? several : [input];
	const declared = (field) => edits.flatMap((edit) => functionsIn(stringField(edit, field) ?? "", language).map(({ name }) => name));
	const old = new Set(declared("old_string"));
	const added = new Set([...declared("new_string").filter((name) => !old.has(name)), ...declared("content").filter((name) => before?.includes(name) === false)]);
	return added.size === 0 ? [] : functionsIn(source, language).filter(({ name }) => added.has(name));
}
function report(edited, matches) {
	const lines = matches.map(({ written, existing, file }) => `- ${written.name} (${quoted(edited)}, line ${String(written.line)}) looks like ${existing.name} (${quoted(file)}, line ${String(existing.line)})`).filter((line) => line.length <= MAX_NAMES).slice(0, MAX_MATCHES);
	if (lines.length === 0) return noAnswer();
	const head = `${BRAND.displayName} duplicate check: the project may already have a function this edit adds.`;
	const tail = "If both do the same job, the existing one can be reused. Only names and structure are compared, so this can be wrong; a moved function shows up too.";
	return additionalContext("PostToolUse", [
		head,
		...lines,
		tail
	].join("\n"), MAX_CONTEXT);
}
function updatedFor(projectDir, edited, budgetMs) {
	const files = sourceFilesOf(projectDir, edited);
	const isOwn = files?.includes(edited) === true;
	if (!isOwn && (files?.length ?? 0) > 0) return void 0;
	const index = projectIndex(projectDir, files, edited, budgetMs);
	updateList(projectDir, index);
	return isOwn ? index : void 0;
}
function editedFile(payload, projectDir) {
	const given = stringField(payload.tool_input, "file_path");
	const real = realOrUndefined(path.resolve(projectDir, stringField(payload, "cwd") ?? "", given ?? ""));
	return slashed(path.relative(realOrUndefined(projectDir) ?? projectDir, real ?? projectDir));
}
function checkEdit({ payload }, { projectDir }, budgetMs = INDEX_BUDGET_MS) {
	const edited = editedFile(payload, projectDir);
	const language = languageOf(edited);
	const index = language && updatedFor(projectDir, edited, budgetMs);
	if (language === void 0 || index === void 0) return noAnswer();
	const { functions, namesBefore } = index;
	const read = (file) => readSource(projectDir, file);
	const written = addedFunctions(payload, read(edited), language, namesBefore);
	if (written.length === 0) return noAnswer();
	return report(edited, findMatches(written, language, functions.filter(({ file }) => file !== edited), read));
}
function catchUp({ projectDir }, budgetMs) {
	const isKept = keepsList(projectDir);
	const files = isKept ? sourceFilesOf(projectDir, "") : [];
	if (isLeftToSessionStart(projectDir)) return noAnswer();
	const saved = updateList(projectDir, projectIndex(projectDir, files, "", budgetMs));
	if (saved?.written !== false || !isKept) return noAnswer();
	return {
		...additionalContext("SessionStart", `${BRAND.displayName} could not write ${LIST_PATH}, so what stands there may be wrong. Search the code instead.`, MAX_CONTEXT),
		note: saved.problem
	};
}
var INDEX_BUDGET_MS, START_BUDGET_MS, LEAST_START_MS, MAX_MATCHES, MAX_NAMES, MAX_CONTEXT, isLeftToSessionStart, answer, SAMPLE, duplicates;
var init_duplicates = __esmMin((() => {
	init_brand();
	init_text();
	init_io();
	init_project();
	init_functions();
	init_index_store();
	init_list();
	init_matches();
	init_source_files();
	INDEX_BUDGET_MS = 40;
	START_BUDGET_MS = 120;
	LEAST_START_MS = 20;
	MAX_MATCHES = 3;
	MAX_NAMES = 300;
	MAX_CONTEXT = 1500;
	isLeftToSessionStart = (projectDir) => !existsSync(path.join(projectDir, BRAND.stateDir, "local")) && existsSync(path.join(projectDir, BRAND.hookDir, "session-start.mjs"));
	answer = (input, context) => stringField(input.payload, "hook_event_name") === "SessionStart" ? catchUp(context, Math.max(LEAST_START_MS, START_BUDGET_MS - performance.now())) : checkEdit(input, context);
	SAMPLE = "const add = (a, b) => a + b;";
	duplicates = {
		answer,
		samples: [{
			name: "a session start in a folder without git",
			payload: {
				hook_event_name: "SessionStart",
				source: "startup"
			},
			expect: "allow",
			files: { "a.ts": SAMPLE }
		}, {
			name: "a function in a folder without git",
			payload: { tool_input: {
				file_path: "a.ts",
				content: SAMPLE
			} },
			expect: "allow",
			files: { "a.ts": SAMPLE }
		}]
	};
}));
process.exitCode = await launch("duplicates", open, async () => (await Promise.resolve().then(() => (init_duplicates(), duplicates_exports))).duplicates);
export {};
