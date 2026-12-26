// Account › My activity: the person's own latest changes across the Projects they are in, newest first, on the Project
// log's rows (ActivityLog) with each entry's Project named. One capped read (MY_ACTIVITY_LIMIT, the server's
// activity_actor_idx), made while the log is on screen (its section, never a settings search) and at most every 30 s.
// Spec: DESIGN.md › Secondary pages › My activity.
import { useMyActivity } from "../data/account";
import { errorMessage } from "../data/api";
import { EmptyState } from "../design/core/EmptyState";
import { ActivityLog } from "../design/project/ActivityLog";
import { activityView } from "./items";
import { useOpenResult } from "./search";
import { useCurrentUser } from "./session";

export function MyActivityLog() {
  const { user } = useCurrentUser();
  const activity = useMyActivity(!!user && !user.isAnonymous);
  const open = useOpenResult();
  if (activity.isError) {
    return <EmptyState surface="card" compact tone="danger" icon="circle-alert" title="Couldn’t load your activity" hint={errorMessage(activity.error)} action={{ label: "Retry", icon: "refresh-cw", onClick: () => void activity.refetch() }} />;
  }
  if (!activity.data) return <p className="td-activity-log-count">Loading your activity…</p>;
  return (
    <ActivityLog
      entries={activity.data.map((a) => ({ ...activityView(a, a.project.keyPrefix, user, "You"), project: { id: a.project.id, name: a.project.name } }))}
      emptyTitle="No activity yet"
      emptyHint="What you change in your Projects shows up here."
      onOpenEntry={(e) => e.itemId && e.project && open.item({ id: e.itemId, projectId: e.project.id })}
    />
  );
}
