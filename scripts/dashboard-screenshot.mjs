import { mkdir, readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import AxeBuilder from "../packages/cli/node_modules/@axe-core/playwright/dist/index.mjs";
import { chromium } from "../packages/cli/node_modules/playwright/index.mjs";

async function checkAccessibility(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  if (violations.length)
    throw new Error(
      violations
        .map(
          (violation) =>
            `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`,
        )
        .join("\n"),
    );
}

const child = spawn(
  process.execPath,
  [
    "packages/cli/dist/cli.js",
    "-C",
    "examples/working",
    "dashboard",
    "--port",
    "0",
  ],
  { stdio: ["ignore", "pipe", "inherit"] },
);
const lines = createInterface({ input: child.stdout });
try {
  const [line] = await once(lines, "line");
  const url = line.match(/http:\/\/127\.0\.0\.1:\d+/u)?.[0];
  if (!url) throw new Error("Dashboard address unavailable");
  const browser = await chromium.launch({ chromiumSandbox: true });
  try {
    await mkdir("docs/assets", { recursive: true });
    const context = await browser.newContext({
      viewport: { width: 1360, height: 920 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    await page.getByRole("heading", { name: "Latest verification" }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await checkAccessibility(page);
    await page.screenshot({
      path: "docs/assets/dashboard.png",
      animations: "disabled",
    });
    const mobilePreview = process.argv[2];
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Toggle color theme" }).click();
    await page.locator("html[data-theme=dark]").waitFor({ state: "attached" });
    await page
      .getByRole("heading", { name: "Overview", exact: true })
      .waitFor();
    if (
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      )
    )
      throw new Error("Dashboard overflows the mobile viewport");
    await checkAccessibility(page);
    await page.getByRole("heading", { name: "Overview", exact: true }).click();
    if (mobilePreview)
      await page.screenshot({ path: mobilePreview, animations: "disabled" });
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page
      .getByRole("link", { name: "Failed checks", exact: true })
      .click();
    const empty = page.getByRole("status").filter({
      has: page.getByRole("heading", { name: "No matching checks" }),
    });
    await empty.getByText("Selected run", { exact: true }).waitFor();
    await empty
      .getByRole("definition")
      .filter({ hasText: "Failed checks" })
      .waitFor();
    await checkAccessibility(page);
    if (errors.length) throw new Error("Uncaught dashboard errors");
    const social = await browser.newPage({
      viewport: { width: 1280, height: 640 },
    });
    const mark = await readFile("apps/dashboard/public/mark.svg", "utf8");
    await social.setContent(`<!doctype html><html lang="en"><title>ShipWitness social preview</title><style>
      body{margin:0;background:#f7f6f2;color:#20211f;font-family:system-ui,sans-serif}
      main{margin:66px 76px;height:508px;display:grid;grid-template-columns:1fr 184px;grid-template-rows:96px 1fr 68px}
      .top{grid-column:span 2;border-bottom:1px solid #bab8ae;display:flex;align-items:center;justify-content:space-between;padding-bottom:21px}
      .top svg{width:72px;height:72px}
      .top span,.footer{font-family:ui-monospace,Consolas,monospace;font-size:19px}
      h1{align-self:center;grid-column:span 2;font-size:142px;font-weight:700;letter-spacing:-.055em;line-height:.95;margin:0 0 13px -6px}
      .footer{grid-column:span 2;border-top:1px solid #bab8ae;display:flex;align-items:center;justify-content:space-between}
      p{font-family:system-ui,sans-serif;font-size:28px;margin:0;letter-spacing:-.04em}
      .bar{height:7px;width:132px;background:#2449db;box-shadow:0 12px 0 #dedcd1;transform:translateY(-6px)}
    </style><main><div class="top">${mark}<span>LOCAL SOFTWARE VERIFICATION</span></div><h1>ShipWitness</h1><div class="footer"><p>AI writes. ShipWitness verifies.</p><span class="bar"></span></div></main></html>`);
    await social.screenshot({
      path: "docs/assets/social-preview.png",
      animations: "disabled",
    });
  } finally {
    await browser.close();
  }
} finally {
  lines.close();
  child.kill();
}
