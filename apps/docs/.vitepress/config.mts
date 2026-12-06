import { defineConfig } from "vitepress";
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export default defineConfig({
  title: "ShipWitness",
  description:
    "Run local software verification, inspect release evidence, and gate AI-written changes with the ShipWitness CLI, GitHub Action, and read-only MCP server.",
  base: "/ShipWitness/",
  sitemap: { hostname: "https://saifmodan2006.github.io/ShipWitness/" },
  vite: {
    publicDir: fileURLToPath(
      new URL("../../dashboard/public", import.meta.url),
    ),
  },
  async buildEnd({ outDir }) {
    const media = join(outDir, "media");
    await mkdir(media, { recursive: true });
    for (const filename of [
      "pricing-terminal-walkthrough.mp4",
      "required-check-demo.mp4",
    ]) {
      await copyFile(
        new URL(`../../../docs/assets/${filename}`, import.meta.url),
        join(media, filename),
      );
    }
  },
  head: [
    ["link", { rel: "icon", href: "/ShipWitness/mark.svg" }],
    [
      "meta",
      {
        property: "og:image",
        content:
          "https://raw.githubusercontent.com/saifmodan2006/ShipWitness/main/docs/assets/social-preview.png",
      },
    ],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
  ],
  themeConfig: {
    logo: "/mark.svg",
    nav: [
      { text: "Guide", link: "/getting-started" },
      { text: "Demos", link: "/demos" },
      { text: "Reference", link: "/configuration" },
    ],
    sidebar: [
      {
        text: "Using ShipWitness",
        items: [
          { text: "Install and verify", link: "/getting-started" },
          { text: "CLI reference", link: "/cli" },
          { text: "Configuration and frameworks", link: "/configuration" },
          { text: "Security and troubleshooting", link: "/security" },
        ],
      },
      {
        text: "Integrations",
        items: [
          { text: "MCP and agent skills", link: "/agents" },
          { text: "GitHub Actions", link: "/github-actions" },
          { text: "Check plugins", link: "/plugins" },
        ],
      },
    ],
    socialLinks: [
      { icon: "github", link: "https://github.com/saifmodan2006/ShipWitness" },
    ],
  },
});
