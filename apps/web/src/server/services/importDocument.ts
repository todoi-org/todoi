// Import of a todoi file or an Embridge file: a new Project made from its project document
// (projectDoc.ts › writeProjectDoc), so file ids, custom fields, every assignee, attachment links, due times and a Subitem's own properties arrive. What todoi
// has no screen for yet is kept with the Item and written back by every export. Spec: DESIGN.md › Import.
import { asc, eq } from "drizzle-orm";

import { namesImporter } from "../../shared/import";
import { withIds } from "../../shared/projectDoc/normalize";
import { docEntries, type ProjectDoc } from "../../shared/projectDoc/model";
import { db } from "../db";
import { lists, users, type List, type Project } from "../db/schema";
import { logActivity } from "./activity";
import { writeProjectDoc } from "./projectDoc";
import { createProject } from "./projects";

export interface ImportDocumentInput {
  id: string;
  groupId: string;
  name: string;
  doc: ProjectDoc;
}

export async function importDocument({ id, groupId, name, doc }: ImportDocumentInput, userId: string): Promise<{ project: Project; lists: List[]; items: number }> {
  return db.transaction(async (tx) => {
    const { project } = await createProject({ id, groupId, name }, userId, tx);
    // The new Project's only member is the importer: an assignee that names them (their name, first name, handle or
    // email) is them; any other name is kept with the Item for export (Review says so).
    const [me] = await tx.select({ name: users.name, nickname: users.nickname, email: users.email }).from(users).where(eq(users.id, userId));
    const mine = (names: string[]) => [...new Set(names.map((a) => (me && namesImporter(a, me) ? me.name : a)))];
    // The route's schema has tidied the document as a reader would (shared/import.ts › tidyImportDoc).
    const own = withIds({
      ...doc,
      lists: doc.lists.map((l) => ({ ...l, items: l.items.map((it) => ({ ...it, assignees: mine(it.assignees), subitems: it.subitems.map((s) => ({ ...s, assignees: mine(s.assignees) })) })) })),
    });
    await writeProjectDoc(tx, project, own, userId);
    const made = await tx.select().from(lists).where(eq(lists.projectId, project.id)).orderBy(asc(lists.position));
    const count = docEntries(own).length;
    await logActivity(tx, { projectId: project.id, actorId: userId, type: "settings", text: `imported ${count} item${count === 1 ? "" : "s"} into ${made.length} list${made.length === 1 ? "" : "s"}` });
    return { project, lists: made, items: count };
  });
}
