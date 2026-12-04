# Claude Code

Merge the snippet into Project `.mcp.json`. Keep existing servers and settings.

```sh
npm install --prefix "C:/ShipWitness Tools" --save-exact shipwitness@0.2.0
```

```json
{
  "mcpServers": {
    "shipwitness": {
      "command": "node",
      "args": [
        "C:/ShipWitness Tools/node_modules/shipwitness/dist/cli.js",
        "mcp",
        "--project-root",
        "C:/Projects/My App"
      ]
    }
  }
}
```

Replace both paths with absolute paths. On Linux or macOS use paths such as `/home/me/ShipWitness Tools` and `/home/me/My App`. On Windows, use forward slashes as shown. Use the absolute Node executable as `command` if the client does not inherit your terminal’s PATH. ShipWitness requires Node.js 22.23.5 or later on the 22 line, or Node.js 24 or later. The agent needs access to the same machine and workspace.

Approve the local server in the client's trust UI if prompted. Restart or reload the client, then try `list_checks` and `plan_verification`. This configuration uses the read-only default.

For the skill, run `npx skills add saifmodan2006/ShipWitness --agent claude-code --skill shipwitness-verification` from the target project, then reload skills.

Project Stop settings are documented. ShipWitness’s Stop response is exercised in CLI tests.

Claude Code 2.1.302 on Windows reported ShipWitness 0.1.1 connected in `claude mcp list` with the configuration scoped to a disposable project. Four separate headless model sessions timed out before completion.

[Official MCP configuration](https://code.claude.com/docs/en/mcp)
