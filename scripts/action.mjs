import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFile,
  mkdtemp,
  readFile,
  realpath,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";

const projectInput = process.env.SHIPWITNESS_PROJECT ?? ".";
if (isAbsolute(projectInput) || projectInput.split(/[\\/]/u).includes(".."))
  throw new Error("Project must be inside the GitHub workspace");
const workspace = await realpath(process.env.GITHUB_WORKSPACE);
const project = await realpath(join(workspace, projectInput));
const difference = relative(workspace, project);
if (
  isAbsolute(difference) ||
  difference === ".." ||
  difference.startsWith(`..${sep}`)
)
  throw new Error("Project escapes the GitHub workspace");
const cli = join(
  process.env.RUNNER_TEMP,
  "shipwitness-cli",
  "node_modules",
  "shipwitness",
  "dist",
  "cli.js",
);
const args = [
  cli,
  "--project",
  project,
  "verify",
  "--ci",
  "--only",
  process.env.SHIPWITNESS_CHECKS,
];
if (process.env.SHIPWITNESS_MANDATORY)
  args.push("--mandatory", process.env.SHIPWITNESS_MANDATORY);
if (process.env.SHIPWITNESS_APPROVE === "true") args.push("--approve");
if (process.env.SHIPWITNESS_NETWORK === "true") args.push("--allow-network");
const result = spawnSync(process.execPath, args, {
  encoding: "utf8",
  timeout: 900_000,
  maxBuffer: 4_000_000,
});
process.exitCode = result.status ?? 2;

async function pullRequestContext() {
  const path = process.env.GITHUB_EVENT_PATH;
  if (process.env.GITHUB_EVENT_NAME !== "pull_request" || !path)
    return undefined;
  const event = await readFile(path, "utf8")
    .then(JSON.parse)
    .catch(() => null);
  if (!event) return undefined;
  const number = event.number;
  const head = event.pull_request?.head?.sha;
  if (
    Number.isSafeInteger(number) &&
    number > 0 &&
    /^[a-f0-9]{40}$/u.test(head)
  )
    return { number, head };
}

try {
  const report = JSON.parse(result.stdout);
  const checks = report.results.map(({ id, status, durationMs, exitCode }) => ({
    id,
    status,
    durationMs,
    exitCode,
  }));
  const artifact = {
    id: report.id,
    commit: report.commit,
    planHash: report.planHash,
    configHash: report.configHash,
    policy: report.policy,
    checks,
  };
  const filename = "shipwitness-report.json";
  const contents = JSON.stringify(artifact, null, 2) + "\n";
  const summaryDir = await mkdtemp(
    join(process.env.RUNNER_TEMP, "shipwitness-summary-"),
  );
  await writeFile(join(summaryDir, filename), contents);
  const sha256 = createHash("sha256").update(contents).digest("hex");
  await writeFile(
    join(summaryDir, "shipwitness-report.sha256"),
    `${sha256}  ${filename}\n`,
  );
  const pr = await pullRequestContext();
  const testedCommit = /^[a-f0-9]{40,64}$/u.test(report.commit)
    ? report.commit
    : "";
  const policy = report.policy.passed ? "passed" : "failed";
  const lines = [
    pr ? `## ShipWitness verification for PR #${pr.number}` : "## ShipWitness",
    "",
    `Run \`${report.id}\` · Release policy **${policy}**`,
    ...(pr ? [`PR head \`${pr.head}\``] : []),
    ...(testedCommit ? [`Verified checkout \`${testedCommit}\``] : []),
    ...(report.policy.unmet.length
      ? [
          `Unmet mandatory checks: ${report.policy.unmet.map((id) => `\`${id}\``).join(", ")}.`,
        ]
      : []),
    "",
    "| Check | Status | Elapsed (ms) |",
    "| --- | --- | ---: |",
  ];
  for (const { id, status, durationMs } of checks) {
    lines.push(`| \`${id}\` | ${status} | ${durationMs} |`);
    if (
      ["failed", "timeout", "error"].includes(status) ||
      report.policy.unmet.includes(id)
    )
      process.stdout.write(`::error::ShipWitness ${id}: ${status}\n`);
  }
  for (const id of report.policy.unmet.filter(
    (id) => !checks.some((check) => check.id === id),
  ))
    process.stdout.write(
      `::error::ShipWitness ${id}: mandatory check was omitted\n`,
    );
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  await appendFile(
    process.env.GITHUB_OUTPUT,
    `summary-dir=${summaryDir}\npolicy=${policy}\nverified-commit=${testedCommit}\n`,
  );
} catch {
  process.stdout.write(
    "::error::ShipWitness could not produce a verification report\n",
  );
  await appendFile(process.env.GITHUB_OUTPUT, "policy=unavailable\n");
  process.exitCode = 2;
}
