# Cursor

Merge the snippet into Project `.cursor/mcp.json` for Cursor versions that support that location. Keep existing servers and settings.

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

For the skill, run `npx skills add saifmodan2006/ShipWitness --agent cursor --skill shipwitness-verification` from the target project, then reload skills.

Cursor provides native hooks. Its hook contract differs from the ShipWitness Stop event.

Configuration case only. No live Cursor desktop session was exercised.

[Cursor release notes and configuration changes](https://prod.cursor.com/docs/release-notes)
