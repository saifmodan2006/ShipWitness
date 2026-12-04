# Verification benchmark

Measured on Windows x64 (build 10.0.26300), Node.js 24.21.0, on December 3, 2026. The script uses a fresh CLI process per measurement, discards one warm-up per scenario, validates the JSON and exit code, then reports five samples. Timings include process startup and package-manager work. Other development checks were running on the same machine.

| Scenario                                                            | Expected exit |   Median |    Sample range |
| ------------------------------------------------------------------- | ------------: | -------: | --------------: |
| Plan built-in checks                                                |             0 | 2,144 ms |  2,067–2,866 ms |
| Working fixture with npm build, test and secret scan                |             0 | 8,006 ms | 6,858–10,822 ms |
| Broken fixture with build, test, environment and migration failures |             1 | 7,877 ms |  4,902–9,201 ms |

Reproduce after building with `node scripts/benchmark.mjs`.

## Test evidence

The 0.1.1 Windows suite passed 26 tests with Chromium enabled. The instrumented core measured 90.87% line coverage and 83.20% branch coverage, including the Docker adapter tests. The CLI process tests exercised dashboard routes, MCP negotiation, plan authorization and completion-gate invalidation. The package smoke test installed the candidate tarball and verified a fresh project. The GitHub CI matrix runs the same test suite on Linux, macOS and Windows, and runs an additional real Docker smoke test on Linux.

Set `SHIPWITNESS_BROWSER_TESTS=1` and run `pnpm coverage` to reproduce the test run. Browse the GitHub Actions runs for results from hosted runner environments.

## Public application corpus

The [isolated benchmark](https://github.com/saifmodan2006/ShipWitness/actions/runs/47067778810) ran 40 disposable, offline Linux containers. It tested clean and injected controls on 20 public reference applications from TodoMVC and Next.js. [Raw per-case results](benchmarks/public-results.json) include every source revision, status, exit code, and wall time.

| Observation                                       | Measured result |
| ------------------------------------------------- | --------------: |
| Clean controls that passed all selected checks    |         16 / 20 |
| Clean controls with an inconclusive secret scan   |          4 / 20 |
| Injected controls with all three defects detected |         20 / 20 |
| Incorrect failing statuses on clean controls      |      0 observed |
| Median wall time per clean control                |          904 ms |
| Median wall time per injected control             |          893 ms |

The injected defects were a missing environment key, destructive SQL, and a synthetic credential-shaped string. The clean controls use the upstream source plus safe counterparts. The benchmark did not run the upstream build scripts or verify the apps' business behavior. The four inconclusive scans are coverage gaps and are counted separately from false positives.

Reproduce on a Linux Docker runner using the public application benchmark workflow. The workflow builds the npm tarball, installs it once, mounts the package and source read-only, and verifies each copy with networking disabled.

### Version 0.1.1 public corpus rerun

The [expanded runner](https://github.com/saifmodan2006/ShipWitness/actions/runs/47113746782) covered 24 reference applications and 48 isolated invocations. All 24 clean controls passed, and all 24 injected controls detected the three seeded defects. Median wall time was 558 ms for clean controls and 554 ms for injected controls. The four inconclusive scans from 0.1.0 came from text files exceeding the 256 KB limit. ShipWitness now scans files up to 2 MB, with a 100 MB aggregate cap. The suite still measures static checks. The generated-code demo separately executes a real npm test script.

[Raw 0.1.1 corpus data](benchmarks/public-results-0.1.1.json)

## Controlled agent pilot

Codex CLI 0.162.1 with GPT-6.1-Sol reviewed a clean and a defective run through MCP. Each case was tested once with the verification skill installed in the disposable project and once without it, using the same prompt. The order was reversed for the defective case.

| Result across two tasks                                | Without skill | With skill |
| ------------------------------------------------------ | ------------: | ---------: |
| Correct answers backed by MCP                          |         2 / 2 |      2 / 2 |
| Defects correctly reported                             |         2 / 2 |      2 / 2 |
| False positives                                        |             0 |          0 |
| Provider-reported input tokens, including cached input |       109,764 |     93,629 |
| Provider-reported output tokens                        |           344 |        353 |
| Total wall time                                        |     36,581 ms |  35,568 ms |

[Raw Codex results](benchmarks/codex-review-results.json) · [Reproduction harness](scripts/benchmark-agents.mjs)

This pilot measures review of saved evidence. Automated Codex execution was denied by its approval policy. Claude Code discovered the project MCP configuration and required trust approval, and a separate inference attempt returned a provider connection error. No Claude performance comparison was scored. The sample is too small for a general claim about skill effectiveness.

### Version 0.1.1 Codex rerun

The rerun used the same two evidence-review tasks and alternated the order of the skill conditions across two repetitions. Each condition had four trials. Input tokens include cached input. The prompt instructed both conditions to use the same MCP tool, so this measures evidence review under a fixed workflow and provides limited evidence about how agents choose verification steps on their own.

| Result across four trials                              | Without skill | With skill |
| ------------------------------------------------------ | ------------: | ---------: |
| Correct answers backed by MCP                          |         4 / 4 |      4 / 4 |
| Defects correctly reported                             |         4 / 4 |      4 / 4 |
| False positives on clean controls                      |             0 |          0 |
| Provider-reported input tokens, including cached input |       186,410 |    187,864 |
| Provider-reported output tokens                        |           670 |        659 |
| Total wall time                                        |     64,518 ms |  62,514 ms |

[Raw 0.1.1 Codex results](benchmarks/codex-review-results-0.1.1.json)

### Maintenance compatibility rerun

Codex CLI 0.162.1 with GPT-6.1-Sol ran three repetitions of each of the same two saved-evidence cases on Windows. Each repetition ran once per skill condition in alternating order. Setup and skill installation are excluded from elapsed time. Input token totals include cached input. Results require a completed MCP `get_run` call and correct values for both checks.

| Result across six trials                               | Without skill | With skill |
| ------------------------------------------------------ | ------------: | ---------: |
| Correct answers backed by MCP                          |         6 / 6 |      5 / 6 |
| Correctly reported seeded defects                      |         6 / 6 |      6 / 6 |
| False positives among recognized clean controls        |             0 |          0 |
| Provider-reported input tokens, including cached input |       335,149 |    305,748 |
| Provider-reported output tokens                        |         1,141 |      1,172 |
| Total wall time                                        |    133,965 ms | 130,400 ms |

One clean trial with the skill could not use the MCP server and was scored unsuccessful. The sample size, missing connection in one trial, and fixed tool prompt limit any inference about skill effectiveness.

[Raw maintenance Codex results](benchmarks/codex-review-maintenance.json)

Claude Code 2.1.302 separately connected to the published CLI over stdio. All four model trials timed out at the 65-second limit before yielding a scored answer or tool call. Timing includes client startup and provider wait, so those rows show uncompleted sessions. They do not support a skill comparison. [Raw maintenance Claude Code results](benchmarks/claude-review-maintenance.json)

### Version 0.2.0 candidate Codex rerun

On December 4, 2026, Codex CLI 0.162.1 with GPT-6.1-Sol reviewed the same clean and defective fixtures using the candidate's read-only MCP server. Each condition had four trials. The harness pinned the skill to the full Git revision in the raw data. Installation and fixture setup are outside the measured wall time.

| Result across four trials                              | Without skill | With skill |
| ------------------------------------------------------ | ------------: | ---------: |
| Correct answers backed by MCP                          |         4 / 4 |      4 / 4 |
| Correctly reported seeded defects                      |         4 / 4 |      4 / 4 |
| False positives on clean controls                      |             0 |          0 |
| Provider-reported input tokens, including cached input |       197,323 |    197,681 |
| Provider-reported output tokens                        |           726 |        804 |
| Total wall time                                        |     80,752 ms |  74,713 ms |

Both conditions used the same evidence-read prompt and completed every trial. This sample measures a fixed review workflow on two fixtures. It gives limited evidence about performance on new tasks or other agents.

[Raw 0.2.0 candidate Codex results](benchmarks/codex-review-results-0.2.0.json) · [Reproduction harness](scripts/benchmark-agents.mjs)

## Incremental verification smoke

This measurement predates the final release review. The release also requires the changed file to be explicitly listed in `incrementalIgnore`.

On Windows, a disposable Git fixture had one changed file under `docs/`. ShipWitness ran the mandatory secret check and a synthetic npm test that waited 300 ms. The test's only declared input was the unchanged `test.cjs` file. I alternated the six measured invocations between the changed-file plan and the same plan with `--incremental`.

| Mode                     | Wall times (ms)     | Median (ms) | Optional tests run |
| ------------------------ | ------------------- | ----------: | -----------------: |
| Changed-file plan        | 6,242, 5,345, 6,964 |       6,242 |              3 / 3 |
| Changed-file incremental | 2,995, 2,491, 2,634 |       2,634 |              0 / 3 |

The mandatory secret check passed in all six runs. This fixture shows that declared inputs can omit a script and its npm launch overhead. The timings are specific to the fixture and machine.
