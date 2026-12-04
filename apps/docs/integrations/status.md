# Integration matrix for ShipWitness 0.1.1

Each guide starts the locally installed stdio server with an absolute project root. All clients require Node.js 24 on the machine running ShipWitness.

The explicit `--project-root` argument requires 0.1.1. With 0.1.0, pass `-C`, the absolute project directory, and then `mcp` after the CLI path.

| Client                               | Configuration | Verified evidence                                                                        | Gate                                    |
| ------------------------------------ | ------------- | ---------------------------------------------------------------------------------------- | --------------------------------------- |
| [Codex](codex)                       | TOML          | Codex CLI 0.162.1 completed live Windows MCP evidence reads with 0.1.1                   | Stop adapter tested at the CLI boundary |
| [Claude Code](claude-code)           | JSON          | Claude Code 2.1.302 reported the published CLI connected over stdio.                     | Stop adapter tested at the CLI boundary |
| [Cursor](cursor)                     | JSON          | Configuration guide. Desktop client unavailable on the test machine.                     | CLI                                     |
| [Gemini CLI](gemini)                 | JSON          | Gemini CLI 0.72.0 connected over stdio. Provider authentication needed for a model test. | CLI                                     |
| [OpenCode](opencode)                 | JSON          | OpenCode 1.19.6 connected over stdio. Model tool call untested.                          | CLI                                     |
| [GitHub Copilot in VS Code](copilot) | JSON          | Configuration guide. Copilot extension unavailable on the test machine.                  | CLI                                     |
| [Windsurf](windsurf)                 | JSON          | Configuration guide. Desktop client unavailable on the test machine.                     | CLI                                     |
| [Cline](cline)                       | JSON          | Configuration guide. Extension unavailable on the test machine.                          | CLI                                     |
| [Roo Code](roo-code)                 | JSON          | Configuration guide. Extension unavailable on the test machine.                          | CLI                                     |

Live compatibility can vary with client version, workspace trust and approval settings. Read-only protocol tests cover the ShipWitness server independently of the clients above. Review the repository's published benchmark for pilot methods and raw results.

On Windows, Codex CLI 0.162.1 completed a live `list_checks` call against the 0.2.0 development server. The development build's generated configuration connected over stdio in OpenCode 1.19.6. Claude Code 2.1.302 connected when given the generated file as an explicit MCP configuration. Its model API refused the connection, so that test verified startup and tool discovery only.

Gemini CLI 0.72.0 also connected to the development server from a trusted disposable project. The test profile had no provider credentials. OpenCode's model request did not complete.
