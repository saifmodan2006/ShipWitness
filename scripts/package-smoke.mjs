import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execa } from "execa";

const root = await mkdtemp(join(tmpdir(), "shipwitness-package-"));
const npm = (args, cwd) => execa("npm", args, { cwd, stdio: "inherit" });
try {
  const pack = await execa(
    "npm",
    ["pack", "--json", "--pack-destination", root],
    { cwd: resolve("packages/cli") },
  );
  const [metadata] = JSON.parse(pack.stdout);
  const files = metadata.files.map(({ path }) => path);
  for (const path of [
    "dist/cli.js",
    "dist/dashboard/index.html",
    "dist/dashboard/mark.svg",
    "README.md",
    "LICENSE",
    "package.json",
  ]) {
    if (!files.includes(path)) throw new Error(`Missing package file: ${path}`);
  }
  if (
    files.some(
      (path) =>
        !/^(?:dist\/(?:cli\.js|dashboard\/(?:index\.html|mark\.svg|assets\/[a-zA-Z0-9_.-]+))|README\.md|LICENSE|package\.json)$/u.test(
          path,
        ),
    )
  ) {
    throw new Error("Unexpected package contents");
  }
  const consumer = join(root, "consumer");
  await mkdir(consumer);
  const { version } = JSON.parse(
    await readFile("packages/cli/package.json", "utf8"),
  );
  await npm(
    [
      "install",
      "--ignore-scripts",
      "--engine-strict",
      join(root, `shipwitness-${version}.tgz`),
    ],
    consumer,
  );
  const cli = join(consumer, "node_modules", "shipwitness", "dist", "cli.js");
  const invoke = (...args) =>
    spawnSync(process.execPath, [cli, "-C", consumer, ...args], {
      encoding: "utf8",
    });
  const run = invoke("--version");
  if (run.status !== 0 || run.stdout.trim() !== version)
    throw new Error("Installed CLI did not report the expected version");
  await writeFile(
    join(consumer, "shipwitness.json"),
    '{"mandatory":["secrets"]}',
  );
  const verification = invoke("verify", "--only", "secrets", "--ci");
  if (
    verification.status !== 0 ||
    !JSON.parse(verification.stdout).policy.passed
  )
    throw new Error("Installed CLI failed the verification smoke test");
  const integrity = invoke("report", "--verify-integrity");
  if (integrity.status !== 0 || !JSON.parse(integrity.stdout).verified)
    throw new Error("Installed CLI failed the integrity smoke test");
  console.log(
    `Installed ShipWitness ${version} from its packed tarball and verified a fresh project`,
  );
} finally {
  await rm(root, { recursive: true, force: true });
}
