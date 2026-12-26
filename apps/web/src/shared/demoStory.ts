// The one small story the welcome tour tells (src/client/app/tour): a helicopter gets found, inspected and flown home.
export const DEMO_STORY = {
  project: "Helicopter plan",
  /** Already in the project when the story starts; it carries the photo and is the one that gets done */
  first: "Find a helicopter",
  /** Typed in, one after the other */
  added: ["Inspect the helicopter", "Fly it home"],
  /** The list made on the Board for finished work */
  doneList: "Done",
} as const;
