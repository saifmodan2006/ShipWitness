import { once } from "node:events";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer, get as httpGet } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, describe, expect, it } from "vitest";
import { verify } from "../packages/core/src/index.js";
import { launchBrowser } from "../packages/core/src/browser.js";

const cli = resolve("packages/cli/dist/cli.js");
const children = new Set<ReturnType<typeof spawn>>();
const roots = new Set<string>();
afterAll(async () => {
  for (const child of children) child.kill();
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "shipwitness-integration-"));
  roots.add(root);
  await writeFile(join(root, "package.json"), '{"name":"fixture"}');
  return root;
}

function start(args: string[]) {
  const child = spawn(process.execPath, [cli, ...args], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  children.add(child);
  return child;
}

describe("built CLI integrations", () => {
  it("previews a read-only agent config and creates it once on request", async () => {
    const root = await fixture();
    const invoke = (...args: string[]) =>
      spawnSync(process.execPath, [cli, "-C", root, "setup-agent", ...args], {
        encoding: "utf8",
      });
    expect(invoke().stderr).toContain("requires a terminal");
    const preview = invoke("--agent", "claude-code");
    const config = JSON.parse(preview.stdout);
    expect(preview.status).toBe(0);
    expect(config.mcpServers.shipwitness.args).toEqual([
      expect.stringMatching(/cli\.js$/u),
      "mcp",
      "--project-root",
      expect.any(String),
    ]);
    const file = join(root, ".mcp.json");
    await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });
    expect(invoke("--agent", "claude-code", "--write").status).toBe(0);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(config);
    expect(invoke("--agent", "claude-code", "--write").status).toBe(2);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(config);
    expect(
      JSON.parse(invoke("--agent", "vscode").stdout).servers.shipwitness,
    ).toEqual(config.mcpServers.shipwitness);
    expect(
      JSON.parse(invoke("--agent", "opencode").stdout).mcp.shipwitness.type,
    ).toBe("local");
    await writeFile(join(root, "opencode.jsonc"), "{ // existing config\n}");
    expect(invoke("--agent", "opencode", "--write").status).toBe(2);
    await expect(readFile(join(root, "opencode.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  }, 60_000);
  it("reads an explicit project config without replacing the default configuration", async () => {
    const root = await fixture();
    await writeFile(join(root, "review.json"), '{"mandatory":["secrets"]}');
    const plan = spawnSync(
      process.execPath,
      [cli, "-C", root, "verify", "--plan", "--config", "review.json"],
      { encoding: "utf8" },
    );
    expect(plan.status).toBe(0);
    expect(JSON.parse(plan.stdout).mandatory).toEqual(["secrets"]);
    const missing = spawnSync(
      process.execPath,
      [cli, "-C", root, "verify", "--plan", "--config", "missing.json"],
      { encoding: "utf8" },
    );
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain("configuration file does not exist");
  }, 20_000);
  it("requires an absolute root and refuses elevated permissions in registry mode", async () => {
    const root = await fixture();
    const launch = (extra: string[], value?: string) => {
      const env = { ...process.env, SHIPWITNESS_PROJECT_ROOT: value };
      return spawnSync(process.execPath, [cli, "mcp", "--registry", ...extra], {
        encoding: "utf8",
        env,
        timeout: 10_000,
      });
    };
    for (const [extra, value] of [
      [[], undefined],
      [[], "."],
      [["--allow-execution"], root],
    ] as const) {
      const refusal = launch([...extra], value);
      expect(refusal.status).toBe(2);
      expect(refusal.stdout).toBe("");
      expect(refusal.stderr).toMatch(/absolute project root|read-only/u);
    }
  }, 30_000);
  it("blocks stale completion evidence after the same file changes again", async () => {
    const root = await fixture();
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, stdio: "ignore" });
    await writeFile(
      join(root, "shipwitness.json"),
      '{"mandatory":["secrets"]}',
    );
    await writeFile(join(root, "app.js"), "export const version = 1;");
    git("init");
    git("add", ".");
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgSign=false",
      "commit",
      "-m",
      "Fixture",
    );
    const run = (args: string[], input?: string) =>
      spawnSync(process.execPath, [cli, "-C", root, ...args], {
        encoding: "utf8",
        input,
      });
    const stop = '{"hook_event_name":"Stop","stop_hook_active":false}';
    expect(JSON.parse(run(["gate", "--hook"], stop).stdout).decision).toBe(
      "block",
    );
    await writeFile(join(root, "app.js"), "export const version = 2;");
    expect(
      run([
        "verify",
        "--changed",
        "--base",
        "HEAD",
        "--only",
        "secrets",
        "--ci",
      ]).status,
    ).toBe(0);
    expect(run(["gate"]).status).toBe(0);
    expect(run(["gate", "--hook"], stop).stdout).toBe("");
    await writeFile(join(root, "app.js"), "export const version = 3;");
    expect(run(["gate"]).status).toBe(1);
    expect(JSON.parse(run(["gate", "--hook"], stop).stdout).decision).toBe(
      "block",
    );
    expect(
      run(
        ["gate", "--hook"],
        '{"hook_event_name":"Stop","stop_hook_active":true}',
      ).stdout,
    ).toBe("");
  }, 60_000);
  it("serves dashboard assets and actual runs and rejects a mismatched Host", async () => {
    const root = await fixture();
    const run = await verify(root, { only: ["secrets"] });
    const child = start(["-C", root, "dashboard", "--port", "0"]);
    const lines = createInterface({ input: child.stdout });
    try {
      const [line] = await once(lines, "line");
      const url = String(line).match(/http:\/\/127\.0\.0\.1:\d+/u)?.[0];
      expect(url).toBeDefined();
      const index = await fetch(url!);
      expect(index.status).toBe(200);
      expect(await index.text()).toContain("ShipWitness dashboard");
      const results = await fetch(`${url}/api/runs`).then((response) =>
        response.json(),
      );
      expect(results).toMatchObject([
        { id: run.id, results: [{ id: "secrets", status: "passed" }] },
      ]);
      expect(
        (await fetch(`${url}/api/evidence/../../package.json`)).status,
      ).toBe(404);
      const rejected = await new Promise<number | undefined>((done, reject) => {
        httpGet(
          url!,
          { headers: { Host: "untrusted.example" } },
          (response) => {
            response.resume();
            done(response.statusCode);
          },
        ).once("error", reject);
      });
      expect(rejected).toBe(403);
    } finally {
      lines.close();
      child.kill();
    }
  }, 20_000);

  it("negotiates stdio with a client and authorizes execution by plan hash", async () => {
    const root = await fixture();
    const child = start(["-C", root, "mcp", "--allow-execution"]);
    const lines = createInterface({ input: child.stdout });
    let id = 0;
    type Reply = {
      result?: {
        content?: { text: string }[];
        isError?: boolean;
        tools?: { name: string }[];
      };
      error?: unknown;
    };
    async function call(method: string, params: object): Promise<Reply> {
      const next = ++id;
      const response = once(lines, "line");
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: next, method, params })}\n`,
      );
      const [line] = await response;
      const reply = JSON.parse(String(line));
      expect(reply.id).toBe(next);
      return reply;
    }
    try {
      const init = await call("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "fixture", version: "1.0.0" },
      });
      expect(init.error).toBeUndefined();
      child.stdin.write(
        '{"jsonrpc":"2.0","method":"notifications/initialized"}\n',
      );
      expect((await call("tools/list", {})).result?.tools).toHaveLength(8);
      const plan = await call("tools/call", {
        name: "plan_verification",
        arguments: { only: ["secrets"] },
      });
      const { hash } = JSON.parse(plan.result?.content?.[0]?.text ?? "{}");
      expect(hash).toMatch(/^[a-f0-9]{64}$/u);
      const execute = {
        name: "execute_checks",
        arguments: { only: ["secrets"], planHash: hash },
      };
      const run = await call("tools/call", execute);
      expect(JSON.parse(run.result?.content?.[0]?.text ?? "{}")).toMatchObject({
        results: [{ id: "secrets", status: "passed" }],
      });
      expect((await call("tools/call", execute)).result?.isError).toBe(true);
      const traversal = await call("tools/call", {
        name: "get_run",
        arguments: { id: "../../etc" },
      });
      expect(Boolean(traversal.error || traversal.result?.isError)).toBe(true);
    } finally {
      lines.close();
      child.kill();
    }
  }, 20_000);
});

it.skipIf(process.env.SHIPWITNESS_BROWSER_TESTS !== "1")(
  "detects browser errors and mobile overflow and compares a reviewed PNG",
  async () => {
    const root = await fixture();
    const server = createServer((request, response) => {
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      if (request.url === "/broken") {
        response.end(
          '<!doctype html><html lang="en"><title>Broken fixture</title><meta name="viewport" content="width=device-width"><main style="width:900px">Overflow</main><script>throw Error("fixture error")</script>',
        );
      } else {
        response.end(
          `<!doctype html><html lang="en"><title>Fixture</title><meta name="viewport" content="width=device-width"><main><h1>${request.url === "/changed" ? "Updated" : "Verified"}</h1></main>`,
        );
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      if (typeof address !== "object" || !address)
        throw new Error("Fixture address unavailable");
      const url = `http://127.0.0.1:${address.port}`;
      const configuration = join(root, "shipwitness.json");
      const browser = await launchBrowser();
      try {
        const page = await browser.newPage({
          viewport: { width: 1440, height: 900 },
        });
        await page.goto(url);
        await page.screenshot({
          path: join(root, "baseline.png"),
          animations: "disabled",
        });
      } finally {
        await browser.close();
      }
      await writeFile(
        configuration,
        JSON.stringify({ browser: { url: `${url}/broken`, selector: "main" } }),
      );
      const broken = await verify(
        root,
        { only: ["browser"] },
        { network: true },
      );
      expect(broken.results[0]).toMatchObject({
        status: "failed",
        log: expect.stringContaining("Horizontal overflow at 390px"),
      });
      expect(broken.results[0]?.log).toContain("uncaught page error");
      await writeFile(
        configuration,
        JSON.stringify({
          browser: { url, selector: "main", baseline: "baseline.png" },
        }),
      );
      const accepted = await verify(
        root,
        { only: ["visual"] },
        { network: true },
      );
      expect(accepted.results.map(({ status }) => status)).toEqual([
        "passed",
        "passed",
      ]);
      expect(accepted.results[1]?.evidence).toEqual(["visual-current.png"]);
      await writeFile(
        configuration,
        JSON.stringify({
          browser: {
            url: `${url}/changed`,
            selector: "main",
            baseline: "baseline.png",
          },
        }),
      );
      const changed = await verify(
        root,
        { only: ["visual"] },
        { network: true },
      );
      expect(changed.results[1]?.status).toBe("failed");
    } finally {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
  },
  120_000,
);
