/** A plugin that gives Claude code navigation and the errors of a language server, and the program it needs. */
export interface CodeIntelligence {
  /** The languages as Claude Code's documentation names them. */
  readonly language: string;
  readonly plugin: string;
  /** The program of the language server, which the person installs themselves before the plugin. */
  readonly binary: string;
  /** Where that program comes from, in the words of the documentation; empty when it does not say. */
  readonly origin: string;
}

/** Claude Code's table of code intelligence plugins, the same as in reference §4.4, which names its page. */
export const CODE_INTELLIGENCE: readonly CodeIntelligence[] = [
  { language: 'C/C++', plugin: 'clangd-lsp', binary: 'clangd', origin: '' },
  { language: 'C#', plugin: 'csharp-lsp', binary: 'csharp-ls', origin: 'a .NET tool' },
  { language: 'Go', plugin: 'gopls-lsp', binary: 'gopls', origin: 'installed with go install' },
  { language: 'Java', plugin: 'jdtls-lsp', binary: 'jdtls', origin: 'from Eclipse JDT.LS' },
  {
    language: 'Kotlin',
    plugin: 'kotlin-lsp',
    binary: 'kotlin-lsp',
    origin: "from JetBrains' Homebrew tap",
  },
  { language: 'Liquid', plugin: 'liquid-lsp', binary: 'shopify', origin: 'from the Shopify CLI' },
  {
    language: 'Lua',
    plugin: 'lua-lsp',
    binary: 'lua-language-server',
    origin: 'from Homebrew, a Linux package manager or its releases page',
  },
  { language: 'PHP', plugin: 'php-lsp', binary: 'intelephense', origin: 'installed with npm' },
  {
    language: 'Python',
    plugin: 'pyright-lsp',
    binary: 'pyright-langserver',
    origin: 'from the pyright package',
  },
  { language: 'Ruby', plugin: 'ruby-lsp', binary: 'ruby-lsp', origin: 'a gem' },
  { language: 'Rust', plugin: 'rust-analyzer-lsp', binary: 'rust-analyzer', origin: 'a rustup component' },
  {
    language: 'Swift',
    plugin: 'swift-lsp',
    binary: 'sourcekit-lsp',
    origin: 'included with the Swift toolchain',
  },
  {
    language: 'TypeScript and JavaScript',
    plugin: 'typescript-lsp',
    binary: 'typescript-language-server',
    origin: 'installed with npm',
  },
];

/** The line to type in Claude Code that installs one of these plugins from Anthropic's official marketplace. */
export function pluginInstallLine({ plugin }: Pick<CodeIntelligence, 'plugin'>): string {
  return `/plugin install ${plugin}@claude-plugins-official`;
}
