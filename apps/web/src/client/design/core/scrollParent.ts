/** The nearest ancestor of `el` that scrolls vertically and has something to scroll, else the page's scrolling element. */
export const scrollParent = (el: HTMLElement | null): HTMLElement => {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY;
    if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight) return n;
  }
  return document.scrollingElement as HTMLElement;
};
