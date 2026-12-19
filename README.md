# ShipWitness

**AI writes. ShipWitness verifies.**

[![npm version](https://img.shields.io/npm/v/shipwitness)](https://www.npmjs.com/package/shipwitness)
[![npm monthly downloads](https://img.shields.io/npm/dm/shipwitness)](https://www.npmjs.com/package/shipwitness)
[![MIT License](https://img.shields.io/github/license/saifmodan2006/ShipWitness)](LICENSE)
[![Cross-platform CI](https://github.com/saifmodan2006/ShipWitness/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/saifmodan2006/ShipWitness/actions/workflows/ci.yml)
[![Documentation](https://github.com/saifmodan2006/ShipWitness/actions/workflows/docs.yml/badge.svg?branch=main)](https://saifmodan2006.github.io/ShipWitness/)

ShipWitness runs software verification locally and records the evidence behind a release decision. Use it to check a project before merging, deploying, or claiming a task is complete.

![ShipWitness dashboard showing three passing checks, two skipped checks, and two verified requirements from the working example](docs/assets/dashboard.png)

## Quick start

Requires Node.js 22.23.5 or later on the 22 line, or Node.js 24 or later. Install ShipWitness from npm, then run the first check in a project directory. The [GitHub release](https://github.com/saifmodan2006/ShipWitness/releases/tag/v0.2.0) also provides the tarball and its checksum.

Try the first check from a project directory without a global install.

```sh
npx --yes shipwitness@0.2.0 verify --only secrets
```

For repeated use, install the CLI globally.

```sh
npm install --global shipwitness@0.2.0
shipwitness verify --only secrets
```

To build from source, use pnpm 11.25.0.

```sh
git clone https://github.com/saifmodan2006/ShipWitness.git
cd ShipWitness
pnpm install --frozen-lockfile
pnpm --filter shipwitness... run build
node packages/cli/dist/cli.js -C examples/working verify --plan
node packages/cli/dist/cli.js -C examples/working verify --approve --only build,test,secrets
node packages/cli/dist/cli.js -C examples/working dashboard
```

From a project with ShipWitness installed, `shipwitness verify --only secrets` records a first run without starting your app or running its scripts. Use `shipwitness init` to discover scripts and set mandatory checks. Review `shipwitness verify --plan` before approving scripts.

Run the intentionally broken fixture to see failing build, test, environment and migration checks.

```sh
node packages/cli/dist/cli.js -C examples/broken verify --approve --only build,test,environment,migrations --ci
```

## What it verifies

| Area                    | Evidence                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| Project scripts         | npm and pnpm build, lint, type-check and test output, exit codes and timings                |
| Environment and API     | Missing variable names, HTTP status and JSON field type checks                              |
| Browser and visual      | Desktop and mobile overflow, axe findings, page errors and exact PNG comparison             |
| Security and migrations | Local credential signatures, package-manager advisories and SQL risk patterns               |
| Release decisions       | Mandatory checks, requirement mappings, Git-aware secret scanning and saved run comparisons |

The CLI, dashboard, MCP server, and GitHub Action share the same engine and run format.

The read-only MCP launcher is available through the [official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.saifmodan2006%2Fshipwitness/versions/0.2.0). Set `SHIPWITNESS_PROJECT_ROOT` to the absolute path of the workspace you want it to inspect. Run `shipwitness setup-agent` to preview a workspace configuration.

Find the CI Action on [GitHub Marketplace](https://github.com/marketplace/actions/shipwitness) and the MCP server on [Glama](https://glama.ai/mcp/servers/saifmodan2006/ShipWitness).

[![ShipWitness MCP server](https://mcprush.com/badge/shipwitness-mcp/card.svg)](https://mcprush.com/to/shipwitness-mcp?ref=badge)

The [ShipWitness verification skill](https://www.skills.sh/saifmodan2006/shipwitness/shipwitness-verification) is available on skills.sh.

```mermaid
flowchart LR
    CLI[CLI] --> Engine[Verification engine]
    MCP[Stdio MCP] --> Engine
    Action[GitHub Action] --> CLI
    Engine --> Checks[Checks and trusted plugins]
    Checks --> Policy[Evidence and release policy]
    Policy --> Runs[(Local JSON and screenshots)]
    Runs --> Reports[JSON and HTML reports]
    Runs --> Dashboard[Loopback dashboard]
```

## Security and limits

Preview plans before approving scripts or network requests. Approved scripts run with the current user's permissions. Use an isolated disposable environment for untrusted projects. Secret and migration checks are heuristic. A skipped mandatory check fails the release policy. See [SECURITY.md](SECURITY.md).

Use `--docker` to execute npm checks in disposable Linux containers with the network disabled during script execution. Use `shipwitness report --share` for a summary without logs or images, and `shipwitness report --verify-integrity` to verify the stored SHA-256 hashes.

Read the [documentation site](https://saifmodan2006.github.io/ShipWitness/) for the CLI, Docker mode, configuration, agent hooks, GitHub Actions, and plugin integration. See [release instructions](RELEASE.md) and [contributor setup](CONTRIBUTING.md).

See the [measured benchmarks and test coverage](BENCHMARKS.md). MIT licensed.

## ProofShip AI integration

[ProofShip AI](https://saifmodan2006.github.io/proofship-demo/) complements ShipWitness engineering checks with reviewed browser acceptance comparisons. Its local v2.1 beta bridge reads native ShipWitness v0.2.0 run evidence, verifies the run checksum and available PNG hashes, and combines that evidence with a matching ProofShip acceptance plan, report and reviewer-selected check policy. A failed or missing mandatory check, acceptance regression or candidate revision mismatch blocks review.

Follow the [integration setup](https://github.com/saifmodan2006/proofship-demo#combine-shipwitness-and-proofship-evidence). The bridge runs locally and requires no paid API. Review-ready is not deployment approval: the operator must independently verify that the candidate artifacts actually came from the declared revision. Never publish raw logs or private evidence. ShipWitness remains an independently usable MIT-licensed CLI.

## Verification demos

- [Watch the pricing bug terminal walkthrough](https://saifmodan2006.github.io/ShipWitness/demos.html#pricing-bug-walkthrough) to see the failed assertion, the one-line fix, and both saved reports. Follow the [pricing demo instructions](examples/ai-generated/README.md) to reproduce the runs.
- [Watch the required check walkthrough](https://saifmodan2006.github.io/ShipWitness/demos.html#skipped-mandatory-check) to see a successful build with a skipped mandatory test. ShipWitness blocks the release until the test script is configured and the same verification command passes.

From the repository root, build the CLI and run the required check demo.

```sh
pnpm --filter shipwitness... run build
node scripts/demo-required-check.mjs
```

The script prints a temporary project path. Open `before.html` and `after.html` there to see both checks and the release decision. The run records and their checksums are saved under `.shipwitness/` in that project.

If you try ShipWitness on your own project, share your setup and observations in the [independent testing discussion](https://github.com/saifmodan2006/ShipWitness/discussions/5).

![60-second replay of a failed ShipWitness run and a successful rerun after the fix](docs/assets/verification-demo.gif)
