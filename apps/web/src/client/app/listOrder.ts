// The order of a Project's Lists when only the ones on screen are moved, and the way back (Undo).
import { placeList } from "../design/board/useListReorder";

/** The whole order with the Lists on screen in a new one: hidden Lists keep their places between them */
export function withShownOrder(all: readonly string[], shown: readonly string[]): string[] {
  const moving = new Set(shown);
  let next = 0;
  return all.map((id) => (moving.has(id) ? shown[next++]! : id));
}

/** The Lists as they are `now`, with `moved` beside the one it stood after before (`was`), or before if it was the first.
 * What anyone else changed since stays: a List moved, added or gone. */
export function putBack(now: readonly string[], was: readonly string[], moved: string): string[] {
  const at = was.indexOf(moved);
  const there = (id: string) => now.includes(id);
  const previous = was.slice(0, at).findLast(there);
  const following = was.slice(at + 1).find(there);
  if (previous) return placeList(now, moved, previous, "after");
  return following ? placeList(now, moved, following, "before") : [...now];
}
