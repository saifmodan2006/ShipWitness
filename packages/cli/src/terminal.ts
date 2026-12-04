import { Box, Text, renderToString } from "ink";
import { createElement as element } from "react";
import type { Run } from "@shipwitness/core";

export function printRun(run: Run) {
  const heading = `ShipWitness run ${run.id} · Policy ${run.policy.passed ? "passed" : "failed"}`;
  const rows = run.results.map((result) =>
    element(
      Text,
      { key: result.id },
      element(
        Text,
        { bold: true },
        `${result.status.toUpperCase().padEnd(7)}  `,
      ),
      `${result.id.padEnd(14)} ${result.message}`,
    ),
  );
  process.stdout.write(
    `${renderToString(
      element(
        Box,
        { flexDirection: "column" },
        element(Text, { bold: true }, heading),
        ...(run.omittedChecks?.length
          ? [
              element(
                Text,
                {},
                `Unchanged inputs, optional checks omitted: ${run.omittedChecks.join(", ")}`,
              ),
            ]
          : []),
        ...rows,
      ),
      { columns: process.stdout.columns },
    )}\n`,
  );
}
