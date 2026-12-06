type FilteredEmptyStateDetails = {
  filter: string;
  runId: string;
  startedAt: string;
};

export function filteredEmptyState({
  filter,
  runId,
  startedAt,
}: FilteredEmptyStateDetails) {
  return {
    title: "No matching checks",
    message: `The ${filter} filter has no matching checks in the selected run.`,
    selectedRun: `${startedAt} · ${runId}`,
    filter,
  };
}
