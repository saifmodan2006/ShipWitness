import { lstat, open, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { z } from "zod";

export const identifier = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const variable = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/);
const endpoint = z
  .object({
    url: z.url({ protocol: /^https?$/ }),
    status: z.number().int().min(100).max(599).default(200),
    fields: z
      .record(
        z.string(),
        z.enum(["string", "number", "boolean", "object", "array", "null"]),
      )
      .default({}),
  })
  .strict();
export const configuration = z
  .object({
    mandatory: z.array(identifier).default([]),
    timeoutMs: z.number().int().min(100).max(600_000).default(120_000),
    concurrency: z.number().int().min(1).max(8).default(2),
    minimumSeverity: z
      .enum(["low", "moderate", "high", "critical"])
      .default("high"),
    environment: z.array(variable).default([]),
    environmentFile: z.string().min(1).default(".env"),
    api: z.array(endpoint).max(50).default([]),
    deployment: z.array(endpoint).max(50).default([]),
    browser: z
      .object({
        url: z.url({ protocol: /^https?$/ }),
        selector: z.string().min(1).optional(),
        baseline: z.string().min(1).optional(),
      })
      .strict()
      .optional(),
    migrations: z.array(z.string().min(1)).default([]),
    checkInputs: z
      .object({
        build: z
          .array(z.string().regex(/^[\w.-]+(?:\/[\w.-]+)*$/u))
          .min(1)
          .optional(),
        lint: z
          .array(z.string().regex(/^[\w.-]+(?:\/[\w.-]+)*$/u))
          .min(1)
          .optional(),
        typecheck: z
          .array(z.string().regex(/^[\w.-]+(?:\/[\w.-]+)*$/u))
          .min(1)
          .optional(),
        test: z
          .array(z.string().regex(/^[\w.-]+(?:\/[\w.-]+)*$/u))
          .min(1)
          .optional(),
      })
      .strict()
      .optional(),
    requirements: z
      .record(
        z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/),
        z.array(identifier).min(1),
      )
      .default({}),
  })
  .strict();
export type Configuration = z.infer<typeof configuration>;

export function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

// Reject symlinks even when their destinations are inside the workspace.
export async function workspacePath(
  root: string,
  file: string,
  allowMissingLeaf = false,
): Promise<string> {
  const parts = file.split(/[\\/]/u);
  if (
    isAbsolute(file) ||
    parts.some(
      (part) =>
        !part ||
        part === "." ||
        part === ".." ||
        part.includes(":") ||
        part.includes("\0"),
    )
  ) {
    throw new Error("Expected a relative workspace path");
  }
  const canonicalRoot = await realpath(root);
  let current = canonicalRoot;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    try {
      const info = await lstat(current);
      if (info.isSymbolicLink()) throw new Error("Symlinks are not allowed");
      const directory = index < parts.length - 1;
      if (
        directory ? !info.isDirectory() : !(info.isFile() || info.isDirectory())
      ) {
        throw new Error("Unexpected workspace file type");
      }
      const difference = relative(canonicalRoot, await realpath(current));
      if (
        difference === ".." ||
        difference.startsWith(`..${sep}`) ||
        isAbsolute(difference)
      ) {
        throw new Error("Path escapes the workspace");
      }
    } catch (error) {
      if (allowMissingLeaf && index === parts.length - 1 && missing(error))
        return current;
      throw error;
    }
  }
  return current;
}

export async function readWorkspace(
  root: string,
  file: string,
  limit = 1_000_000,
): Promise<Buffer> {
  const path = await workspacePath(root, file);
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > limit)
    throw new Error("Expected a regular file within the size limit");
  const flags =
    constants.O_RDONLY |
    (process.platform === "win32"
      ? 0
      : constants.O_NOFOLLOW | constants.O_NONBLOCK);
  const handle = await open(path, flags);
  try {
    const opened = await handle.stat();
    if (
      !opened.isFile() ||
      opened.dev !== stat.dev ||
      opened.ino !== stat.ino ||
      opened.size !== stat.size
    ) {
      throw new Error("Workspace file changed before it could be read");
    }
    const data = Buffer.allocUnsafe(opened.size + 1);
    let length = 0;
    while (length < data.length) {
      const { bytesRead } = await handle.read(
        data,
        length,
        data.length - length,
        length,
      );
      if (!bytesRead) break;
      length += bytesRead;
    }
    const finished = await handle.stat();
    if (
      length !== opened.size ||
      finished.mtimeMs !== opened.mtimeMs ||
      finished.size !== opened.size
    ) {
      throw new Error("Workspace file changed while being read");
    }
    return data.subarray(0, length);
  } finally {
    await handle.close();
  }
}

const manifest = z.object({
  scripts: z.record(z.string(), z.string()).default({}),
  dependencies: z.record(z.string(), z.string()).default({}),
  devDependencies: z.record(z.string(), z.string()).default({}),
  packageManager: z.string().optional(),
});
const lockfiles = [
  ["pnpm", "pnpm-lock.yaml"],
  ["npm", "package-lock.json"],
  ["npm", "npm-shrinkwrap.json"],
  ["yarn", "yarn.lock"],
  ["bun", "bun.lock"],
  ["bun", "bun.lockb"],
] as const;
export type Project = {
  root: string;
  frameworks: string[];
  manager: string;
  scripts: string[];
  lockfiles: string[];
  manifestHash: string;
};

export async function detectProject(path: string): Promise<Project> {
  const root = await realpath(resolve(path));
  if (!(await lstat(root)).isDirectory())
    throw new Error("Project root must be a directory");
  const bytes = await readWorkspace(root, "package.json").catch(
    (error: unknown) => {
      if (missing(error)) return Buffer.from("{}");
      throw error;
    },
  );
  const pkg = manifest.parse(JSON.parse(bytes.toString("utf8")));
  const found = [];
  for (const [manager, file] of lockfiles) {
    try {
      const lock = await workspacePath(root, file);
      if (!(await lstat(lock)).isFile())
        throw new Error("Lockfile must be a regular file");
      found.push({ manager, file });
    } catch (error) {
      if (!missing(error)) throw error;
    }
  }
  const inferred = new Set(found.map(({ manager }) => manager));
  const declared = pkg.packageManager?.match(/^([a-z][a-z0-9-]*)@/u)?.[1];
  const manager =
    declared ??
    (inferred.size > 1 ? "ambiguous" : (found[0]?.manager ?? "npm"));
  const dependencies = { ...pkg.dependencies, ...pkg.devDependencies };
  const frameworks = [
    "next",
    "nuxt",
    "@sveltejs/kit",
    "astro",
    "vite",
    "react",
    "vue",
    "express",
    "fastify",
    "@nestjs/core",
  ].filter((name) => Object.hasOwn(dependencies, name));
  return {
    root,
    frameworks,
    manager,
    scripts: Object.keys(pkg.scripts),
    lockfiles: found.map(({ file }) => file),
    manifestHash: sha256(bytes),
  };
}

export function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export async function loadConfiguration(
  root: string,
  explicit?: string,
): Promise<{ options: Configuration; hash: string }> {
  const raw = await readWorkspace(root, explicit ?? "shipwitness.json").catch(
    (error: unknown) => {
      if (missing(error)) {
        if (explicit !== undefined)
          throw new Error("The requested configuration file does not exist");
        return Buffer.from("{}");
      }
      throw error;
    },
  );
  const options = configuration.parse(JSON.parse(raw.toString("utf8")));
  return { options, hash: sha256(JSON.stringify(options)) };
}
