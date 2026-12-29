import { accessSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { constants as constants$1, homedir, tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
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
function escapeUnprintable(text) {
	return text.replace(UNPRINTABLE_CHARACTER, unicodeEscape);
}
function quoted(text) {
	return escapeUnprintable(JSON.stringify(text));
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
var optional, NO_FOLLOW, NON_BLOCKING, SAFE_READ;
var init_project = __esmMin((() => {
	optional = constants;
	NO_FOLLOW = optional.O_NOFOLLOW ?? 0;
	NON_BLOCKING = optional.O_NONBLOCK ?? 0;
	SAFE_READ = constants.O_RDONLY | NO_FOLLOW | NON_BLOCKING;
}));
init_brand();
init_io();
init_text();
init_project();
const FAILURE_POLICY = {
	duplicates: "open",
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
		if (kind !== "skip") tokens.push({
			kind,
			text: kind === "string" ? text.replace(QUOTES, "") : text,
			line,
			first
		});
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
	const open = isOp(tokens[from], "<") ? step(tokens, from, LESS, GREATER) : from;
	return isOp(tokens[open], "(") ? [open + 1, step(tokens, open) - 1] : void 0;
}
function jsBody(tokens, end, isArrow) {
	const from = isOp(tokens[end], ")") ? end + 1 : end;
	if (isArrow && !isOneOf(tokens[from], ARROW_STARTS)) return void 0;
	const opensBody = (token, index) => isArrow ? isOp(token, "=>") : isOp(token, "{") && !TYPE_GOES_ON.has(tokens[index - 1]?.text ?? "");
	const found = seek(tokens, from, opensBody, endsStatement);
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
	if (value < index || isArrow && value === index) return [name];
	const params = paramsAt(tokens, isArrow ? value : seek(tokens, value, startsParams));
	return [
		name,
		params,
		params && jsBody(tokens, params[1], isArrow)
	];
}
function pyFunctionAt(tokens, index) {
	const def = isWord(tokens[index], "async") ? index + 1 : index;
	if (tokens[index]?.first !== true || !isWord(tokens[def], "def")) return [def];
	const params = paramsAt(tokens, def + 2);
	if (params === void 0) return [def];
	const colon = seek(tokens, params[1] + 1, (token) => isOp(token, ":"), isFirst);
	const start = tokens[colon + 1]?.kind === "string" ? colon + 2 : colon + 1;
	return [
		def + 1,
		params,
		colon === -1 ? void 0 : [start, seek(tokens, start, isFirst)]
	];
}
function functionsIn(source, language) {
	const tokens = tokenize(source, language);
	const functions = [];
	let index = 0;
	let declarations = 0;
	while (index < tokens.length && declarations < MAX_DECLARATIONS) {
		declarations += Number(DECLARATIONS.has(tokens[index]?.text ?? ""));
		const [at, params, body] = (language === "js" ? jsFunctionAt : pyFunctionAt)(tokens, index);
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
var setOf, MEMBER, OPENERS, CLOSERS, KINDS, QUOTED, REST, PATTERNS, REGEX, TEMPLATE, QUOTES, BEFORE_REGEX, TYPE_GOES_ON, ARROW_STARTS, isWord, isFirst, endsStatement, LESS, GREATER, DECLARES, startsParams, DECLARATIONS, MAX_DECLARATIONS;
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
	endsStatement = (token) => isOp(token, ";") || token.first && !isOneOf(token, CLOSERS);
	LESS = setOf("<");
	GREATER = setOf(">");
	DECLARES = setOf("const let var");
	startsParams = (token) => isOp(token, "(") || isOp(token, "<");
	DECLARATIONS = setOf("const let var function def");
	MAX_DECLARATIONS = 500;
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
	const deadline = Date.now() + (budgetMs ?? Infinity);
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
var SAFE, CALLER_VARIABLES;
var init_git = __esmMin((() => {
	init_project();
	init_tools();
	SAFE = "--no-optional-locks -c core.fsmonitor=false".split(" ");
	String.raw`^(filter\..*\.(clean|process)|remote\..*\.promisor|.*\.partialclone(filter)?)$`;
	CALLER_VARIABLES = /^(?:GIT_(?!CEILING_DIRECTORIES$)|PATH$)/i;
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
function writeState(projectDir, name, content, brand = BRAND) {
	try {
		const { file, rootReal } = stateFile(projectDir, name, brand, true);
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
function isComparable({ shape, useKeys }) {
	return shape.length >= 5 && useKeys.length >= 2;
}
function hashOf(text) {
	let hash = 2166136261;
	for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
	return hash >>> 8;
}
function hashOfNameWord(word) {
	return hashOf(`name ${word}`);
}
function nameWords(name) {
	const words = name.replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2").replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2").toLowerCase().split(/[\s_$]+/).filter((word) => word !== "").map(stem);
	return [...new Set(words.map((word) => SYNONYMS.get(word) ?? word))];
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
function localNames({ name, params, body }, language) {
	const localsAt = language === "js" ? jsLocalsAt : pyLocalsAt;
	return /* @__PURE__ */ new Set([
		name,
		...wordsOf(params),
		...body.flatMap((_token, index) => localsAt(body, index))
	]);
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
function profileOf(code, language) {
	const { name, body } = code;
	const locals = localNames(code, language);
	const read = body.flatMap((token, index) => readToken(token, isOneOf(body[index - 1], MEMBER), locals));
	const uses = read.flatMap(([, use]) => use === void 0 ? [] : hashOf(use));
	return {
		nameKeys: nameWords(name).map(hashOfNameWord),
		shape: read.map(([shape], index) => hashOf(`${shape} ${read[index + 1]?.[0] ?? ""}`)),
		uses,
		useKeys: [...new Set(uses)]
	};
}
var stem, SYNONYMS, NEAR, JS_DECLARES, JS_NAME_ENDS, PY_ASSIGNS, NOT_ASSIGNED, DROPPED, KEYWORDS, SAME;
var init_profile = __esmMin((() => {
	init_functions();
	stem = (word) => word.replace(/(?<=\w{3}[^s])s$/, "").slice(0, 5);
	SYNONYMS = new Map("get fetch load read retrieve find lookup obtain query|make create build generate new construct|remove delete drop strip clear erase|is has check validate ensure verify assert test can should|to as convert into transform from|format fmt render stringify normalize clean sanitize|parse decode extract|calculate compute|str string text|num number count|arr array list items collection|avg mean|sum total|dir folder|file path|msg notification|err exception|uniq dedupe distinct duplicate|truncate shorten ellipsize|merge combine join concat|sleep delay wait pause|run execute invoke call|send notify post emit mail|setup init|save write store persist dump|update set change modify|walk traverse visit|copy clone|hash checksum digest|config settings options|auth login".split("|").flatMap((group) => group.split(" ").map((word, _index, [first = word]) => [stem(word), first])));
	NEAR = 100;
	JS_DECLARES = setOf("const let var catch");
	JS_NAME_ENDS = setOf("= : ; {");
	PY_ASSIGNS = setOf("= :=");
	NOT_ASSIGNED = setOf("( , .");
	DROPPED = setOf("; , ( ) { } : -> => const let var await async return function def pass as string number boolean unknown void any never str int bool");
	KEYWORDS = setOf("if else elif for while do switch case default break continue try catch except finally raise throw new typeof instanceof in of is not and or lambda with yield from import global nonlocal del assert this self null undefined None true false True False");
	SAME = new Map("=== ==,!== !=,and &&,or ||,not !".split(",").map((pair) => pair.split(" ")));
}));
function languageOf(relative) {
	if (SKIPPED_FOLDER.test(relative) || SKIPPED_FILE.test(relative)) return void 0;
	if (/\.(?:[cm]?[jt]s|[jt]sx)$/i.test(relative)) return "js";
	return /\.py$/i.test(relative) ? "py" : void 0;
}
function sourceFilesOf(projectDir, edited) {
	const listed = gitRunner(projectDir, 1e3, 16e6)?.("ls-files -z --cached --others --exclude-standard".split(" "));
	if (listed?.status !== 0) return [];
	const files = [...new Set(listed.stdout.split("\0"))].filter((file) => languageOf(file) !== void 0);
	const top = edited.slice(0, edited.indexOf("/") + 1);
	const isNear = (file) => Number(file === edited) + Number(file.startsWith(top));
	return files.sort((a, b) => isNear(b) - isNear(a)).slice(0, MAX_FILES);
}
function versionOf(projectDir, relative) {
	const stats = lstatSync(path.join(projectDir, relative), { throwIfNoEntry: false });
	return stats?.isFile() === true ? `${String(stats.size)} ${String(stats.mtimeMs)}` : void 0;
}
function readSource(projectDir, relative) {
	const read = readProjectFile(projectDir, relative, MAX_FILE_BYTES);
	if (!("text" in read) || GENERATED_MARK.test(read.text.slice(0, 500))) return "";
	return read.text.split("\n").some((line) => line.length > MAX_LINE) ? "" : read.text;
}
function readShard(projectDir, shard) {
	try {
		const stored = JSON.parse(readState(projectDir, shardName(shard)) ?? "");
		const files = isRecord(stored) && stored.format === FORMAT ? stored.files : void 0;
		return isRecord(files) && Object.values(files).every(isEntry) ? files : {};
	} catch {
		return {};
	}
}
function readEntry(projectDir, file, version) {
	const language = languageOf(file) ?? "js";
	return [version, functionsIn(readSource(projectDir, file), language).map((code) => {
		const profile = profileOf(code, language);
		const keys = isComparable(profile) ? [profile.nameKeys, profile.useKeys] : [[], []];
		return [code.name, ...keys];
	})];
}
function projectIndex(projectDir, files, edited, budgetMs) {
	const deadline = Date.now() + budgetMs;
	const shards = Array.from({ length: SHARDS }, (_, shard) => readShard(projectDir, shard));
	const next = shards.map(() => ({}));
	const changed = /* @__PURE__ */ new Set();
	const functions = files.flatMap((file) => {
		const shard = shardOf(file);
		const known = shards[shard]?.[file];
		const version = versionOf(projectDir, file);
		const isCurrent = version === void 0 || known?.[0] === version || Date.now() >= deadline;
		const entry = isCurrent ? known : readEntry(projectDir, file, version);
		if (!isCurrent) changed.add(shard);
		Object.assign(next[shard] ?? {}, { [file]: entry });
		return (entry?.[1] ?? []).map(([name, nameKeys, useKeys]) => ({
			file,
			name,
			nameKeys,
			useKeys
		}));
	});
	for (const shard of changed) {
		const text = JSON.stringify({
			format: FORMAT,
			files: next[shard]
		});
		if (text.length < MAX_SHARD_LENGTH) writeState(projectDir, shardName(shard), text);
	}
	return {
		functions,
		namesBefore: shards[shardOf(edited)]?.[edited]?.[1].map(([name]) => name)
	};
}
var MAX_FILES, MAX_FILE_BYTES, MAX_LINE, SKIPPED_FOLDER, SKIPPED_FILE, GENERATED_MARK, FORMAT, SHARDS, MAX_SHARD_LENGTH, shardName, shardOf, isEntry;
var init_index_store = __esmMin((() => {
	init_text();
	init_git();
	init_project();
	init_state();
	init_functions();
	init_profile();
	MAX_FILES = 3e3;
	MAX_FILE_BYTES = 2e5;
	MAX_LINE = 1e3;
	SKIPPED_FOLDER = /(?:^|\/)(?:\.[^/]*|node_modules|bower_components|vendor|third_party|dist|build|out|target|coverage|_*generated_*|__pycache__|venv|env|site-packages|migrations|_*tests?_*|__mocks__|spec|e2e|fixtures|examples)\//i;
	SKIPPED_FILE = /(?:\.d\.[cm]?ts|\.min\.[cm]?js|[._-](?:generated|gen|test|spec|stories)\.\w+|_pb2(?:_grpc)?\.py|(?:^|\/)(?:test_[^/]*|conftest|secrets?|credentials?)\.\w+)$/i;
	GENERATED_MARK = /@generated|DO NOT EDIT|auto-?generated/i;
	FORMAT = 1;
	SHARDS = 8;
	MAX_SHARD_LENGTH = 1e6;
	shardName = (shard) => `duplicates/index-${String(shard)}.json`;
	shardOf = (file) => hashOf(file) % SHARDS;
	isEntry = (value) => Array.isArray(value) && Array.isArray(value[1]) && value[1].every((item) => Array.isArray(item) && Array.isArray(item[1]) && Array.isArray(item[2]));
}));
function rarity(functions) {
	const counts = /* @__PURE__ */ new Map();
	for (const { nameKeys, useKeys } of functions) for (const key of [...nameKeys, ...useKeys]) counts.set(key, (counts.get(key) ?? 0) + 1);
	const scale = Math.log(functions.length + 20);
	return (key) => Math.max(.05, 1 - Math.log(counts.get(key) ?? 1) / scale) * (GENERIC.has(key) ? .4 : 1);
}
function overlap(left, right, weight) {
	const counts = /* @__PURE__ */ new Map();
	for (const key of right) counts.set(key, (counts.get(key) ?? 0) + 1);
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
	return functions.filter(({ useKeys }) => useKeys.some((key) => uses.has(key))).map((other) => ({
		other,
		rank: rankOf(other)
	})).sort((a, b) => b.rank - a.rank).slice(0, MAX_CANDIDATES).map(({ other }) => other);
}
function isProtocolName(name, functions) {
	const files = new Set(functions.filter((other) => other.name === name).map(({ file }) => file));
	return PROTOCOL_NAME.test(name) || files.size >= PROTOCOL_FILES;
}
function findMatches(written, language, project, read) {
	const others = project.filter(({ file, useKeys }) => useKeys.length > 0 && languageOf(file) === language);
	const weight = rarity(others);
	const parsed = /* @__PURE__ */ new Map();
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
	init_index_store();
	init_profile();
	GENERIC = new Set("get make remove is to format parse calculate str num arr max min avg sum err uniq truncate merge run send setup save update walk copy by of in for with the a and or on at from all data value item objec array key name resul fn func funct helpe util handl proce".split(" ").map(hashOfNameWord));
	sum = (keys, weight) => keys.reduce((total, key) => total + weight(key), 0);
	MAX_CANDIDATES = 10;
	MAX_WRITTEN = 20;
	PROTOCOL_FILES = 3;
	PROTOCOL_NAME = /^(?:_?(?:main|test)|setup|teardown|handler|run)$/;
}));
var duplicates_exports = /* @__PURE__ */ __exportAll({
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
	const added = /* @__PURE__ */ new Set([...declared("new_string").filter((name) => !old.has(name)), ...declared("content").filter((name) => before?.includes(name) === false)]);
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
function checkEdit({ payload }, { projectDir }, budgetMs = INDEX_BUDGET_MS) {
	const given = stringField(payload.tool_input, "file_path");
	const real = realOrUndefined(path.resolve(projectDir, stringField(payload, "cwd") ?? "", given ?? ""));
	const edited = slashed(path.relative(realOrUndefined(projectDir) ?? projectDir, real ?? projectDir));
	const language = languageOf(edited);
	const files = language === void 0 ? [] : sourceFilesOf(projectDir, edited);
	if (language === void 0 || !files.includes(edited)) return noAnswer();
	const { functions, namesBefore } = projectIndex(projectDir, files, edited, budgetMs);
	const read = (file) => readSource(projectDir, file);
	const written = addedFunctions(payload, read(edited), language, namesBefore);
	if (written.length === 0) return noAnswer();
	return report(edited, findMatches(written, language, functions.filter(({ file }) => file !== edited), read));
}
var INDEX_BUDGET_MS, MAX_MATCHES, MAX_NAMES, MAX_CONTEXT, SAMPLE, duplicates;
var init_duplicates = __esmMin((() => {
	init_brand();
	init_text();
	init_io();
	init_project();
	init_functions();
	init_index_store();
	init_matches();
	INDEX_BUDGET_MS = 40;
	MAX_MATCHES = 3;
	MAX_NAMES = 300;
	MAX_CONTEXT = 1500;
	SAMPLE = "const add = (a, b) => a + b;";
	duplicates = {
		answer: (input, context) => checkEdit(input, context),
		samples: [{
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
process.exitCode = await launch("duplicates", async () => (await Promise.resolve().then(() => (init_duplicates(), duplicates_exports))).duplicates);
export {};
