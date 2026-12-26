// PreviewImage — an <img> that shows its image's ThumbHash (shared/thumbhash.ts) until the image itself has loaded: a
// blurred likeness in the image's own colours, drawn at once from ~30 characters the page already has (an Item's
// coverPreview, an attachment row), so a board of covers or the overlay's tiles never sit grey while they download.
// The placeholder is the element's own background, sized as `object-fit: cover` sizes the image, so the element, its
// class and its CSS stay as they were and nothing moves when the image arrives (no fade: across a board one would read
// as shimmer, and the likeness already reads as the image coming into focus). `under` adds a layer above the hash: a
// smaller copy the browser likely holds already (the Lightbox puts the tile's thumbnail under the original). Once the
// image loads the layers go, so a transparent image shows what is behind it, as before; an image the browser already
// holds never shows them.
//
// A failed image never shows the browser's broken-image glyph: the element takes the best stand-in it has (`under`,
// then the hash itself) and is marked data-failed; it tries the image again once a few seconds later and whenever the
// connection comes back, and takes it the moment it loads.
import { useEffect, useLayoutEffect, useRef, useState, type ImgHTMLAttributes } from "react";

import { thumbHashFromBase64, thumbHashHasAlpha, thumbHashToAverageRGBA, thumbHashToDataURL } from "../../../shared/thumbhash";

import "./PreviewImage.css";

interface Decoded {
  url: string;
  /** The image has transparency (so has its placeholder) */
  alpha: boolean;
  /** For a transparent image, what shows it best behind it: light for dark ink, dark for light ink */
  backdrop?: "light" | "dark";
}
/**
 * A transparent image's backdrop, from the colour of what it draws (the hash's average weighs pixels by their opacity):
 * a dark logo on a light ground, a light one on a dark ground, whatever the theme. One slate for all hid dark logos
 *.
 */
function backdropFor(hash: Uint8Array): "light" | "dark" {
  const { r, g, b } = thumbHashToAverageRGBA(hash);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.55 ? "light" : "dark";
}

/** Decoded placeholders by hash: one decode (~0.3 ms) per image per page, however often it renders. Bounded. */
const decoded = new Map<string, Decoded | null>();
const MAX_DECODED = 500;

/** The placeholder a ThumbHash (base64) decodes to, as a small PNG data URL; undefined when there's none or it isn't one. */
export function decodePlaceholder(thumbhash: string | null | undefined): Decoded | undefined {
  if (!thumbhash) return undefined;
  let found = decoded.get(thumbhash);
  if (found === undefined) {
    const hash = thumbHashFromBase64(thumbhash);
    try {
      found = hash ? { url: thumbHashToDataURL(hash), alpha: thumbHashHasAlpha(hash), backdrop: thumbHashHasAlpha(hash) ? backdropFor(hash) : undefined } : null;
    } catch {
      found = null;
    }
    if (decoded.size >= MAX_DECODED) decoded.delete(decoded.keys().next().value!);
    decoded.set(thumbhash, found);
  }
  return found ?? undefined;
}

/** What a failed image without a likeness shows: nothing, over the element's own background (never the broken-image glyph). */
const TRANSPARENT = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
/** When a failed image is tried again by itself (and again whenever the browser comes back online). */
const RETRY_MS = 4000;

export interface PreviewImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src: string;
  /** The image's ThumbHash (base64), drawn until it has loaded */
  thumbhash?: string | null;
  /** A smaller copy of the same image, drawn above the hash meanwhile (likely already in the browser's cache) */
  under?: string;
  /**
   * Where a cropped image sits in its frame (an `object-position`, e.g. shared/focus.ts › focusPosition): its
   * placeholder sits there too, so nothing moves when the image arrives. Not for a transparent image, which shows whole.
   * Without one the placeholder is centred, as an image is; CSS that moves the image (`object-position`) says so for
   * the placeholder with `--td-placeholder-position`.
   */
  position?: string;
}

export function PreviewImage({ src, thumbhash, under, position, style, onLoad, onError, ...rest }: PreviewImageProps) {
  const ref = useRef<HTMLImageElement>(null);
  const placeholder = decodePlaceholder(thumbhash);
  // What the element can show, best first: the image, the smaller copy, the likeness, nothing. The last two can't fail.
  const candidates = [src, under, placeholder?.url, TRANSPARENT].filter((url, i, all): url is string => !!url && all.indexOf(url) === i);
  // How far down the list a failure has gone, for this src; a new src starts at the top.
  const [fell, setFell] = useState<{ src: string; to: number }>();
  const at = fell?.src === src ? Math.min(fell.to, candidates.length - 1) : 0;
  const shown = candidates[at] ?? src;
  const failed = at > 0;
  // The URL that has loaded: a new one shows its placeholder until it loads in turn.
  const [loaded, setLoaded] = useState<string>();
  // Meanwhile the stand-ins below what it shows, as background layers. A transparent smaller copy over a transparent
  // likeness would wear it as a halo: the copy alone, then.
  const below = candidates.slice(at + 1).filter((url) => url !== TRANSPARENT && !(placeholder?.alpha && url === placeholder.url && under && candidates.indexOf(under) > at));
  const layers = below.map((url) => `url("${url}")`);
  const waiting = layers.length > 0 && loaded !== shown;

  // Already in the browser (a card scrolled back, the Lightbox's next image): taken before the first paint, so its
  // placeholder never shows through a transparent image.
  useLayoutEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth > 0 && img.currentSrc) setLoaded(shown);
  }, [shown]);

  // Failed: try the image again by itself, quietly (the stand-in stays until it loads).
  useEffect(() => {
    if (!failed) return;
    let probe: HTMLImageElement | undefined;
    const retry = () => {
      if (probe) return;
      probe = new Image();
      probe.onload = () => setFell(undefined);
      probe.onerror = () => (probe = undefined);
      probe.src = src;
    };
    const timer = setTimeout(retry, RETRY_MS);
    window.addEventListener("online", retry);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", retry);
      if (probe) probe.onload = probe.onerror = null;
    };
  }, [failed, src]);

  // A transparent image shows whole on its backdrop (data-backdrop): there is no crop to place
  const placed = placeholder?.backdrop ? undefined : position;

  return (
    <img
      {...rest}
      ref={ref}
      src={shown}
      data-placeholder={waiting ? "" : undefined}
      data-failed={failed ? "" : undefined}
      data-backdrop={placeholder?.backdrop}
      style={waiting ? { backgroundImage: layers.join(", "), backgroundSize: "var(--td-placeholder-size, cover)", backgroundPosition: placed ?? "var(--td-placeholder-position, center)", backgroundRepeat: "no-repeat", objectPosition: placed, ...style } : placed ? { objectPosition: placed, ...style } : style}
      onLoad={(e) => {
        setLoaded(shown);
        onLoad?.(e);
      }}
      onError={(e) => {
        if (at < candidates.length - 1) setFell({ src, to: at + 1 });
        onError?.(e);
      }}
    />
  );
}
