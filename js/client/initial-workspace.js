// The deletion guard must resolve before either persistence read. Once it
// clears, neither read depends on the other.
export async function readInitialCloudWorkspace(repository, isCurrent) {
  const deletionPending = await repository.isDeletionPending();
  if (!isCurrent()) return null;
  if (deletionPending) return { deletionPending: true };
  let [workspace, strategies] = await Promise.all([
    repository.getWorkspace(),
    repository.getStrategies(),
  ]);
  if (!isCurrent()) return null;
  if (!workspace) workspace = await repository.saveWorkspace({
    workspaceName: '', defaultMarket: '', defaultAudience: '',
    defaultPlatform: '', defaultObjective: '', brandProfile: {},
  });
  return isCurrent() ? { workspace, strategies } : null;
}
