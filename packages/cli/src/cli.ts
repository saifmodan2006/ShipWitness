#!/usr/bin/env node
import {
  Command,
  CommanderError,
  InvalidArgumentError,
  Option,
} from "commander";
import { lstat, realpath, writeFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
declare const SHIPWITNESS_VERSION: string;

const program = new Command()
  .name("shipwitness")
  .description("AI writes. ShipWitness verifies.")
  .version(SHIPWITNESS_VERSION)
  .option("-C, --project <directory>", "Workspace directory", ".")
  .showHelpAfterError()
  .exitOverride();
const root = () =>
  realpath(resolve(program.opts<{ project: string }>().project));
const json = (data: unknown) =>
  process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
const items = (value: string) => {
  const list = value.split(",").map((item) => item.trim());
  if (list.some((item) => !/^[a-z][a-z0-9-]{0,63}$/u.test(item)))
    throw new InvalidArgumentError("Expected comma-separated check IDs");
  return [...new Set(list)];
};
function origin(value: string, previous: string[]): string[] {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new InvalidArgumentError("Expected an HTTPS origin");
  }
  if (url.protocol !== "https:" || url.origin !== value)
    throw new InvalidArgumentError("Expected an exact HTTPS origin");
  return [...previous, url.origin];
}

program
  .command("init")
  .description("Create a project configuration")
  .option("--interactive", "Choose required checks in the terminal")
  .action(async (options) => {
    const { detectProject, workspacePath } = await import("@shipwitness/core");
    const project = await detectProject(await root());
    let mandatory = ["build", "lint", "typecheck", "test"].filter(
      (id) =>
        project.scripts.includes(id) ||
        (id === "typecheck" && project.scripts.includes("type-check")),
    );
    const file = await workspacePath(project.root, "shipwitness.json", true);
    if (options.interactive) {
      if (!process.stdin.isTTY || !process.stdout.isTTY)
        throw new Error("Interactive initialization requires a terminal");
      const { createInterface } = await import("node:readline/promises");
      const terminal = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      try {
        const answer = await terminal.question(
          `Required checks [${mandatory.join(",") || "none"}] (comma-separated, or none): `,
        );
        if (answer.trim() === "none") mandatory = [];
        else if (answer.trim()) {
          mandatory = items(answer);
          const { registry } = await import("@shipwitness/core");
          if (
            mandatory.some((id) => !registry.some((check) => check.id === id))
          )
            throw new Error("Unknown check");
        }
      } finally {
        terminal.close();
      }
    }
    await writeFile(
      file,
      `${JSON.stringify({ mandatory, environment: [], requirements: {} }, null, 2)}\n`,
      { flag: "wx" },
    );
    process.stdout.write("Created shipwitness.json\n");
  });

program
  .command("doctor")
  .description("Detect the project and validate its verification configuration")
  .action(async () => {
    const { planVerification } = await import("@shipwitness/core");
    const plan = await planVerification(await root());
    json({
      node: process.version,
      ...plan.view,
      documentedAdapters: ["npm", "pnpm"],
      chromiumInstalled: await chromiumAvailable(),
    });
  });

async function chromiumAvailable() {
  const { chromium } = await import("playwright");
  const { access } = await import("node:fs/promises");
  return access(chromium.executablePath()).then(
    () => true,
    () => false,
  );
}

program
  .command("verify")
  .description("Execute a verification plan and store its evidence")
  .option("--plan", "Preview the read-only execution plan")
  .option(
    "--config <path>",
    "Read an alternate configuration inside the project",
  )
  .option(
    "--approve",
    "Authorize project scripts with the current user’s permissions",
  )
  .option(
    "--allow-network",
    "Authorize configured loopback checks and package-manager auditing",
  )
  .option(
    "--allow-origin <origin>",
    "Allow an exact HTTPS origin (repeatable)",
    origin,
    [],
  )
  .option(
    "--only <checks>",
    "Run selected check IDs, including prerequisites",
    items,
  )
  .option("--mandatory <checks>", "Require additional check IDs to pass", items)
  .option("--changed", "Scope compatible checks to Git changes")
  .option(
    "--incremental",
    "Omit optional scripts whose declared inputs did not change",
  )
  .option("--base <ref>", "Compare changes to this Git reference")
  .option("--docker", "Run npm scripts in disposable Linux containers")
  .option(
    "--docker-install",
    "Allow isolated dependency installation before offline script execution",
  )
  .option("--ci", "Emit a machine-readable JSON result")
  .action(async (options) => {
    const { exitStatus, planVerification, verify } =
      await import("@shipwitness/core");
    if (Boolean(options.base) !== Boolean(options.changed))
      throw new Error("Use --changed and --base together");
    if (options.dockerInstall && !options.docker)
      throw new Error("Docker installation requires Docker execution");
    const project = await root();
    const selection = {
      only: options.only,
      base: options.base,
      incremental: options.incremental,
      mandatory: options.mandatory,
      configurationFile: options.config,
      isolation: options.docker
        ? options.dockerInstall
          ? ("docker-install" as const)
          : ("docker" as const)
        : undefined,
    };
    if (options.plan) {
      json((await planVerification(project, selection)).view);
      return;
    }
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once("SIGINT", cancel);
    process.once("SIGTERM", cancel);
    try {
      const run = await verify(
        project,
        selection,
        {
          commands: options.approve,
          network: options.allowNetwork,
          origins: options.allowOrigin,
          docker: options.docker,
          dockerInstall: options.dockerInstall,
        },
        controller.signal,
      );
      if (options.ci || !process.stdout.isTTY) json(run);
      else (await import("./terminal.js")).printRun(run);
      process.exitCode = controller.signal.aborted ? 130 : exitStatus(run);
    } finally {
      process.off("SIGINT", cancel);
      process.off("SIGTERM", cancel);
    }
  });

program
  .command("report [run]")
  .description("Render a saved run, or compare two runs")
  .option("--format <format>", "json or html", "json")
  .option("--compare <run>", "Compare this run with an earlier run")
  .option(
    "--share",
    "Emit check metadata without logs, screenshots or requirement names",
  )
  .option("--verify-integrity", "Verify stored run and evidence SHA-256 hashes")
  .action(async (id, options) => {
    const {
      compareRuns,
      htmlReport,
      listRuns,
      readRun,
      shareSummary,
      verifyRunIntegrity,
    } = await import("@shipwitness/core");
    const project = await root();
    const run = id ? await readRun(project, id) : (await listRuns(project))[0];
    if (!run) throw new Error("No recorded verification runs");
    if (options.share || options.verifyIntegrity) {
      if (
        options.compare ||
        options.format !== "json" ||
        (options.share && options.verifyIntegrity)
      ) {
        throw new Error("Choose one JSON report operation");
      }
      json(
        options.share
          ? shareSummary(run)
          : await verifyRunIntegrity(project, run.id),
      );
      return;
    }
    if (options.compare && options.format !== "json")
      throw new Error("Comparison requires JSON format");
    if (options.compare)
      json(compareRuns(await readRun(project, options.compare), run));
    else if (options.format === "html")
      process.stdout.write(`${htmlReport(run)}\n`);
    else if (options.format === "json") json(run);
    else throw new Error("Report format must be json or html");
  });

program
  .command("gate")
  .description("Require passing evidence for the current Git working tree")
  .option("--mandatory <checks>", "Require additional check IDs to pass", items)
  .option(
    "--hook",
    "Read a Codex or Claude Code Stop event and emit its decision",
  )
  .action(async ({ mandatory, hook }) => {
    if (hook) {
      let input = "";
      for await (const chunk of process.stdin) {
        input += chunk;
        if (input.length > 65_536)
          throw new Error("Invalid completion hook event");
      }
      const event = JSON.parse(input);
      if (event?.hook_event_name !== "Stop")
        throw new Error("Invalid completion hook event");
      if (event.stop_hook_active === true) return;
    }
    const { gate } = await import("./gate.js");
    const result = await gate(await root(), mandatory).catch(() => ({
      passed: false as const,
      reason:
        "ShipWitness could not verify current evidence. Check Git, configuration and report integrity.",
    }));
    if (hook) {
      if (!result.passed) json({ decision: "block", reason: result.reason });
    } else {
      json(result);
      process.exitCode = result.passed ? 0 : 1;
    }
  });

program
  .command("dashboard")
  .description("Serve saved verification runs on loopback")
  .option(
    "--port <port>",
    "TCP port (0 selects an available port)",
    (value) => {
      if (!/^\d{1,5}$/u.test(value) || Number(value) > 65535)
        throw new InvalidArgumentError("Expected a port between 0 and 65535");
      return Number(value);
    },
    4178,
  )
  .action(async ({ port }) => {
    const { startDashboard } = await import("./dashboard.js");
    const server = await startDashboard(await root(), port);
    const address = server.address();
    if (address && typeof address !== "string")
      process.stdout.write(
        `ShipWitness dashboard at http://127.0.0.1:${address.port}\n`,
      );
  });

program
  .command("setup-agent")
  .description("Preview a read-only MCP configuration for your agent")
  .addOption(
    new Option("--agent <name>", "Agent to configure").choices([
      "claude-code",
      "vscode",
      "opencode",
    ]),
  )
  .option("--write", "Create a new Claude Code or OpenCode project config")
  .action(async ({ agent, write }) => {
    const { agentConfig, chooseAgent } = await import("./agent-setup.js");
    const selected = agent ?? (await chooseAgent());
    if (!selected) return;
    const workspace = await root();
    const { file, config } = await agentConfig(selected, workspace);
    if (write) {
      if (selected === "vscode")
        throw new Error("Merge the VS Code preview into .vscode/mcp.json");
      try {
        if (selected === "opencode") {
          for (const alternate of ["opencode.jsonc", ".opencode"]) {
            try {
              await lstat(resolve(workspace, alternate));
              throw new Error(
                "Agent configuration already exists. Use the preview to merge it",
              );
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "ENOENT")
                throw error;
            }
          }
        }
        await writeFile(
          resolve(workspace, file),
          `${JSON.stringify(config, null, 2)}\n`,
          {
            flag: "wx",
            mode: 0o600,
          },
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST")
          throw new Error(
            "Agent configuration already exists. Use the preview to merge it",
          );
        throw error;
      }
      process.stdout.write(`Created ${file} in the current project.\n`);
      return;
    }
    process.stderr.write(
      `Merge this configuration into ${file} for the current project.\n`,
    );
    json(config);
  });

program
  .command("mcp")
  .description("Serve verification tools over local stdio")
  .option(
    "--project-root <absolute-path>",
    "Bind MCP to an explicit absolute workspace",
  )
  .option(
    "--registry",
    "Require SHIPWITNESS_PROJECT_ROOT and restrict this server to read-only MCP tools",
  )
  .option(
    "--allow-execution",
    "Authorize the MCP client to execute previewed plans",
  )
  .option("--approve", "Authorize project scripts in executed MCP plans")
  .option("--allow-network", "Authorize network checks in executed MCP plans")
  .option(
    "--allow-origin <origin>",
    "Allow an exact HTTPS origin (repeatable)",
    origin,
    [],
  )
  .action(async (options) => {
    const requested = options.registry
      ? process.env.SHIPWITNESS_PROJECT_ROOT
      : options.projectRoot;
    if (
      (options.registry || requested !== undefined) &&
      (!requested || !isAbsolute(requested))
    ) {
      throw new Error("MCP requires an explicit absolute project root");
    }
    if (
      options.registry &&
      (options.projectRoot ||
        options.allowExecution ||
        options.approve ||
        options.allowNetwork ||
        options.allowOrigin.length)
    ) {
      throw new Error("The MCP Registry launcher is read-only");
    }
    const { startMcp } = await import("./mcp.js");
    const workspace = requested ? await realpath(requested) : await root();
    if (!(await lstat(workspace)).isDirectory())
      throw new Error("MCP project root must be a directory");
    startMcp(
      workspace,
      {
        commands: options.approve,
        network: options.allowNetwork,
        origins: options.allowOrigin,
      },
      Boolean(options.allowExecution),
    );
  });

try {
  await program.parseAsync();
} catch (error) {
  if (error instanceof CommanderError)
    process.exitCode = error.exitCode === 0 ? 0 : 2;
  else {
    const message = error instanceof Error ? error.message : "";
    const safeErrors = new Set([
      "No recorded verification runs",
      "Use --changed and --base together",
      "Incremental verification requires --changed and --base",
      "Comparison requires JSON format",
      "Report format must be json or html",
      "Invalid Git base reference",
      "Git base does not resolve to a commit",
      "Changed verification requires a Git working tree with a commit",
      "Changed verification requires a Git checkout without configured filters",
      "Unknown check",
      "Unknown check in policy or requirements",
      "Docker installation requires Docker execution",
      "Choose one JSON report operation",
      "Run integrity check failed",
      "Evidence integrity check failed",
      "Legacy runs have no integrity manifest",
      "MCP requires an explicit absolute project root",
      "The MCP Registry launcher is read-only",
      "MCP project root must be a directory",
      "The requested configuration file does not exist",
      "Interactive initialization requires a terminal",
      "Agent selection requires a terminal or --agent",
      "Choose a listed agent number",
      "Merge the VS Code preview into .vscode/mcp.json",
      "Agent configuration already exists. Use the preview to merge it",
      "Agent configuration paths contain unsupported substitution characters",
    ]);
    process.stderr.write(
      `shipwitness: ${safeErrors.has(message) ? message : "Could not complete the request. Check the project path, configuration, and command options."}\n`,
    );
    process.exitCode = 2;
  }
}
