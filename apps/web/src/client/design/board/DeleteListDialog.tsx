// DeleteListDialog — list ⋯ › Delete list, for a list that still has items: move them to another list of
// the project (the first by default) or delete them with it (the List and its Items go to the Trash, where Restore brings
// them back). An empty list needs no dialog: the host
// deletes it at once, with Undo in the toast. The host mounts it while it is open, so each opening starts afresh.
// Spec: DESIGN.md › Lists & Status linking.
import { useId, useState } from "react";

import { Choice } from "../core/Choice";
import { ConfirmDialog } from "../core/Dialog";
import type { IconName } from "../core/Icon";
import { Select } from "../core/Select";
import { count, quote } from "../core/text";

export type DeleteListChoice = { itemsTo: string } | { withItems: true };

export interface DeleteListDialogProps {
  /** The list's name */
  name: string;
  /** Its live top-level items */
  items: number;
  /** And its archived ones, which go where the live ones go */
  archived?: number;
  /** The project's other lists, in order: where the items can go */
  lists: ReadonlyArray<{ id: string; name: string; icon?: IconName | null }>;
  busy?: boolean;
  onConfirm: (choice: DeleteListChoice) => void;
  onClose: () => void;
}

export function DeleteListDialog({ name, items, archived = 0, lists, busy, onConfirm, onClose }: DeleteListDialogProps) {
  const group = useId();
  const [move, setMove] = useState(lists.length > 0);
  const [to, setTo] = useState<string | null>(lists[0]?.id ?? null);
  const them = items + archived === 1 ? "it" : "them";
  return (
    <ConfirmDialog
      open
      danger
      title={`Delete the List ${quote(name)}?`}
      body={`It has ${count(items, "item")}${archived ? ` (and ${archived} archived)` : ""}.`}
      confirmLabel="Delete List"
      busy={busy}
      busyLabel="Deleting…"
      onConfirm={() => onConfirm(move && to ? { itemsTo: to } : { withItems: true })}
      onClose={onClose}
    >
      <fieldset className="td-choices">
        <legend className="td-sr-only">Its Items</legend>
        <Choice
          name={group}
          checked={move}
          onChange={() => setMove(true)}
          icon="corner-down-right"
          title={`Move ${them} to another List`}
          disabled={!lists.length}
          detail={<Select aria-label="List to move the Items to" value={to} options={lists.map((l) => ({ value: l.id, label: l.name, ...(l.icon ? { icon: l.icon } : {}) }))} onChange={(v) => setTo(v)} tier="detached" width={260} />}
        >
          {lists.length ? null : "This is the Project's only List."}
        </Choice>
        <Choice name={group} checked={!move} onChange={() => setMove(false)} icon="trash-2" title={`Delete ${them} too`}>
          {`The List goes to the Trash with ${them}${archived === 1 ? ", the archived one too" : archived ? ", the archived ones too" : ""}.`}
        </Choice>
      </fieldset>
    </ConfirmDialog>
  );
}
