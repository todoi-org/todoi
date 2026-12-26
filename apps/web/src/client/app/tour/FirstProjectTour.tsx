// The quiet way into the welcome tour in a first, empty Project: a link after "Add List" in the List
// view and on the Board, never a pop-up, gone with the first Item. Spec: DESIGN.md › Welcome tour.
import { useShallow } from "zustand/react/shallow";

import { useGroups } from "../../data/queries";
import { TourLink } from "../../design/overlay/TourLink";
import { useTour } from "./store";

/**
 * For someone new to todoi and to the tour, on this device: the Project is theirs and has no Items, none of their other
 * Projects has any, no tour has been started here, and the tour bar's own offer ("New to todoi?") is not up — it was
 * answered, or never made because the workspace had more than its one Project — so the two never show at once. Never on
 * the tour's own temporary Project, and not while a tour plays.
 */
export function FirstProjectTour({ projectId, empty }: { projectId: string; empty: boolean }) {
  const groups = useGroups();
  const tour = useTour(useShallow((s) => ({ phase: s.phase, taken: s.taken, inviteAnswered: s.inviteAnswered, projectId: s.projectId, start: s.start })));
  if (!empty || tour.phase !== "idle" || tour.taken || !tour.inviteAnswered || projectId === tour.projectId || !groups.data) return null;
  const projects = groups.data.flatMap((g) => g.projects).filter((p) => p.id !== tour.projectId);
  if (projects.find((p) => p.id === projectId)?.role !== "owner") return null;
  // This Project's own emptiness comes from its Items on screen (an Item just added counts at once); the others' from the sidebar's counts.
  if (projects.some((p) => p.id !== projectId && p.itemCount > 0)) return null;
  return <TourLink onStart={tour.start} />;
}
