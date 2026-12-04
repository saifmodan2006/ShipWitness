import { lstat, realpath } from "node:fs/promises";
import { createInterface } from "node:readline/promises";

export const agents = ["claude-code", "vscode", "opencode"] as const;
type Agent = (typeof agents)[number];

export async function chooseAgent(): Promise<Agent | undefined> {
  if (!process.stdin.isTTY || !process.stderr.isTTY)
    throw new Error("Agent selection requires a terminal or --agent");
  const input = createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  try {
    for (const [index, agent] of agents.entries())
      process.stderr.write(`${index + 1}. ${agent}\n`);
    const choice = await input.question("Choose an agent (Enter cancels): ");
    if (!choice.trim()) return undefined;
    const agent = agents[Number(choice) - 1];
    if (!agent) throw new Error("Choose a listed agent number");
    return agent;
  } finally {
    input.close();
  }
}

export async function agentConfig(agent: Agent, workspace: string) {
  if (!(await lstat(workspace)).isDirectory())
    throw new Error("MCP project root must be a directory");
  const executable = await realpath(process.execPath);
  const cli = await realpath(process.argv[1]!);
  const args = [cli, "mcp", "--project-root", workspace];
  if (
    [executable, cli, workspace].some((path) =>
      /\$\{|\{(?:env|file):|[\r\n]/u.test(path),
    )
  )
    throw new Error(
      "Agent configuration paths contain unsupported substitution characters",
    );
  switch (agent) {
    case "claude-code":
      return {
        file: ".mcp.json",
        config: {
          mcpServers: {
            shipwitness: { type: "stdio", command: executable, args },
          },
        },
      };
    case "vscode":
      return {
        file: ".vscode/mcp.json",
        config: {
          servers: {
            shipwitness: { type: "stdio", command: executable, args },
          },
        },
      };
    case "opencode":
      return {
        file: "opencode.json",
        config: {
          mcp: {
            shipwitness: { type: "local", command: [executable, ...args] },
          },
        },
      };
  }
}
