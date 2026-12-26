// What the welcome tour shows, in order: the story of shared/demoStory.ts, acted out on the app's own controls. Each
// part names what is happening in two or three words (`say`), lets the pointer do it, and waits until the app shows the result, so the story
// moves at the pace of the app, not of a timer. The classes named here are the List and Board views' own;
// tests/e2e/tour.spec.ts plays the whole tour and fails when one of them is renamed.
import { DEMO_STORY } from "../../../shared/demoStory";
import type { Pointer } from "./pointer";

export interface Telling {
  pointer: Pointer;
  /** Start a part of the story (1 to CHAPTERS) under its line of text, and give it time to be read */
  say: (chapter: number, caption: string) => Promise<void>;
  /** Leave what just happened on screen for a moment */
  rest: (ms: number) => Promise<void>;
}

export const CHAPTERS = 6;
/** The last words: on the bar while the pointer opens the first field of the person's own project, and after */
export const CLOSING = "Tour complete";

const withText = (selector: string, text: string) => () => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.includes(text));
const row = (title: string) => withText(".td-list-row", title);
const card = (title: string) => withText(".td-card", title);
const column = (name: string) => `.td-list-column[data-list-name="${name}"]`;
const viewButton = (name: "List" | "Board") => `.td-subnav-seg[data-tip="${name}"]`;

export async function tell({ pointer, say, rest }: Telling) {
  const { find, click, type, drag } = pointer;
  const { first, added, doneList } = DEMO_STORY;

  // First, what the person is looking at: not their own work, and not something that stays.
  await say(1, "A temporary Project");
  await say(1, "Add Item");
  await click(await find(".td-list-section-add"));
  await type(added[0]);
  await find(row(added[0]));
  await say(1, "Add another");
  await type(added[1]);
  await find(row(added[1]));
  await rest(700);

  await say(2, "Check it off");
  const check = await find(() => row(first)()?.querySelector<HTMLElement>(".td-check"));
  await click(check);
  await find(() => row(first)()?.querySelector('.td-check[aria-checked="true"]'));
  await rest(1100);

  await say(3, "Switch to Board");
  await click(await find(viewButton("Board")));
  await find(card(first));
  await rest(1200);

  await say(4, "Add a List");
  const lists = document.querySelectorAll(".td-list-column").length;
  await click(await find(".td-board-addlist"));
  const made = await find(() => {
    const all = document.querySelectorAll<HTMLElement>(".td-list-column");
    return all.length > lists ? all[all.length - 1] : null;
  });
  // The new list opens with its name field selected: typing names it
  await find(() => made.querySelector<HTMLInputElement>("input.td-list-column-rename"));
  await type(doneList);
  await find(column(doneList));
  await rest(600);

  await say(5, "Drag to move");
  await drag(await find(card(first)), await find(`${column(doneList)} .td-list-column-cards`));
  await find(`${column(doneList)} .td-card`);
  await rest(1300);

  await say(6, "Back to List");
  await click(await find(viewButton("List")));
  await find(() => (document.querySelectorAll(".td-list-section").length > 1 ? document.querySelector(".td-list-section") : null));
  await rest(2200);
}
