/** The plugin's folder in the repository, which the marketplace file points at (ADR-0016). */
export declare const PLUGIN_FOLDER: string;
/** The plugin's manifest. */
export declare const PLUGIN_FILE: string;
/** The marketplace file at the repository root. */
export declare const MARKETPLACE_FILE: string;
/** The plugin's own README, which says what it runs, sends and fetches. */
export declare const README_FILE: string;
/** The icon as the manifest names it, from the plugin's folder: Anthropic's directory shows it in the listing. */
export declare const ICON_PATH: string;
/** The plugin's icon, where Claude Code's check for Anthropic's directory looks for it. */
export declare const ICON_FILE: string;

/** Why `claude plugin validate --strict` would refuse a plugin name (reference §4.1). */
export declare function pluginNameProblems(name: string): string[];

/** Lists what is wrong with a built plugin and its marketplace file, given as texts by path (ADR-0016). */
export declare function pluginProblems(files: ReadonlyMap<string, string>): string[];
