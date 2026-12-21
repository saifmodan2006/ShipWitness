import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { posix, win32 } from "node:path";
import { it } from "vitest";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

function snippet(path: string, language: string) {
  const markdown = read(path);
  const match = markdown.match(
    new RegExp("```" + language + "\\n([\\s\\S]*?)\\n```", "u"),
  );
  assert.ok(match, `Missing ${language} configuration in ${path}`);
  return match[1];
}

function isAbsolute(path: string) {
  return posix.isAbsolute(path) || win32.isAbsolute(path);
}

function checkLauncher(command: string, args: string[]) {
  assert.equal(command, "node");
  assert.equal(args.length, 4);
  assert.ok(isAbsolute(args[0]), "CLI path must be absolute");
  assert.match(args[0], /[/\\]shipwitness[/\\]dist[/\\]cli\.js$/u);
  assert.deepEqual(args.slice(1, 3), ["mcp", "--project-root"]);
  assert.ok(isAbsolute(args[3]), "Project root must be absolute");
}

it("documents the Codex read-only launcher with an explicit workspace", () => {
  const toml = snippet("../apps/docs/integrations/codex.md", "toml");
  assert.match(toml, /^\[mcp_servers\.shipwitness\]$/mu);
  const command = toml.match(/^command\s*=\s*(.+)$/mu)?.[1];
  const args = toml.match(/^args\s*=\s*(.+)$/mu)?.[1];
  assert.ok(command && args);
  checkLauncher(JSON.parse(command), JSON.parse(args));
});

it("documents the VS Code stdio launcher with an explicit workspace", () => {
  const config = JSON.parse(
    snippet("../apps/docs/integrations/copilot.md", "json"),
  );
  const server = config.servers.shipwitness;
  assert.equal(server.type, "stdio");
  checkLauncher(server.command, server.args);
});

it("keeps the registry launcher's required workspace environment variable", () => {
  const registry = JSON.parse(read("../server.json"));
  const server = registry.packages.find(
    (entry: { identifier: string }) => entry.identifier === "shipwitness",
  );
  assert.ok(server);
  assert.deepEqual(server.packageArguments, [
    { type: "positional", value: "mcp" },
    { type: "positional", value: "--registry" },
  ]);
  assert.ok(
    server.environmentVariables.some(
      (entry: { name: string; isRequired: boolean }) =>
        entry.name === "SHIPWITNESS_PROJECT_ROOT" && entry.isRequired,
    ),
  );
});
