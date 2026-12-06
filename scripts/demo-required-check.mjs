import assert from "node:assert/strict";
import { access, mkdtemp, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execa } from "execa";

const cli = fileURLToPath(
  new URL("../packages/cli/dist/cli.js", import.meta.url),
);
await access(cli);
const project = await mkdtemp(join(tmpdir(), "shipwitness-required-check-"));
const write = (name, contents) => writeFile(join(project, name), contents);
const writeJson = (name, data) =>
  write(name, JSON.stringify(data, null, 2) + "\n");
const run = (...args) =>
  execa(process.execPath, [cli, "-C", project, ...args], { reject: false });

const manifest = {
  name: "shipwitness-required-check-demo",
  private: true,
  scripts: { build: "node build.cjs" },
};

await writeJson("package.json", manifest);
await writeJson("shipwitness.json", {
  concurrency: 1,
  mandatory: ["build", "test"],
  requirements: { "ARTIFACT-01": ["test"] },
});
await write(
  "build.cjs",
  'require("node:fs").writeFileSync("artifact.json", JSON.stringify({ schemaVersion: 1 }));\n',
);
await write(
  "artifact.test.cjs",
  `const { readFileSync } = require("node:fs");
const { deepEqual } = require("node:assert/strict");
const { test } = require("node:test");

test("the generated artifact declares schema version 1", () => {
  deepEqual(JSON.parse(readFileSync("artifact.json", "utf8")), { schemaVersion: 1 });
});
`,
);

console.log(`Local demo project and reports: ${project}`);

const verify = ["verify", "--only", "build,test", "--approve", "--ci"];
for (const [phase, expectedExit, expectedTest] of [
  ["before", 1, "skipped"],
  ["after", 0, "passed"],
]) {
  if (phase === "after") {
    manifest.scripts.test = "node --test artifact.test.cjs";
    await writeJson("package.json", manifest);
    await unlink(join(project, "artifact.json"));
  }

  const result = await run(...verify);
  const record = JSON.parse(result.stdout);
  assert.equal(result.exitCode, expectedExit);
  assert.equal(
    record.results.find(({ id }) => id === "build")?.status,
    "passed",
  );
  const test = record.results.find(({ id }) => id === "test");
  assert.equal(test?.status, expectedTest);
  assert.deepEqual(record.policy, {
    passed: expectedExit === 0,
    unmet: expectedExit === 0 ? [] : ["test"],
  });
  assert.deepEqual(record.requirements, [
    { id: "ARTIFACT-01", checks: ["test"], passed: expectedExit === 0 },
  ]);

  const integrity = await run("report", record.id, "--verify-integrity");
  assert.equal(integrity.exitCode, 0);
  assert.equal(JSON.parse(integrity.stdout).verified, true);

  const html = await run("report", record.id, "--format", "html");
  assert.equal(html.exitCode, 0);
  await write(`${phase}.html`, html.stdout + "\n");

  console.log(
    `${phase}: build passed, test ${test.status}, release policy ${record.policy.passed ? "passed" : "failed"}, exit ${result.exitCode}`,
  );
  console.log(`  ${test.message}`);
  console.log(`  run ${record.id} · ${phase}.html`);
}
