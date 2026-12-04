# Codex

Merge the snippet into Trusted project `.codex/config.toml` or user `~/.codex/config.toml`. Keep existing servers and settings.

```sh
npm install --prefix "C:/ShipWitness Tools" --save-exact shipwitness@0.2.0
```

```toml
[mcp_servers.shipwitness]
command = "node"
args = ["C:/ShipWitness Tools/node_modules/shipwitness/dist/cli.js","mcp","--project-root","C:/Projects/My App"]
```

Replace both paths with absolute paths. On Linux or macOS use paths such as `/home/me/ShipWitness Tools` and `/home/me/My App`. On Windows, use forward slashes as shown. Use the absolute Node executable as `command` if the client does not inherit your terminal’s PATH. ShipWitness requires Node.js 22.23.5 or later on the 22 line, or Node.js 24 or later. The agent needs access to the same machine and workspace.

Approve the local server in the client's trust UI if prompted. Restart or reload the client, then try `list_checks` and `plan_verification`. This configuration uses the read-only default.

For the skill, run `npx skills add saifmodan2006/ShipWitness --agent codex --skill shipwitness-verification` from the target project, then reload skills.

Use the Stop hook in the [agent guide](../agents). GitHub checks are the merge gate.

Codex CLI 0.162.1 retrieved real stored evidence in the Windows pilot. Client approval blocked new executions.

[Official MCP configuration](https://learn.chatgpt.com/docs/extend/mcp)
