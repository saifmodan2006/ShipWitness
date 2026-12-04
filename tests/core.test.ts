import { afterEach, describe, expect, it } from "vitest";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import {
  compareRuns,
  detectProject,
  evaluatePolicy,
  exitStatus,
  htmlReport,
  listRuns,
  planVerification,
  readRun,
  verify,
  workspacePath,
  type Check,
} from "../packages/core/src/index.js";
import { command, redact } from "../packages/core/src/execution.js";

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(
    temporary
      .splice(0)
      .map((root) => rm(root, { recursive: true, force: true })),
  );
});

async function project(config: object = {}, pkg: object = {}) {
  const root = await mkdtemp(join(tmpdir(), "shipwitness-"));
  temporary.push(root);
  await writeFile(join(root, "shipwitness.json"), JSON.stringify(config));
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({ name: "fixture", ...pkg }),
  );
  return root;
}

describe("verification", () => {
  it("detects framework and manager and rejects unrecognized configuration", async () => {
    const root = await project(
      {},
      { dependencies: { next: "^1" }, packageManager: "pnpm@11.25.0" },
    );
    expect(await detectProject(root)).toMatchObject({
      manager: "pnpm",
      frameworks: ["next"],
    });
    await writeFile(join(root, "shipwitness.json"), '{"concurrency":99}');
    await expect(planVerification(root)).rejects.toThrow();
  });

  it("previews without writing and fails policy when mandatory scripts are skipped", async () => {
    const root = await project(
      { mandatory: ["build"] },
      { scripts: { build: 'node -e "process.exit(1)"' } },
    );
    expect((await planVerification(root)).view.steps).toContainEqual({
      id: "build",
      effect: "commands",
      after: [],
    });
    await expect(
      readFile(join(root, ".shipwitness", "run.json")),
    ).rejects.toThrow();
    const run = await verify(root, { only: ["build"] });
    expect(run.results[0]?.status).toBe("skipped");
    expect(run.policy).toEqual({ passed: false, unmet: ["build"] });
    expect(exitStatus(run)).toBe(1);
    expect(evaluatePolicy([], ["build"]).passed).toBe(false);
  });

  it.each(["npm", "pnpm"])(
    "executes approved %s scripts and records exit codes",
    async (manager) => {
      const root = await project(
        { mandatory: ["build", "test"] },
        {
          packageManager: manager === "pnpm" ? "pnpm@11.25.0" : "npm@11.0.0",
          scripts: {
            build: 'node -e "console.log(42)"',
            test: 'node -e "process.exit(5)"',
          },
        },
      );
      const run = await verify(
        root,
        { only: ["build", "test"] },
        { commands: true },
      );
      expect(run.results).toMatchObject([
        { status: "passed", exitCode: 0, log: expect.stringContaining("42") },
        { status: "failed", exitCode: 5 },
      ]);
      expect((await readRun(root, run.id)).id).toBe(run.id);
      expect((await listRuns(root))[0]?.id).toBe(run.id);
    },
    30_000,
  );

  it("verifies API responses and denies unapproved or redirected requests", async () => {
    let hits = 0;
    const server = createServer((req, res) => {
      hits++;
      if (req.url === "/redirect") {
        res.writeHead(302, { Location: "/ok" }).end();
        return;
      }
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end('{"ready":true}');
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("No HTTP address");
      const url = `http://127.0.0.1:${address.port}`;
      const root = await project({
        api: [{ url, fields: { ready: "boolean" } }],
        deployment: [{ url: `${url}/redirect` }],
      });
      expect((await verify(root, { only: ["api"] })).results[0]?.status).toBe(
        "skipped",
      );
      const allowed = await verify(
        root,
        { only: ["api", "deployment"] },
        { network: true },
      );
      expect(allowed.results.map((result) => result.status)).toEqual([
        "passed",
        "error",
      ]);
      expect(hits).toBe(2);
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it("rejects traversal, links and Git argument injection", async () => {
    const root = await project();
    await expect(workspacePath(root, "../outside")).rejects.toThrow();
    await expect(workspacePath(root, "..\\outside")).rejects.toThrow();
    await symlink(resolve(tmpdir()), join(root, "outside"), "junction");
    await expect(workspacePath(root, "outside")).rejects.toThrow();
    await expect(planVerification(root, { base: "--help" })).rejects.toThrow(
      "Invalid Git base reference",
    );
    await expect(readRun(root, "../outside")).rejects.toThrow();
  });

  it("reads a run through an operator-selected alias to the project root", async () => {
    const parent = await project();
    const root = await project();
    const alias = join(parent, "alias");
    await symlink(root, alias, "junction");
    const run = await verify(root, { only: ["secrets"] });
    expect(await readRun(alias, run.id)).toMatchObject({ id: run.id });
  });

  it("scopes compatible checks to Git changes and includes untracked files", async () => {
    const root = await project();
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, stdio: "ignore" });
    const credential = ["ghp_", "123456789012345678901234567890"].join("");
    await writeFile(join(root, "existing.txt"), credential);
    git("init");
    git("add", ".");
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "core.hooksPath=.git/hooks",
      "-c",
      "commit.gpgSign=false",
      "commit",
      "-m",
      "Fixture",
    );
    await writeFile(join(root, "new.txt"), "safe fixture");
    const changed = await verify(root, { only: ["secrets"], base: "HEAD" });
    expect(changed.changedFiles).toBe(1);
    expect(changed.commit).toMatch(/^[a-f0-9]{40}$/u);
    expect(changed.results[0]?.status).toBe("passed");
    expect((await verify(root, { only: ["secrets"] })).results[0]?.status).toBe(
      "failed",
    );
    git("config", "filter.fixture.clean", "node fixture.cjs");
    await expect(planVerification(root, { base: "HEAD" })).rejects.toThrow(
      "without configured filters",
    );
  }, 15_000);

  it("omits only unaffected optional scripts and keeps release evidence explicit", async () => {
    const root = await project({
      mandatory: ["lint"],
      requirements: { shipping: ["build"] },
      checkInputs: { test: ["src"], lint: ["src"], build: ["src"] },
      incrementalIgnore: [
        "docs/note.md",
        "docs/moved.md",
        "docs/tsconfig.test.json",
      ],
    });
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, stdio: "ignore" });
    git("init");
    await mkdir(join(root, "docs"));
    await writeFile(join(root, "docs", "note.md"), "before");
    await writeFile(join(root, ".gitignore"), ".shipwitness/\n");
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
    await writeFile(join(root, "docs", "note.md"), "edited");
    const selection = {
      base: "HEAD",
      incremental: true,
      only: ["lint", "build", "test", "secrets"],
    };
    const run = await verify(root, selection);
    expect(run.omittedChecks).toEqual(["test"]);
    expect((await readRun(root, run.id)).omittedChecks).toEqual(["test"]);
    expect(run.results.map(({ id }) => id)).toEqual([
      "lint",
      "build",
      "secrets",
    ]);
    expect(run.policy.passed).toBe(false);
    expect(run.requirements[0]?.passed).toBe(false);
    await rename(join(root, "docs", "note.md"), join(root, "docs", "moved.md"));
    expect(
      (await planVerification(root, selection)).view.omittedChecks,
    ).toEqual([]);
    await rename(join(root, "docs", "moved.md"), join(root, "docs", "note.md"));
    await mkdir(join(root, "shared"));
    await writeFile(join(root, "shared", "dependency.js"), "export {}");
    expect(
      (await planVerification(root, selection)).view.omittedChecks,
    ).toEqual([]);
    await rm(join(root, "shared", "dependency.js"));
    await writeFile(join(root, "docs", "tsconfig.test.json"), "{}");
    expect(
      (await planVerification(root, selection)).view.omittedChecks,
    ).toEqual([]);
    await rm(join(root, "docs", "tsconfig.test.json"));
    await mkdir(join(root, "src"));
    await writeFile(join(root, "src", "index.ts"), "export {}");
    expect(
      (await planVerification(root, selection)).view.omittedChecks,
    ).toEqual([]);
    await rm(join(root, "src", "index.ts"));
    await writeFile(join(root, "package.json"), '{"name":"updated"}');
    expect(
      (await planVerification(root, selection)).view.omittedChecks,
    ).toEqual([]);
  }, 60_000);

  it("terminates descendant processes when an approved command is cancelled", async () => {
    const root = await project({}, { scripts: { test: "node parent.cjs" } });
    await writeFile(
      join(root, "parent.cjs"),
      "require('node:child_process').spawn(process.execPath, ['worker.cjs'], { stdio: 'inherit' }); setInterval(() => {}, 100);",
    );
    await writeFile(
      join(root, "worker.cjs"),
      "const fs = require('node:fs'); setInterval(() => fs.writeFileSync('heartbeat', String(Date.now())), 60);",
    );
    const controller = new AbortController();
    const process = command(
      "npm",
      ["run", "test"],
      root,
      controller.signal,
      20_000,
    );
    const heartbeat = () =>
      readFile(join(root, "heartbeat"), "utf8").catch(() => undefined);
    try {
      for (let attempt = 0; attempt < 150 && !(await heartbeat()); attempt++) {
        await delay(75);
      }
      expect(await heartbeat()).toBeDefined();
    } finally {
      controller.abort();
      await process;
    }
    const stopped = await heartbeat();
    await delay(400);
    expect(await heartbeat()).toBe(stopped);
  }, 30_000);

  it("handles timeouts, prerequisites, cancellation, and changed plan approval", async () => {
    const root = await project({ timeoutMs: 100 });
    const slow: Check = {
      id: "slow",
      description: "Wait for cancellation",
      run: ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          });
        }),
    };
    const follower: Check = {
      id: "later",
      description: "Requires slow",
      after: ["slow"],
      async run() {
        throw new Error("unexpected");
      },
    };
    const keepAlive = setInterval(() => undefined, 1000);
    try {
      const result = await verify(
        root,
        { only: ["later"] },
        {},
        undefined,
        undefined,
        [slow, follower],
      );
      expect(result.results.map((item) => item.status)).toEqual([
        "timeout",
        "skipped",
      ]);
      const cancelled = await verify(
        root,
        { only: ["later"] },
        {},
        AbortSignal.abort(),
        undefined,
        [slow, follower],
      );
      expect(cancelled.results[0]?.status).toBe("error");
      await expect(verify(root, {}, {}, undefined, "old")).rejects.toThrow(
        "changed",
      );
    } finally {
      clearInterval(keepAlive);
    }
  });

  it("redacts known secrets, escapes report HTML, and compares saved runs", async () => {
    const credential = ["ghp_", "123456789012345678901234567890"].join("");
    const root = await project({ environment: ["PROJECT_PASSWORD"] });
    await writeFile(join(root, ".env"), "PROJECT_PASSWORD=knownvalue");
    await writeFile(join(root, "source.txt"), credential);
    const custom: Check = {
      id: "custom",
      description: "Logs a fixture",
      async run() {
        return {
          status: "passed",
          message: "knownvalue <script>",
          log: credential,
        };
      },
    };
    const first = await verify(
      root,
      { only: ["custom", "secrets", "environment"] },
      {},
      undefined,
      undefined,
      [custom],
    );
    expect(first.results.map((result) => result.status)).toEqual([
      "passed",
      "failed",
      "passed",
    ]);
    const report = htmlReport(first);
    expect(report).toContain("&lt;script&gt;");
    expect(report).not.toContain(credential);
    expect(report).not.toContain("knownvalue");
    expect(redact("authorization: Bearer abc")).toBe(
      "authorization: [REDACTED]",
    );
    const second = await verify(root, { only: ["environment"] });
    expect(compareRuns(first, second).checks).toContainEqual(
      expect.objectContaining({ id: "custom", from: "passed", to: null }),
    );
  });
});
