# Configuration and frameworks

Put `shipwitness.json` at the project root. Unknown settings produce an error.

## Incremental checks

Incremental mode may omit optional build, lint, typecheck and test scripts at the Git repository root. In `checkInputs`, list the files and directories each script depends on. In `incrementalIgnore`, list individual non-root files that are safe to change without running those scripts. Paths are relative to the repository root.

```json
{
  "mandatory": ["lint"],
  "incrementalIgnore": ["docs/release-notes.md"],
  "checkInputs": {
    "test": ["src", "tests", "shared", "config/test.json"]
  }
}
```

Review the plan before running the optional scripts that remain.

```sh
shipwitness verify --plan --incremental --changed --base HEAD
shipwitness verify --incremental --changed --base HEAD --approve
```

Plans and saved runs list omitted checks under `omittedChecks`. Mandatory checks, requirement-linked checks and prerequisites already in the plan stay selected. Changes outside the ignore list, deletions, alternate configurations, and common configuration and lockfile changes keep scripts selected. An incomplete `checkInputs` declaration alone cannot make an unclassified change eligible for omission. The completion gate rejects runs with omissions. Use a full plan for releases or for inputs Git cannot observe, such as ignored files, generated artifacts and external services.

```json
{
  "mandatory": ["build", "test", "api", "migrations"],
  "concurrency": 2,
  "timeoutMs": 120000,
  "minimumSeverity": "high",
  "environment": ["APP_URL"],
  "environmentFile": ".env",
  "api": [
    {
      "url": "http://127.0.0.1:4173/health",
      "status": 200,
      "fields": { "ready": "boolean" }
    }
  ],
  "deployment": [],
  "browser": {
    "url": "http://127.0.0.1:4173/",
    "selector": "main",
    "baseline": "baselines/desktop.png"
  },
  "migrations": ["db/001.sql"],
  "requirements": { "REQ-01": ["api", "test"] }
}
```

Start your application separately. Endpoint checks send GET requests without credentials and verify status and top-level JSON field types. Browser checks examine desktop and mobile overflow, uncaught page errors, and axe accessibility findings. The visual check compares the exact desktop PNG and stores a current screenshot. Review that image, then copy it manually to the configured baseline path when you intend to accept a change. Keep OS, browser version, fonts, viewport and fixture data stable.

The engine detects Next.js, Nuxt, SvelteKit, Astro, Vite, React, Vue, Express, Fastify and NestJS from the root manifest. Checks use project scripts rather than framework-specific build logic. The tested execution adapters are npm and pnpm. Yarn and Bun can be detected. An explicit package manager in the manifest takes precedence over lockfile inference.

Policies require each ID in `mandatory` to produce a passing result. Use `--mandatory` to add operator requirements without editing the file. Requirement mappings report whether every referenced check passed. Add mapped checks to `mandatory` to enforce a release gate.

## Verify packages in an npm monorepo

ShipWitness reads the manifest at the selected project root, rather than
automatically enumerating all npm workspaces. For example, start with this
disposable workspace (from an empty directory, using a POSIX shell):

```sh
mkdir -p packages/api packages/web
printf '%s\n' '{"name":"demo","private":true,"workspaces":["packages/*"]}' > package.json
printf '%s\n' '{"name":"demo-api","private":true,"scripts":{"test":"node --test"}}' > packages/api/package.json
printf '%s\n' '{"name":"demo-web","private":true,"scripts":{"test":"node --test"}}' > packages/web/package.json
printf '%s\n' 'const { test } = require("node:test"); test("api", () => {});' > packages/api/example.test.cjs
printf '%s\n' 'const { test } = require("node:test"); test("web", () => {});' > packages/web/example.test.cjs
```

With ShipWitness installed globally as described in
[Install and verify](./getting-started), run the following from the workspace
root. Initialize and review each package's own read-only plan before approving
its test script:

```sh
shipwitness -C packages/api init
shipwitness -C packages/web init
shipwitness -C packages/api verify --plan --only test
shipwitness -C packages/web verify --plan --only test
shipwitness -C packages/api verify --only test --approve --ci
shipwitness -C packages/web verify --only test --approve --ci
```

Each generated `shipwitness.json` marks the discovered `test` script mandatory.
Each package stores its own evidence and run records in
`packages/api/.shipwitness/<run-id>/` or `packages/web/.shipwitness/<run-id>/`.
Read those reports separately:

```sh
shipwitness -C packages/api report
shipwitness -C packages/web report
```

To demonstrate the release policy, deliberately omit the API's mandatory test:

```sh
shipwitness -C packages/api verify --only secrets --ci
```

Even if the secrets check passes, the command exits with code 1 and reports
`policy.passed: false` and `policy.unmet: ["test"]`, since the mandatory test has
no passing result in this run. Rerun the API test verification to produce new
passing evidence. A pass for one package does not satisfy another package's
policy; require both verification commands to succeed in your release workflow.

For real workspaces, install dependencies from the workspace root first. Review
the package scripts: approved npm scripts execute with the current user's
permissions and are not confined to their package directory in host mode.
