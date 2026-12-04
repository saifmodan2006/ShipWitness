import { lstat, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { parseEnv } from "node:util";
import { z } from "zod";
import { browserChecks } from "./browser.js";
import { checks, skip, type Check, type Permissions } from "./checks.js";
import { gitSnapshot, redact, type Outcome } from "./execution.js";
import {
  detectProject,
  identifier,
  loadConfiguration,
  readWorkspace,
  sha256,
  workspacePath,
} from "./project.js";

export const registry = [...checks, ...browserChecks];
export const version = "0.2.0";
type Selection = {
  only?: string[];
  base?: string;
  mandatory?: string[];
  configurationFile?: string;
  isolation?: "docker" | "docker-install";
  incremental?: boolean;
};
export type Result = Outcome & {
  id: string;
  durationMs: number;
  evidenceHashes?: Record<string, string>;
};
export type Run = {
  schema: 2;
  id: string;
  startedAt: string;
  durationMs: number;
  version: string;
  commit: string | null;
  configHash: string;
  planHash: string;
  workspaceHash?: string;
  manager: string;
  frameworks: string[];
  changedFiles?: number;
  omittedChecks?: string[];
  results: Result[];
  requirements: { id: string; checks: string[]; passed: boolean }[];
  policy: { passed: boolean; unmet: string[] };
};

export function evaluatePolicy(results: Result[], mandatory: string[]) {
  const unmet = mandatory.filter(
    (id) =>
      !results.some((result) => result.id === id && result.status === "passed"),
  );
  return { passed: unmet.length === 0, unmet };
}

export async function planVerification(
  root: string,
  selection: Selection = {},
  extraChecks: Check[] = [],
) {
  const project = await detectProject(root);
  const { options, hash } = await loadConfiguration(
    project.root,
    selection.configurationFile,
  );
  const snapshot = await gitSnapshot(
    project.root,
    selection.base,
    selection.incremental,
  );
  if (selection.incremental && !snapshot.changed)
    throw new Error("Incremental verification requires --changed and --base");
  const workspaceHash =
    snapshot.head && snapshot.changed && selection.base === "HEAD"
      ? await fingerprint(project.root, snapshot.head, hash, snapshot.changed)
      : undefined;
  const available = new Map<string, Check>();
  for (const check of [...registry, ...extraChecks]) {
    identifier.parse(check.id);
    if (available.has(check.id)) throw new Error("Duplicate check ID");
    available.set(check.id, check);
  }
  const mandatory = [
    ...new Set([...options.mandatory, ...(selection.mandatory ?? [])]),
  ];
  for (const id of [
    ...mandatory,
    ...Object.values(options.requirements).flat(),
  ]) {
    if (!available.has(id))
      throw new Error("Unknown check in policy or requirements");
  }
  const ordered = new Map<string, Check>();
  function add(id: string, chain: string[] = []) {
    if (ordered.has(id)) return;
    if (chain.includes(id)) throw new Error("Check dependency cycle");
    const check = available.get(id);
    if (!check) throw new Error("Unknown check");
    for (const dependency of check.after ?? []) add(dependency, [...chain, id]);
    ordered.set(id, check);
  }
  for (const id of selection.only ?? [...available.keys()]) add(id);
  const omittedChecks: string[] = [];
  if (
    selection.incremental &&
    snapshot.atRepositoryRoot &&
    snapshot.changed?.length &&
    !selection.configurationFile &&
    (await canOmitScripts(
      project.root,
      snapshot.changed,
      options.incrementalIgnore ?? [],
    ))
  ) {
    const alwaysRun = new Set([
      ...mandatory,
      ...Object.values(options.requirements).flat(),
      ...[...ordered.values()].flatMap((check) => check.after ?? []),
    ]);
    const inputs = new Map(Object.entries(options.checkInputs ?? {}));
    for (const id of ordered.keys()) {
      const paths = inputs.get(id);
      if (!paths || alwaysRun.has(id)) continue;
      const affected = snapshot.changed.some((name) =>
        paths.some((path) => {
          const input = path.toLowerCase();
          const changed = name.toLowerCase();
          return changed === input || changed.startsWith(`${input}/`);
        }),
      );
      if (!affected) {
        ordered.delete(id);
        omittedChecks.push(id);
      }
    }
  }
  const steps = [...ordered.values()].map(({ id, effect, after }) => ({
    id,
    effect: effect ?? "read",
    after: after ?? [],
  }));
  const view = {
    manager: /^[a-z][a-z0-9-]{0,30}$/u.test(project.manager)
      ? project.manager
      : "unknown",
    frameworks: project.frameworks,
    commit: snapshot.head,
    changedFiles: snapshot.changed?.length,
    omittedChecks: selection.incremental ? omittedChecks : undefined,
    isolation: selection.isolation ?? "host",
    mandatory,
    steps,
    configHash: hash,
    workspaceHash,
  };
  return {
    project,
    options,
    snapshot,
    ordered,
    view: {
      ...view,
      hash: sha256(
        JSON.stringify({
          view,
          files: snapshot.changed,
          manifest: project.manifestHash,
        }),
      ),
    },
  };
}

async function canOmitScripts(
  root: string,
  changed: string[],
  ignore: string[],
) {
  const allowed = new Set(ignore);
  for (const name of changed) {
    if (
      !allowed.has(name) ||
      !name.includes("/") ||
      /(?:^|\/)(?:package\.json|[^/]*lock[^/]*|\.env[^/]*|tsconfig[^/]*|shipwitness\.json)$/iu.test(
        name,
      )
    )
      return false;
    try {
      if (!(await lstat(await workspacePath(root, name))).isFile())
        return false;
    } catch {
      return false;
    }
  }
  return true;
}

async function fingerprint(
  root: string,
  commit: string,
  config: string,
  changed: string[],
) {
  const files = changed.filter((name) => !name.startsWith(".shipwitness/"));
  if (files.length > 5_000) return undefined;
  let bytes = 0;
  const fingerprints = [];
  for (const name of files) {
    try {
      const data = await readWorkspace(root, name, 8_000_000);
      bytes += data.length;
      if (bytes > 100_000_000) return undefined;
      fingerprints.push([name, sha256(data)]);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return undefined;
      fingerprints.push([name, null]);
    }
  }
  return sha256(JSON.stringify({ commit, config, fingerprints }));
}

export async function verify(
  root: string,
  selection: Selection = {},
  permissions: Permissions = {},
  signal = new AbortController().signal,
  approvedHash?: string,
  extraChecks: Check[] = [],
): Promise<Run> {
  const plan = await planVerification(root, selection, extraChecks);
  if (permissions.dockerInstall && !permissions.docker)
    throw new Error("Docker installation requires Docker execution");
  if (approvedHash && approvedHash !== plan.view.hash)
    throw new Error("The verification plan changed since approval");
  const startedAt = new Date().toISOString();
  const start = performance.now();
  const id = randomUUID();
  const storage = await workspacePath(plan.project.root, ".shipwitness", true);
  await mkdir(storage, { recursive: true, mode: 0o700 });
  const relativeRun = `.shipwitness/${id}`;
  const runDirectory = await workspacePath(
    plan.project.root,
    relativeRun,
    true,
  );
  await mkdir(runDirectory, { mode: 0o700 });
  const results: Result[] = [];
  const completed = new Map<string, Result>();
  const active = new Map<string, Promise<void>>();
  const pending = new Map(plan.ordered);
  const secrets = Object.entries(process.env)
    .filter(
      ([name]) =>
        /secret|token|password|passwd|api[_-]?key|credential/iu.test(name) ||
        plan.options.environment.includes(name),
    )
    .flatMap(([, value]) => (value ? [value] : []));
  for (const file of new Set([".env", plan.options.environmentFile])) {
    const contents = await readWorkspace(plan.project.root, file).catch(
      () => undefined,
    );
    if (contents) {
      try {
        secrets.push(
          ...Object.values(parseEnv(contents.toString("utf8"))).filter(
            (value): value is string => Boolean(value),
          ),
        );
      } catch {
        /* Configuration validation reports unreadable files separately. */
      }
    }
  }
  const safe = (value: string) => redact(value, secrets).slice(0, 16_000);
  async function runCheck(check: Check): Promise<void> {
    const began = performance.now();
    const timeout = AbortSignal.timeout(plan.options.timeoutMs);
    const checkSignal = AbortSignal.any([timeout, signal]);
    const evidence = new Map<string, string>();
    let outcome: Outcome;
    try {
      if (signal.aborted)
        outcome = { status: "error", message: "Verification cancelled" };
      else if (
        check.after?.some(
          (dependency) => completed.get(dependency)?.status !== "passed",
        )
      )
        outcome = skip("A prerequisite did not pass");
      else if (
        (check.effect === "commands" || check.effect === "audit") &&
        !permissions.commands
      )
        outcome = skip("Project command approval is required");
      else if (permissions.docker && check.effect === "audit")
        outcome = skip(
          "Host package-manager auditing is unavailable in Docker mode",
        );
      else if (
        (check.effect === "network" ||
          check.effect === "browser" ||
          check.effect === "audit") &&
        !permissions.network
      )
        outcome = skip("Network approval is required");
      else {
        outcome = await check.run({
          project: plan.project,
          options: plan.options,
          signal: checkSignal,
          permissions,
          changed: plan.snapshot.changed,
          async saveEvidence(name, buffer) {
            checkSignal.throwIfAborted();
            if (
              !/^[a-z][a-z0-9-]{0,63}\.png$/u.test(name) ||
              buffer.length > 10_000_000
            )
              throw new Error("Invalid evidence");
            const path = await workspacePath(
              plan.project.root,
              `${relativeRun}/${name}`,
              true,
            );
            await writeFile(path, buffer, { flag: "wx", mode: 0o600 });
            evidence.set(name, sha256(buffer));
            return name;
          },
        });
      }
    } catch {
      // Exception strings can contain paths, source, credentials, or raw response values.
      outcome = {
        status: "error",
        message:
          "Check could not complete. Inspect its documented prerequisites and inputs.",
      };
    }
    if (signal.aborted)
      outcome = { status: "error", message: "Verification cancelled" };
    else if (timeout.aborted)
      outcome = { status: "timeout", message: "Check exceeded its time limit" };
    const result: Result = {
      id: check.id,
      status: outcome.status,
      durationMs: Math.round(performance.now() - began),
      message: safe(outcome.message),
      log: outcome.log ? safe(outcome.log) : undefined,
      exitCode: outcome.exitCode,
      toolVersion: outcome.toolVersion ? safe(outcome.toolVersion) : undefined,
      evidence: [...evidence.keys()],
      evidenceHashes: Object.fromEntries(evidence),
    };
    results.push(result);
    completed.set(check.id, result);
    active.delete(check.id);
  }
  while (pending.size || active.size) {
    for (const [id, check] of pending) {
      if (active.size === plan.options.concurrency) break;
      if (check.after?.some((dependency) => !completed.has(dependency)))
        continue;
      pending.delete(id);
      // Queue the check after inserting its promise, including synchronous skips.
      active.set(
        id,
        Promise.resolve().then(() => runCheck(check)),
      );
    }
    if (active.size) await Promise.race(active.values());
  }
  results.sort(
    (a, b) =>
      [...plan.ordered.keys()].indexOf(a.id) -
      [...plan.ordered.keys()].indexOf(b.id),
  );
  const run: Run = {
    schema: 2,
    id,
    startedAt,
    durationMs: Math.round(performance.now() - start),
    version,
    commit: plan.snapshot.head,
    configHash: plan.view.configHash,
    planHash: plan.view.hash,
    workspaceHash: plan.view.workspaceHash,
    manager: plan.view.manager,
    frameworks: plan.view.frameworks,
    changedFiles: plan.view.changedFiles,
    omittedChecks: plan.view.omittedChecks,
    results,
    requirements: Object.entries(plan.options.requirements).map(
      ([id, checks]) => ({
        id: safe(id),
        checks,
        passed: evaluatePolicy(results, checks).passed,
      }),
    ),
    policy: evaluatePolicy(results, plan.view.mandatory),
  };
  const file = await workspacePath(
    plan.project.root,
    `${relativeRun}/run.json`,
    true,
  );
  const serialized = JSON.stringify(run, null, 2);
  const checksum = await workspacePath(
    plan.project.root,
    `${relativeRun}/run.sha256`,
    true,
  );
  await writeFile(checksum, `${sha256(serialized)}\n`, {
    flag: "wx",
    mode: 0o600,
  });
  await writeFile(file, serialized, {
    flag: "wx",
    mode: 0o600,
  });
  return run;
}

export const runId = z.uuidv4();

export function exitStatus(run: Run): number {
  return run.policy.passed &&
    run.results.every(
      ({ status }) => status === "passed" || status === "skipped",
    ) &&
    run.results.some(({ status }) => status === "passed")
    ? 0
    : 1;
}
