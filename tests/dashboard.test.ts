import { describe, expect, it } from "vitest";
import { filteredEmptyState } from "../apps/dashboard/src/filtered-empty-state.js";

const fixture = {
  runId: "4f2bc5c3-65e1-4d7b-b616-516edcb7f294",
  startedAt: "Dec 3, 2026, 8:10 PM",
};

describe("filtered dashboard empty state", () => {
  it.each(["Failed checks", "Security findings"])(
    "identifies the selected run and %s filter",
    (filter) => {
      const empty = filteredEmptyState({ ...fixture, filter });

      expect(empty.title).toBe("No matching checks");
      expect(empty.message).toContain(filter);
      expect(empty.selectedRun).toContain(fixture.runId);
      expect(empty.selectedRun).toContain(fixture.startedAt);
      expect(empty.filter).toBe(filter);
    },
  );
});
