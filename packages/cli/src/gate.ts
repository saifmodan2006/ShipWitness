import {
  evaluatePolicy,
  listRuns,
  planVerification,
  verifyRunIntegrity,
} from "@shipwitness/core";

export async function gate(root: string, mandatory: string[] = []) {
  const { view } = await planVerification(root, { base: "HEAD", mandatory });
  if (!view.mandatory.length)
    return {
      passed: false,
      reason: "Configure at least one mandatory check in shipwitness.json.",
    };
  if (!view.workspaceHash)
    return {
      passed: false,
      reason:
        "ShipWitness could not fingerprint all changed files within its workspace limits.",
    };
  const latest = (await listRuns(root))[0];
  if (!latest?.workspaceHash || latest.workspaceHash !== view.workspaceHash) {
    return {
      passed: false,
      reason:
        "Run shipwitness verify --changed --base HEAD for the current working tree.",
    };
  }
  const policy = evaluatePolicy(latest.results, view.mandatory);
  if (latest.omittedChecks?.length)
    return {
      passed: false,
      reason:
        "Run verification without --incremental before passing the completion gate.",
      runId: latest.id,
    };
  if (!policy.passed)
    return {
      passed: false,
      reason: `Mandatory checks did not pass: ${policy.unmet.join(", ")}.`,
      runId: latest.id,
    };
  if (
    latest.results.some(
      ({ status }) =>
        status === "failed" || status === "timeout" || status === "error",
    )
  ) {
    return {
      passed: false,
      reason: "The latest run contains a failed, timed-out or errored check.",
      runId: latest.id,
    };
  }
  await verifyRunIntegrity(root, latest.id);
  return { passed: true, runId: latest.id };
}
