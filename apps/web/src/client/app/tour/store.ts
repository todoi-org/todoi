// The welcome tour (docs/welcome-tour.md): todoi showing itself. A pointer adds, checks off and moves a few items
// in a temporary project, through the app's own controls, and the project is deleted afterwards. This file is the
// part every screen may import: what the tour is doing now, and how to start, pause and leave it. The tour itself
// (run.ts, pointer.ts, story.ts) loads when it starts.
import { create } from "zustand";

import { useFeedback } from "../feedback";

/**
 * idle: not running · preparing: making the temporary project · playing: the pointer is at work ·
 * closing: the story is over and the pointer hands the app back · done: finished, the bar offers Replay
 */
export type TourPhase = "idle" | "preparing" | "playing" | "closing" | "done";

interface TourStore {
  phase: TourPhase;
  /** The tour's temporary project while it exists: the sidebar leaves it out, the bar says what it is */
  projectId: string | null;
  paused: boolean;
  /** What the pointer is doing, in one line */
  caption: string;
  /** The part of the story being shown, from 1; 0 before the first */
  chapter: number;
  chapters: number;
  /** Said in the caption's place for a moment: the person pressed something while the pointer has the app */
  aside: string | null;
  /** One line on the bar when no tour is running (where to find it later, that it ended), gone after a few seconds */
  note: string | null;
  /** Show `aside` or `note` for a moment */
  mention: (kind: "aside" | "note", text: string, ms?: number) => void;
  /** The offer in a new workspace has been taken up, turned down or outgrown: it is not made again on this device */
  inviteAnswered: boolean;
  answerInvite: () => void;
  /** A tour has been started on this device: the link in a first, empty Project is for people new to it */
  taken: boolean;
  start: () => void;
  togglePause: () => void;
  /** Leave now: the pointer stops and the temporary project is deleted */
  exit: () => void;
}

const engine = () => import("./run");

/** The temporary project of a tour in progress: a tab closed mid-tour leaves it behind, and the next start removes it */
export const TOUR_PROJECT_KEY = "td-tour-project";
/** Set once the invitation in a new workspace has been answered (started or dismissed) */
const INVITED_KEY = "td-tour-invited";
/** Set once a tour has been started here */
const TAKEN_KEY = "td-tour-taken";

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
/** The id in a noted tour project ("id slug") */
const tourProjectOf = (value: string | null) => value?.split(" ")[0] || null;
export const remember = (key: string, value: string | null) => {
  if (key === TOUR_PROJECT_KEY) useTour.setState({ projectId: tourProjectOf(value) });
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode: this page view only */
  }
};

const fading: Partial<Record<"aside" | "note", ReturnType<typeof setTimeout>>> = {};

export const useTour = create<TourStore>()((set, get) => ({
  phase: "idle",
  projectId: tourProjectOf(read(TOUR_PROJECT_KEY)),
  paused: false,
  caption: "",
  chapter: 0,
  chapters: 0,
  aside: null,
  note: null,
  mention: (kind, text, ms = 4200) => {
    clearTimeout(fading[kind]);
    set({ [kind]: text });
    fading[kind] = setTimeout(() => set({ [kind]: null }), ms);
  },
  inviteAnswered: read(INVITED_KEY) === "1",
  answerInvite: () => {
    remember(INVITED_KEY, "1");
    set({ inviteAnswered: true });
  },
  taken: read(TAKEN_KEY) === "1",
  start: () => {
    if (get().phase === "preparing" || get().phase === "playing") return;
    // Asked here, before the tour's code is fetched: offline, that fetch is the first thing to fail.
    const refuse = (message: string) => {
      set({ phase: "idle", paused: false, caption: "", chapter: 0 });
      useFeedback.getState().notify({ message, icon: "cloud-off" });
    };
    if (!navigator.onLine) return refuse("You’re offline. The tour needs a connection.");
    get().answerInvite();
    remember(TAKEN_KEY, "1");
    // Replay, from the bar of a tour just watched: the same story at about twice the pace.
    const fast = get().phase === "done";
    set({ phase: "preparing", taken: true, paused: false, caption: "Setting up…", chapter: 0, aside: null, note: null });
    engine().then((m) => m.runTour({ fast }), () => refuse("The tour couldn’t load. Check your connection and try again."));
  },
  togglePause: () => get().phase === "playing" && set({ paused: !get().paused }),
  exit: () => void engine().then((m) => m.leaveTour()),
}));

/** Once per page load: delete what an interrupted tour left behind (run.ts decides whether a tour is still running in another tab). */
export function sweepInterruptedTour() {
  if (read(TOUR_PROJECT_KEY)) void engine().then((m) => m.sweep());
}
