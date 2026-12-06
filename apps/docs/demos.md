---
title: ShipWitness verification demos
---

<script setup>
import { withBase } from 'vitepress'
</script>

# Verification demos

## Pricing bug walkthrough

A mandatory pricing test fails, the release blocks, and the saved report shows the assertion. After a one-line fix, the same test passes and ShipWitness records a second local report.

<video aria-label="ShipWitness pricing bug terminal walkthrough" controls playsinline preload="metadata" width="1920" height="1080" style="display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; background: #101426" :src="withBase('/media/pricing-terminal-walkthrough.mp4')">
  <a :href="withBase('/media/pricing-terminal-walkthrough.mp4')">Download the pricing walkthrough MP4</a>
</video>

[Reproduce the pricing demo](https://github.com/saifmodan2006/ShipWitness/tree/main/examples/ai-generated) · <a :href="withBase('/media/pricing-terminal-walkthrough.mp4')" download>Download the MP4</a>

## Skipped mandatory check

The build passes, but the release stays blocked because the required test was skipped. Adding the test script and rerunning verification clears the gate.

<video aria-label="ShipWitness skipped mandatory check walkthrough" controls playsinline preload="metadata" width="1920" height="1080" style="display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; background: #101426" :src="withBase('/media/required-check-demo.mp4')">
  <a :href="withBase('/media/required-check-demo.mp4')">Download the skipped check walkthrough MP4</a>
</video>

[Reproduce the skipped check demo](https://github.com/saifmodan2006/ShipWitness#verification-demos) · <a :href="withBase('/media/required-check-demo.mp4')" download>Download the MP4</a>
