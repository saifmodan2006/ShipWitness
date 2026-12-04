import { readdir } from "node:fs/promises";
import { z } from "zod";
import { runId } from "./engine.js";
import { missing, readWorkspace, sha256, workspacePath } from "./project.js";

const resultSchema = z.object({
  id: z.string(),
  status: z.enum(["passed", "failed", "skipped", "error", "timeout"]),
  durationMs: z.number(),
  message: z.string(),
  log: z.string().optional(),
  exitCode: z.number().optional(),
  toolVersion: z.string().optional(),
  evidence: z.array(z.string()).optional(),
  evidenceHashes: z
    .record(z.string(), z.string().regex(/^[a-f0-9]{64}$/u))
    .optional(),
});
const runSchema = z.object({
  schema: z.union([z.literal(1), z.literal(2)]),
  id: runId,
  startedAt: z.iso.datetime(),
  durationMs: z.number(),
  version: z.string(),
  commit: z.string().nullable(),
  configHash: z.string(),
  planHash: z.string(),
  workspaceHash: z.string().optional(),
  manager: z.string(),
  frameworks: z.array(z.string()),
  changedFiles: z.number().optional(),
  omittedChecks: z.array(z.string()).optional(),
  results: z.array(resultSchema),
  requirements: z.array(
    z.object({
      id: z.string(),
      checks: z.array(z.string()),
      passed: z.boolean(),
    }),
  ),
  policy: z.object({ passed: z.boolean(), unmet: z.array(z.string()) }),
});
export type StoredRun = z.infer<typeof runSchema>;

export async function readRun(root: string, id: string): Promise<StoredRun> {
  const directory = `.shipwitness/${runId.parse(id)}`;
  const bytes = await readWorkspace(root, `${directory}/run.json`, 4_000_000);
  const run = runSchema.parse(JSON.parse(bytes.toString("utf8")));
  const checksum = await readWorkspace(
    root,
    `${directory}/run.sha256`,
    128,
  ).catch((error: unknown) => {
    if (run.schema === 1 && missing(error)) return undefined;
    throw error;
  });
  if (checksum && checksum.toString("ascii") !== `${sha256(bytes)}\n`)
    throw new Error("Run integrity check failed");
  if (run.id !== id) throw new Error("Run ID does not match its directory");
  return run;
}

export async function listRuns(root: string): Promise<StoredRun[]> {
  const directory = await workspacePath(root, ".shipwitness", true);
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    (error: unknown) => {
      if (missing(error)) return [];
      throw error;
    },
  );
  const ids = entries.filter(
    (entry) => entry.isDirectory() && runId.safeParse(entry.name).success,
  );
  const runs = [];
  for (const { name } of ids) {
    try {
      runs.push(await readRun(root, name));
    } catch {
      continue;
    } // An incomplete or corrupted run does not hide valid runs.
  }
  return runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function readEvidence(
  root: string,
  id: string,
  name: string,
): Promise<Buffer> {
  if (!/^[a-z][a-z0-9-]{0,63}\.png$/u.test(name))
    throw new Error("Invalid evidence name");
  const run = await readRun(root, id);
  const reference = run.results.find((result) =>
    result.evidence?.includes(name),
  );
  if (!reference) throw new Error("Evidence is not referenced by this run");
  const image = await readWorkspace(
    root,
    `.shipwitness/${id}/${name}`,
    10_000_000,
  );
  if (image.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
    throw new Error("Invalid PNG evidence");
  if (run.schema === 2 && reference.evidenceHashes?.[name] !== sha256(image))
    throw new Error("Evidence integrity check failed");
  return image;
}

export async function verifyRunIntegrity(root: string, id: string) {
  const run = await readRun(root, id);
  if (run.schema === 1)
    throw new Error("Legacy runs have no integrity manifest");
  const evidence = [
    ...new Set(run.results.flatMap((result) => result.evidence ?? [])),
  ];
  for (const name of evidence) await readEvidence(root, id, name);
  return {
    id,
    algorithm: "sha256",
    verified: true,
    evidenceFiles: evidence.length,
  };
}

export function shareSummary(run: StoredRun) {
  return {
    id: run.id,
    schema: run.schema,
    version: run.version,
    commit: run.commit,
    configHash: run.configHash,
    planHash: run.planHash,
    policy: run.policy,
    results: run.results.map(({ id, status, durationMs, exitCode }) => ({
      id,
      status,
      durationMs,
      exitCode,
    })),
  };
}

export function compareRuns(previous: StoredRun, current: StoredRun) {
  const from = new Map(previous.results.map((result) => [result.id, result]));
  const to = new Map(current.results.map((result) => [result.id, result]));
  return {
    previous: previous.id,
    current: current.id,
    sameConfig: previous.configHash === current.configHash,
    checks: [...new Set([...from.keys(), ...to.keys()])].map((id) => ({
      id,
      from: from.get(id)?.status ?? null,
      to: to.get(id)?.status ?? null,
      durationDeltaMs:
        from.has(id) && to.has(id)
          ? to.get(id)!.durationMs - from.get(id)!.durationMs
          : null,
    })),
  };
}

const escape = (value: string) =>
  value.replace(
    /[&<>"']/gu,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]!,
  );

export function htmlReport(run: StoredRun): string {
  const rows = run.results
    .map(
      (result) =>
        `<tr><th scope="row">${escape(result.id)}</th><td><span class="status ${result.status}">${result.status}</span></td><td class="time">${result.durationMs} ms</td><td>${escape(result.message)}${result.log ? `<details><summary>Log</summary><pre>${escape(result.log)}</pre></details>` : ""}${result.evidence?.length ? `<p>Evidence files: ${escape(result.evidence.join(", "))}</p>` : ""}</td></tr>`,
    )
    .join("");
  const requirements = run.requirements
    .map(
      (item) =>
        `<li>${escape(item.id)}: ${item.passed ? "passed" : "unmet"} (${escape(item.checks.join(", "))})</li>`,
    )
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>ShipWitness verification</title>
  <style>
    :root{color-scheme:light;--canvas:#f7f6f2;--paper:#fffefa;--wash:#eeede7;--line:#d9d7cd;--ink:#20211f;--muted:#595b56;--accent:#2449db;--good:#226347;--bad:#a62f39;--warn:#805700}
    @media(prefers-color-scheme:dark){:root{color-scheme:dark;--canvas:#181a20;--paper:#21242c;--wash:#2a2d37;--line:#3b404d;--ink:#edede9;--muted:#b7bcc7;--accent:#a8bbff;--good:#8cdbad;--bad:#ffa2a5;--warn:#e5c480}}
    body{font:1rem/1.5 system-ui,sans-serif;background:var(--canvas);color:var(--ink);margin:0}
    main{max-width:68rem;margin:auto;padding:clamp(1rem,5vw,3rem)}
    header{border-bottom:1px solid var(--line);padding-bottom:1rem}
    h1{font-size:clamp(2rem,6vw,3.5rem);letter-spacing:-.065em;line-height:1;margin:.45rem 0}
    h2{font-size:1.17rem;letter-spacing:-.02em;margin:1.8rem 0 .65rem}
    .brand{font-size:.85rem;font-weight:700;color:var(--accent)}
    .meta{font-size:.82rem;color:var(--muted);overflow-wrap:anywhere}
    .policy{background:var(--paper);border:1px solid var(--line);border-left:4px solid var(--accent);padding:1rem;margin:1.2rem 0}
    .policy h2{margin:0}.policy p{margin:.45rem 0 0;color:var(--muted)}
    .status{font-weight:650;color:var(--muted)}
    .passed{color:var(--good)}.failed,.error{color:var(--bad)}.timeout{color:var(--warn)}
    .table{overflow-x:auto;border:1px solid var(--line);background:var(--paper)}
    table{border-collapse:collapse;text-align:left;width:100%;font-size:.9rem}
    th,td{padding:.6rem .75rem;border-bottom:1px solid var(--line);vertical-align:top}
    thead{background:var(--wash)}tbody tr:last-child>*{border-bottom:0}
    .time{white-space:nowrap;font-variant-numeric:tabular-nums}
    details{margin-top:.4rem}summary{cursor:pointer;color:var(--accent)}
    pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--wash);padding:.6rem}
    :focus-visible{outline:2px solid var(--accent);outline-offset:3px}
  </style>
</head>
<body><main>
  <header><span class="brand">ShipWitness</span><h1>Verification report</h1>
    <p class="meta">Run <code>${run.id}</code> · <time datetime="${escape(run.startedAt)}">${escape(run.startedAt)}</time><br>Commit <code>${escape(run.commit ?? "unavailable")}</code> · ${run.durationMs} ms</p>
  </header>
  <section class="policy"><h2>Release policy <span class="status ${run.policy.passed ? "passed" : "failed"}">${run.policy.passed ? "passed" : "failed"}</span></h2>
  ${run.policy.unmet.length ? `<p>Unmet checks: ${escape(run.policy.unmet.join(", "))}</p>` : ""}
  </section>
  <h2>Checks</h2><div class="table" tabindex="0" role="region" aria-label="Check results">
  <table><thead><tr><th scope="col">Check</th><th scope="col">Status</th><th scope="col">Elapsed</th><th scope="col">Evidence summary</th></tr></thead><tbody>${rows}</tbody></table>
  </div><h2>Requirements</h2>${requirements ? `<ul>${requirements}</ul>` : '<p class="meta">No requirements mapped.</p>'}
</main></body></html>`;
}
