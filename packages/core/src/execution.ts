import { execa } from "execa";
import { stripVTControlCharacters } from "node:util";
import { join } from "node:path";

export type Status = "passed" | "failed" | "skipped" | "error" | "timeout";
export type Outcome = {
  status: Status;
  message: string;
  exitCode?: number;
  log?: string;
  evidence?: string[];
  toolVersion?: string;
};

export function redact(input: string, values: string[] = []): string {
  let output = stripVTControlCharacters(input);
  const variants = new Set<string>();
  for (const value of values) {
    if (value.length < 4) continue;
    variants.add(value);
    variants.add(JSON.stringify(value).slice(1, -1));
    variants.add(new URLSearchParams([["v", value]]).toString().slice(2));
    const encoded = Buffer.from(value).toString("base64");
    if (value.length >= 8) {
      variants.add(encoded);
      variants.add(Buffer.from(value).toString("base64url"));
    }
  }
  for (const value of [...variants].sort((a, b) => b.length - a.length)) {
    output = output.replaceAll(value, "[REDACTED]");
  }
  return output
    .replace(
      /-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*/gu,
      "[REDACTED PRIVATE KEY]",
    )
    .replace(
      /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|sk-[A-Za-z0-9_-]{20,})\b/gu,
      "[REDACTED]",
    )
    .replace(/(\bauthorization\s*[:=]\s*)[^\r\n]+/giu, "$1[REDACTED]")
    .replace(
      /(\b(?:proxy-authorization|cookie|set-cookie)\s*:\s*)[^\r\n]+/giu,
      "$1[REDACTED]",
    )
    .replace(
      /(["']?[\w.-]*(?:secret|token|password|passwd|api[_-]?key|private[_-]?key|credential)[\w.-]*["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\r\n,}]+)/giu,
      "$1[REDACTED]",
    )
    .replace(/(https?:\/\/)[^/\s]+:[^/@\s]+@/giu, "$1[REDACTED]@");
}

export async function command(
  executable: "git" | "npm" | "pnpm",
  args: string[],
  cwd: string,
  signal: AbortSignal,
  timeout: number,
) {
  const allowed =
    /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMFILES|PROGRAMDATA)$/iu;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => allowed.test(key)),
  );
  signal.throwIfAborted();
  const windows = process.platform === "win32";
  const deadline = AbortSignal.timeout(timeout);
  const stop = AbortSignal.any([deadline, signal]);
  const subprocess = execa(executable, args, {
    cwd,
    env: {
      ...env,
      CI: "true",
      NO_COLOR: "1",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
      GIT_OPTIONAL_LOCKS: "0",
    },
    extendEnv: false,
    shell: false,
    reject: false,
    detached: !windows,
    cleanup: true,
    maxBuffer: 512_000,
  });
  async function terminate() {
    if (!subprocess.pid) return;
    if (!windows) {
      try {
        process.kill(-subprocess.pid, "SIGKILL");
      } catch {
        subprocess.kill("SIGKILL");
      }
      return;
    }
    try {
      await execa(
        join(
          process.env.SystemRoot ?? "C:\\Windows",
          "System32",
          "taskkill.exe",
        ),
        ["/F", "/T", "/PID", String(subprocess.pid)],
        { extendEnv: false, env, shell: false, timeout: 3_000, reject: false },
      );
    } finally {
      if (subprocess.exitCode === null && subprocess.signalCode === null)
        subprocess.kill("SIGKILL");
    }
  }
  let cleanup: Promise<void> | undefined;
  const cancel = () => {
    cleanup = terminate()
      .catch(() => subprocess.kill("SIGKILL"))
      .then(() => undefined);
  };
  stop.addEventListener("abort", cancel, { once: true });
  if (stop.aborted) cancel();
  try {
    const result = await subprocess;
    return { ...result, timedOut: deadline.aborted || result.timedOut };
  } finally {
    stop.removeEventListener("abort", cancel);
    await cleanup;
  }
}

export async function gitSnapshot(
  root: string,
  base?: string,
  checkRoot = false,
) {
  if (
    base &&
    (!/^[A-Za-z0-9_][A-Za-z0-9_./~^@{}-]{0,199}$/u.test(base) ||
      base.includes(".."))
  ) {
    throw new Error("Invalid Git base reference");
  }
  const git = (args: string[]) =>
    command(
      "git",
      [
        "--no-pager",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.untrackedCache=false",
        ...args,
      ],
      root,
      AbortSignal.timeout(10_000),
      10_000,
    );
  const commit = await git(["rev-parse", "--verify", "HEAD"]);
  const head =
    commit.exitCode === 0 && /^[a-f0-9]{40,64}$/u.test(commit.stdout)
      ? commit.stdout
      : null;
  if (!base) return { head, changed: undefined };
  if (!head)
    throw new Error(
      "Changed verification requires a Git working tree with a commit",
    );
  const filters = await git([
    "config",
    "--includes",
    "--name-only",
    "--get-regexp",
    "^filter\\.",
  ]);
  if (filters.exitCode !== 1)
    throw new Error(
      "Changed verification requires a Git checkout without configured filters",
    );
  const revision = await git([
    "rev-parse",
    "--verify",
    "--end-of-options",
    `${base}^{commit}`,
  ]);
  if (revision.exitCode !== 0 || !/^[a-f0-9]{40,64}$/u.test(revision.stdout))
    throw new Error("Git base does not resolve to a commit");
  const [diff, untracked, prefix] = await Promise.all([
    git([
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--relative",
      "--name-only",
      "-z",
      "--no-renames",
      revision.stdout,
      "--",
      ".",
    ]),
    git(["ls-files", "--others", "--exclude-standard", "-z", "--", "."]),
    checkRoot ? git(["rev-parse", "--show-prefix"]) : undefined,
  ]);
  if (diff.exitCode !== 0 || untracked.exitCode !== 0)
    throw new Error("Git could not enumerate changed files");
  return {
    head,
    atRepositoryRoot: prefix?.exitCode === 0 && prefix.stdout === "",
    changed: [
      ...new Set(
        `${diff.stdout}\0${untracked.stdout}`.split("\0").filter(Boolean),
      ),
    ].sort(),
  };
}
