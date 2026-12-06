# AI-generated pricing demo

Codex CLI returned the pricing function, intentionally defective implementation, and unchanged test from [the recorded prompt](generation-prompt.txt). The fixed implementation changes the rate from 200 to 250 cents per minute.

```sh
pnpm --filter shipwitness... run build
node scripts/demo.mjs
```

The demo runs an identical test against each implementation in a disposable project. ShipWitness must record a failed mandatory check and exit 1 before the fix, then record a passing check and exit 0 after the fix. The script verifies the run checksum before exporting each summary.

[Before evidence](../../benchmarks/demo/before.json) · [After evidence](../../benchmarks/demo/after.json)

The defect was requested deliberately to make the demonstration reproducible.

[Watch the terminal walkthrough](https://saifmodan2006.github.io/ShipWitness/demos.html#pricing-bug-walkthrough) to see the failed assertion, the fix, and both saved reports. To generate the [original 60-second recording](../../docs/assets/verification-demo.mp4), run `node scripts/render-demo.mjs` after installing Chromium and FFmpeg.
