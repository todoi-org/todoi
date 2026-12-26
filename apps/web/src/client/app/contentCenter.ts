// The content area's horizontal centre, for the bars pinned to the bottom of the window (Toast, BulkBar, TourBar): they centre between the sidebar and the window's other edge, not on the window. Published as
// `--td-content-center-x` on <html>; the bars fall back to 50% (the window) without it, as in Storybook.
import { useEffect } from "react";

/** `el` comes from a callback ref (state), so the effect runs again when the content element mounts or changes */
export function useContentCenter(el: HTMLElement | null) {
  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const publish = () => {
      const r = el.getBoundingClientRect();
      root.style.setProperty("--td-content-center-x", `${Math.round(r.left + r.width / 2)}px`);
    };
    publish();
    // The content box resizes when the sidebar opens, closes, moves sides or the window changes size
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    window.addEventListener("resize", publish);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", publish);
      root.style.removeProperty("--td-content-center-x");
    };
  }, [el]);
}
