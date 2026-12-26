// The Project groups a "which group?" picker offers (New Project, Import): the person's own, since a Project can only be
// made in a group one owns (server/access.ts › groupAccess; /api/groups also lists other people's groups that hold
// Projects shared with them). In the sidebar's order for this account, with the group of the Project the person was
// last in as the default when it is theirs, so a new Project lands where they were working rather than in the
// alphabetically first group.
import { useMemo } from "react";

import { useGroups } from "../data/queries";
import { orderBy } from "../design/navigation/sidebarArrangement";
import { useLastProject } from "./lastProject";
import { usePrefs } from "./prefs";
import { useCurrentUser } from "./session";

/** `forDefault`: whether `defaultGroupId` is read now (see useLastProject); the groups are the same either way */
export function useGroupChoices(forDefault = true) {
  const groups = useGroups();
  const top = usePrefs((s) => s.sidebarOrder.top);
  const lastProjectId = useLastProject(forDefault);
  const userId = useCurrentUser().user?.id;
  return useMemo(() => {
    const ordered = orderBy(groups.data ?? [], top).filter((g) => !userId || g.ownerId === userId);
    const last = ordered.find((g) => g.projects.some((p) => p.id === lastProjectId));
    return { groups: ordered, defaultGroupId: (last ?? ordered[0])?.id };
  }, [groups.data, top, lastProjectId, userId]);
}
