import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { build } from "esbuild";

const manifest = JSON.parse(
  await readFile(new URL("./package.json", import.meta.url), "utf8"),
);
await build({
  entryPoints: ["src/cli.ts"],
  outfile: "dist/cli.js",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  define: { SHIPWITNESS_VERSION: JSON.stringify(manifest.version) },
  external: Object.keys(manifest.dependencies),
});
await mkdir("dist", { recursive: true });
await rm(new URL("./dist/dashboard", import.meta.url), {
  recursive: true,
  force: true,
});
await cp("../../apps/dashboard/dist", "dist/dashboard", { recursive: true });
await cp("../../README.md", "./README.md");
await cp("../../LICENSE", "./LICENSE");
