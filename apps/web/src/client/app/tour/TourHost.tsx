// The welcome tour in the app frame: its bar while a tour plays, and the one-time offer in a workspace nothing has
// been added to yet. Also removes, once per page load, what a tour cut short by a closed tab left behind.
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";

import type { GroupWithProjects } from "../../data/api";
import { TourBar } from "../../design/overlay/TourBar";
import { useFeedback } from "../feedback";
import { sweepInterruptedTour, useTour } from "./store";

const OFFER = "New to Todoi?";
const LATER = "Find the tour under Settings › Help";

/** A workspace as it is made: one project, the person's own, and nothing in it yet. That project's id, or null. */
export const untouchedStarter = (groups: GroupWithProjects[] | undefined): string | null => {
  const projects = (groups ?? []).flatMap((g) => g.projects);
  return projects.length === 1 && projects[0]!.role === "owner" && projects[0]!.itemCount === 0 ? projects[0]!.id : null;
};

export function TourHost({ groups, inProject }: { groups: GroupWithProjects[] | undefined; inProject: boolean }) {
  const tour = useTour(useShallow((s) => ({ phase: s.phase, paused: s.paused, caption: s.caption, chapter: s.chapter, chapters: s.chapters, aside: s.aside, note: s.note, inviteAnswered: s.inviteAnswered })));
  const start = useTour((s) => s.start);
  const togglePause = useTour((s) => s.togglePause);
  const exit = useTour((s) => s.exit);
  const answerInvite = useTour((s) => s.answerInvite);
  const mention = useTour((s) => s.mention);
  const announce = useFeedback((s) => s.announce);
  useEffect(sweepInterruptedTour, []);

  const idle = tour.phase === "idle";
  const fresh = !!untouchedStarter(groups);
  const offering = idle && !tour.inviteAnswered && fresh && inProject;
  // The offer waits for the first screen to settle.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!offering) return;
    const timer = setTimeout(() => setSettled(true), 1400);
    return () => clearTimeout(timer);
  }, [offering]);
  // A bar that appears with its text already in it is not read out by itself: the app's announcer says the offer.
  const offered = offering && settled && !tour.note;
  useEffect(() => {
    if (offered) announce(`${OFFER} Start tour and No thanks are at the bottom of the page.`);
  }, [offered, announce]);
  // Withdrawn for good once anything has been added: someone at work needs no introduction.
  const outgrown = !!groups && !fresh && !tour.inviteAnswered;
  useEffect(() => {
    if (outgrown) answerInvite();
  }, [outgrown, answerInvite]);

  if (tour.phase !== "idle") return <TourBar state={tour.phase} caption={tour.caption} aside={tour.aside} chapter={tour.chapter} chapters={tour.chapters} paused={tour.paused} onStart={start} onTogglePause={togglePause} onExit={exit} />;
  if (tour.note) return <TourBar state="note" caption={tour.note} />;
  if (offered)
    return (
      <TourBar
        state="invite"
        caption={OFFER}
        onStart={start}
        onExit={() => {
          answerInvite();
          // Turned down: where to find it later is said once, in the same place.
          mention("note", LATER);
        }}
      />
    );
  return null;
}
