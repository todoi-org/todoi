// AttachPanel — what Add (and the aside's Attachment) opens: a link field, focused, so pasting and Enter attaches a file
// kept elsewhere; the service it recognises and a Name to give it; and Upload files below, with the most a file can be.
// From a file that was too large it opens with that file's name and no upload. Spec: DESIGN.md › Attachments.
import { useId, useRef, useState, type FormEvent, type RefObject } from "react";

import { readTypedLink } from "../../../shared/attachmentLinks";
import { LIMITS } from "../../../shared/limits";
import { Button } from "../core/Button";
import { InlineError } from "../core/InlineError";
import { Popover } from "../core/Popover";
import { TextField } from "../core/TextField";
import { LinkMark } from "./LinkMark";
import "./AttachPanel.css";

export interface AttachPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button that opened it */
  anchorRef: RefObject<HTMLElement | null>;
  /** Where focus goes when it closes */
  finalFocus?: () => HTMLElement | boolean | null;
  /** The name to start from: a file's that was too large to upload */
  name?: string;
  /** Attach the link; an error message keeps the panel open and says why not */
  onAttach: (link: { label: string; url: string }) => string | void;
  /** Opens the file picker; without it the panel only takes a link */
  onUpload?: () => void;
  /** "Up to 2 MB each" */
  uploadHint?: string;
}

export const LINK_REFUSED = "Use a web address that starts with https:// or http://.";

export function AttachPanel({ open, onOpenChange, anchorRef, finalFocus, ...form }: AttachPanelProps) {
  const linkRef = useRef<HTMLInputElement>(null);
  return (
    <Popover open={open} onOpenChange={onOpenChange} anchorRef={anchorRef} placement="bottom-end" tier="detached" width={320} keepTab role="dialog" aria-label={form.name ? "Attach a link" : "Add an attachment"} initialFocus={linkRef} finalFocus={finalFocus}>
      <AttachForm {...form} linkRef={linkRef} close={() => onOpenChange(false)} />
    </Popover>
  );
}

function AttachForm({ name: startName = "", onAttach, onUpload, uploadHint, linkRef, close }: Pick<AttachPanelProps, "name" | "onAttach" | "onUpload" | "uploadHint"> & { linkRef: RefObject<HTMLInputElement | null>; close: () => void }) {
  const [address, setAddress] = useState("");
  const [name, setName] = useState(startName);
  const [error, setError] = useState<string>();
  const id = useId();
  const info = readTypedLink(address);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problem = info ? onAttach({ label: name.trim() || info.name || info.kind, url: info.url }) : LINK_REFUSED;
    if (!problem) return close();
    setError(problem);
    linkRef.current?.focus();
  };
  return (
    <div className="td-attach">
      <form className="td-attach-form" onSubmit={submit} noValidate>
        <div className="td-attach-field">
          <label htmlFor={`${id}-link`}>Link</label>
          <TextField
            ref={linkRef}
            id={`${id}-link`}
            type="url"
            inputMode="url"
            autoComplete="off"
            icon="link-2"
            placeholder="Paste a link to a file or folder"
            value={address}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : info ? `${id}-place` : undefined}
            onChange={(e) => {
              setAddress(e.target.value);
              setError(undefined);
            }}
          />
          {error ? (
            <div id={`${id}-error`}>
              <InlineError message={error} />
            </div>
          ) : info ? (
            <div className="td-attach-place" id={`${id}-place`}>
              <LinkMark source={info.source} size={16} />
              <span>{info.kind}</span>
            </div>
          ) : null}
        </div>
        {info || startName ? (
          <div className="td-attach-field">
            <label htmlFor={`${id}-name`}>Name</label>
            <TextField id={`${id}-name`} autoComplete="off" maxLength={LIMITS.caption} placeholder={info?.name || info?.kind} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        ) : null}
        <Button type="submit" variant="primary" disabled={!address.trim()}>
          Attach link
        </Button>
      </form>
      {onUpload ? (
        <div className="td-attach-upload">
          <Button
            variant="outline"
            icon="upload"
            onClick={() => {
              // In the click itself: a browser opens its file picker only from one
              onUpload();
              close();
            }}
          >
            Upload files
          </Button>
          {uploadHint ? <span>{uploadHint}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
