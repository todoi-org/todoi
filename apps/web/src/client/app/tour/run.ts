// One run of the welcome tour, start to finish: make the temporary project, open it, let the pointer tell the story
// (story.ts), then put everything back. Whatever happens on the way (the story ends, the person leaves, a control is
// missing, the tab closes) the temporary project is deleted for good and the person is back where they were, or in
// their own project with its first field ready. Loaded on demand by store.ts.
import { hc } from "hono/client";

import type { AppType } from "../../../server/app";
import { DEMO_STORY } from "../../../shared/demoStory";
import { errorMessage, unwrap } from "../../data/api";
import { uploadAttachment } from "../../data/attachments";
import { invalidate, newId } from "../../data/mutations";
import { groupsQuery, keys, projectsOf } from "../../data/queries";
import { discardProjectOperations, projectOperations } from "../../data/sync";
import { getViewport } from "../../design/core/viewport";
import { BAR_SELECTOR } from "../../design/overlay/TourBar";
import { reportError } from "../../errorReporting";
// By xandro Vandewalle on Unsplash, free to use (src/server/seed-assets/SOURCES.md)
import photo from "./helicopter.webp";
import { queryClient } from "../../queryClient";
import { router } from "../../router";
import { useFeedback } from "../feedback";
import { getLastProject, getLastProjectView } from "../lastProject";
import { usePrefs } from "../prefs";
import { rememberSlug, slugOf } from "../projectNav";
import { createPointer, guard, TourStopped, type Control, type Pointer } from "./pointer";
import { remember, TOUR_PROJECT_KEY, useTour } from "./store";
import { CHAPTERS, CLOSING, tell } from "./story";

/**
 * The tour's own setup and cleanup go straight to the server. They are not edits to keep on the device and send later
 * (data/sync.ts): a project that could not be made is no tour, and one that is deleted has no version to compare.
 */
const server = hc<AppType>("/");
/** Held by the tab whose tour is running, so another tab never deletes the project under it (`sweep`) */
const LOCK = "td-tour";
/** How long the bar stays after the tour when the person does nothing */
const LINGER_MS = 15_000;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** The tour project noted on this device: its id, and its link once the server has made one */
const stored = (): { id: string; slug?: string } | null => {
  try {
    const [id, slug] = (localStorage.getItem(TOUR_PROJECT_KEY) ?? "").split(" ");
    return id ? { id, slug } : null;
  } catch {
    return null;
  }
};
const inBar = (e: Event) => e.target instanceof Node && !!document.querySelector(BAR_SELECTOR)?.contains(e.target);

/** The run whose pointer is at work; `left` once the person has asked to leave */
let current: { left: boolean } | null = null;
/** Ends the finished tour's bar */
let dismiss: (() => void) | undefined;

export function leaveTour() {
  if (current) current.left = true;
  // Wakes a paused story so it can end.
  useTour.setState({ paused: false });
  dismiss?.();
}

/**
 * The end of a tour's project. The story's edits are the app's own, saved the app's way: they finish first, and one
 * that could not be saved is dropped with the project instead of being kept for review (Settings › Storage & sync).
 * Only this project's edits are touched; what the person is saving in another tab is theirs.
 */
async function retire(projectId: string, { settle = true } = {}) {
  // In a page that is still showing the story, an edit on its way is given the moment it needs: dropping it mid-flight
  // would be reported as a failed save. After a reload there is nobody waiting for it.
  const busy = () => projectOperations(projectId).some((op) => op.state === "pending") || queryClient.isMutating() + queryClient.isFetching({ queryKey: keys.project(projectId) }) + queryClient.isFetching({ queryKey: keys.items({ projectId }) }) > 0;
  if (settle) for (const started = performance.now(); busy() && performance.now() - started < 6000; ) await pause(100);
  await discardProjectOperations(projectId).catch(() => undefined);
  await Promise.race([destroy(projectId), pause(8000)]);
}

/** Delete a tour's project for good. A project already gone is the result wanted. */
async function destroy(projectId: string) {
  // Forgotten here first, so nothing asks the server for the project once it is gone.
  for (const queryKey of [keys.project(projectId), keys.items({ projectId })]) {
    await queryClient.cancelQueries({ queryKey });
    queryClient.removeQueries({ queryKey });
  }
  await server.api.archive.projects[":id"].$delete({ param: { id: projectId } }).catch(() => undefined);
  if (stored()?.id === projectId) remember(TOUR_PROJECT_KEY, null);
  await invalidate(queryClient, [keys.groups]).catch(() => undefined);
}

/** What a tour interrupted by a closed tab left behind, unless a tour is running in another tab right now. */
export async function sweep() {
  const clean = async () => {
    const left = stored();
    if (!left || current) return;
    // A reload in the middle of a tour opens the page of the project that is about to go: on to the person's own first.
    if ([`/${left.slug}`, `/p/${left.id}`].includes(router.state.location.pathname)) await router.navigate({ to: "/", replace: true });
    await retire(left.id, { settle: false });
  };
  if (navigator.locks) await navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => (lock ? clean() : undefined));
  else await clean();
}

/** The project on screen, when the page is one */
function projectOnScreen(): string | undefined {
  const slug = (router.state.matches.find((m) => m.routeId === "/app/$projectSlug")?.params as { projectSlug?: string } | undefined)?.projectSlug;
  return slug ? projectsOf(queryClient.getQueryData(groupsQuery().queryKey)).find((p) => p.slug === slug)?.id : undefined;
}

const openProject = (projectId: string, search: Record<string, unknown>) => {
  const slug = slugOf(projectId);
  return slug ? router.navigate({ to: "/$projectSlug", params: { projectSlug: slug }, search, replace: true }) : router.navigate({ to: "/p/$projectId", params: { projectId }, search, replace: true });
};

/** The temporary project: one list, and the item the story starts from, with its photo */
async function prepare(id: string, groupId: string) {
  remember(TOUR_PROJECT_KEY, id);
  const made = await server.api.projects.$post({ json: { id, groupId, name: DEMO_STORY.project, icon: "rocket", lists: [["To do", "TODO"]] } }).then((r) => unwrap<{ project: { id: string; slug: string }; lists: Array<{ id: string }> }>(r));
  rememberSlug(made.project);
  remember(TOUR_PROJECT_KEY, `${id} ${made.project.slug}`);
  const itemId = newId();
  await server.api.items.$post({ json: { id: itemId, title: DEMO_STORY.first, listId: made.lists[0]!.id } }).then((r) => unwrap(r));
  // The photo makes the Board worth looking at; the story works without it.
  try {
    const file = new File([await (await fetch(photo)).blob()], "helicopter.webp", { type: "image/webp" });
    const attachment = await uploadAttachment(itemId, file);
    await server.api.items[":id"].$patch({ param: { id: itemId }, json: { cover: { attachmentId: attachment.id } } }).then((r) => unwrap(r));
  } catch {
    /* no cover */
  }
  await invalidate(queryClient, [keys.groups]);
}

/** Replay's pace: a story already seen once needs half the time to read and to follow */
const REPLAY_PACE = 0.5;

export async function runTour({ fast = false } = {}) {
  if (current) return;
  // Replay: the finished tour's bar gives way to this run.
  dismiss?.();
  const run = (current = { left: false });
  const tour = useTour;
  const notify = useFeedback.getState().notify;
  const reset = () => tour.setState({ phase: "idle", paused: false, caption: "", chapter: 0, aside: null });
  const touch = getViewport().touch;

  const groups = await queryClient.ensureQueryData(groupsQuery()).catch(() => []);
  const home = projectOnScreen() ?? [getLastProject(), projectsOf(groups)[0]?.id].find((id) => id && slugOf(id)) ?? null;
  const group = groups.find((g) => g.projects.some((p) => p.id === home)) ?? groups[0];
  if (!group) {
    notify({ message: "The tour needs a Project group. Add one first.", icon: "circle-alert" });
    current = null;
    return reset();
  }

  // Where the person was, to bring them back to; the tour's own pages replace it in the history and are counted.
  const origin = router.state.location.href;
  const startedInProject = !!projectOnScreen();
  let pushed = 0;
  const stopCounting = router.history.subscribe(({ action }) => void (action.type === "PUSH" && pushed++));
  const waiting = new Set<() => void>();
  const pauseListeners = new Set<(paused: boolean) => void>();
  const stopWatching = tour.subscribe((now, before) => {
    if (now.paused === before.paused) return;
    for (const listener of pauseListeners) listener(now.paused);
    if (!now.paused) for (const go of [...waiting]) go();
  });
  const control: Control = {
    pace: fast ? REPLAY_PACE : 1,
    paused: () => tour.getState().paused,
    onPause: (listener) => (pauseListeners.add(listener), () => void pauseListeners.delete(listener)),
    async gate(ms = 0) {
      for (let left = ms * control.pace; ; ) {
        if (run.left) throw new TourStopped();
        if (tour.getState().paused) {
          await new Promise<void>((go) => waiting.add(go));
          waiting.clear();
          continue;
        }
        if (left <= 0) return;
        const started = performance.now();
        await pause(Math.min(left, 80));
        left -= performance.now() - started;
      }
    },
  };
  // A tab in the background runs its timers slowly: the story holds until it is looked at again.
  let heldForTab = false;
  const onVisibility = () => {
    if (document.hidden && !tour.getState().paused) {
      heldForTab = true;
      tour.setState({ paused: true });
    } else if (!document.hidden && heldForTab) {
      heldForTab = false;
      tour.setState({ paused: false });
    }
  };
  document.addEventListener("visibilitychange", onVisibility);
  // One tour at a time on a device: its temporary project is noted in one place (store.ts).
  let freeLock: (() => void) | undefined;
  const alone = !navigator.locks || (await new Promise<boolean>((held) => void navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => (lock ? new Promise<void>((free) => ((freeLock = free), held(true))) : held(false)))));
  if (!alone) {
    notify({ message: "The tour is playing in another tab.", icon: "circle-alert" });
    stopCounting();
    stopWatching();
    document.removeEventListener("visibilitychange", onVisibility);
    current = null;
    return reset();
  }

  const showCompleted = usePrefs.getState().showCompleted;
  const projectId = newId();
  const release = guard({
    bar: () => document.querySelector(BAR_SELECTOR),
    onEscape: leaveTour,
    onSpace: () => tour.getState().togglePause(),
    // Nothing happens where the person pressed: the bar says why, and how to take the app back.
    onHeldBack: () => tour.getState().phase === "playing" && !tour.getState().paused && tour.getState().mention("aside", "Tour is playing", 2400),
  });
  document.documentElement.dataset.tour = "on";
  let pointer: Pointer | undefined;
  let failure: unknown;
  /** The temporary project's page has replaced the person's own */
  let opened = false;
  try {
    await prepare(projectId, group.id);
    await control.gate();
    // The story checks an item off and then moves it: it has to stay on screen (Settings › General › Show closed Items).
    usePrefs.setState({ showCompleted: true });
    opened = true;
    await openProject(projectId, {});
    pointer = createPointer(control, { touch });
    await pointer.find(".td-list-section-add");
    tour.setState({ phase: "playing", chapters: CHAPTERS });
    await tell({
      pointer,
      // A line is read before the pointer moves: a beat, however few its words.
      say: (chapter, caption) => {
        // The app's own word on the last part (a toast: "Moved … to Done") makes way for the next.
        if (chapter !== tour.getState().chapter) useFeedback.getState().dismiss();
        tour.setState({ chapter, caption, aside: null });
        return control.gate(Math.max(1100, 500 + caption.length * 28));
      },
      rest: (ms) => control.gate(ms),
    });
  } catch (error) {
    if (!(error instanceof TourStopped)) failure = error;
  }

  // Back to where the person was, then the project goes: its page must not be on screen when it does.
  stopCounting();
  document.removeEventListener("visibilitychange", onVisibility);
  let finished = !failure && !run.left;
  usePrefs.setState({ showCompleted });
  useFeedback.getState().dismiss();
  await pointer?.hide();
  // A tour that never got as far as its project (it could not be made, or the person left first) changes no page.
  if (opened) {
    if (pushed) {
      await new Promise<void>((arrived) => {
        const off = router.history.subscribe(() => (off(), arrived()));
        setTimeout(arrived, 600);
        router.history.go(-pushed);
      });
    }
    if (startedInProject || !home) {
      router.history.replace(origin);
      for (const started = performance.now(); (router.state.location.href !== origin || router.state.status !== "idle") && performance.now() - started < 3000; ) await pause(30);
    } else await openProject(home, getLastProject() === home ? getLastProjectView() : {});
  }
  await retire(projectId);

  // The closing beat: the pointer opens the first field of the person's own project and leaves them to it.
  if (finished && pointer) {
    tour.setState({ phase: "closing", caption: CLOSING, aside: null });
    try {
      const add = await pointer.find(".td-list-section-add, .td-list-column [data-add-item]", 2500);
      await control.gate(500);
      await pointer.click(add);
      await pointer.hide();
    } catch {
      /* a Calendar, or a project without lists: nothing to open. Or the person left just now. */
    }
    finished = !run.left;
  }
  pointer?.remove();
  release();
  stopWatching();
  delete document.documentElement.dataset.tour;
  freeLock?.();
  current = null;

  if (!finished) {
    reset();
    if (failure) {
      reportError(failure, "Welcome tour");
      notify({ message: opened ? "The tour couldn’t finish." : `The tour couldn’t start. ${errorMessage(failure)}`, icon: "circle-alert", undo: () => tour.getState().start(), actionLabel: "Try again", standalone: true });
    }
    // Left on purpose: said once, where the bar was.
    else tour.getState().mention("note", "Tour ended");
    return;
  }

  // The bar stays, with Replay, until the person starts working or a little while has passed.
  tour.setState({ phase: "done", paused: false, caption: CLOSING });
  await new Promise<void>((done) => {
    // Typing, a press elsewhere, or Escape: the person is at work. Tab is not, it is how a keyboard reaches Replay.
    const moved = (e: Event) => void (!inBar(e) && (e.type !== "keydown" || (e as KeyboardEvent).key === "Escape") && done());
    const timer = setTimeout(done, LINGER_MS);
    const signs = ["pointerdown", "input", "keydown"] as const;
    for (const sign of signs) window.addEventListener(sign, moved, true);
    dismiss = () => {
      clearTimeout(timer);
      for (const sign of signs) window.removeEventListener(sign, moved, true);
      dismiss = undefined;
      done();
    };
  });
  dismiss?.();
  // A Replay from the bar has started the next run by now: only an untouched "done" goes back to idle.
  if (tour.getState().phase === "done") reset();
}
