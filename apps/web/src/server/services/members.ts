import { and, eq } from "drizzle-orm";

import { formatCount } from "../../shared/accountLimits";
import type { MemberRole } from "../../shared/enums";
import { db } from "../db";
import { members, projects, users } from "../db/schema";
import { ApiFailure } from "../errors";
import { sayingAccountLimit } from "./accountLimits";
import { logActivity } from "./activity";

type MembershipChange =
  | { kind: "transfer"; userId: string }
  | { kind: "set"; userId: string; role: Exclude<MemberRole, "owner"> }
  | { kind: "remove"; userId: string };

/**
 * Serialize membership changes with handovers and recheck authority inside the lock. The account caps hold at the
 * commit: a new member past their Projects limit, or a new owner past its Items, is refused in words about them.
 */
export async function changeMembership(projectId: string, actorId: string, change: MembershipChange) {
  return sayingAccountLimit(actorId, () => changeRoster(projectId, actorId, change), async (refusal) => {
    if (refusal.userId !== change.userId || refusal.userId === actorId) return undefined;
    const [who] = await db.select({ name: users.name }).from(users).where(eq(users.id, refusal.userId));
    const name = who?.name ?? "That person";
    const n = formatCount(refusal.limit);
    return refusal.kind === "projects" ? `${name} is in ${n} projects, the most an account can have.` : `${name} can't own this Project: it would take them past ${n} items, the most an account can have.`;
  });
}

async function changeRoster(projectId: string, actorId: string, change: MembershipChange) {
  return db.transaction(async (tx) => {
    const [project] = await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).for("update");
    if (!project) throw new ApiFailure(404, "Project not found");
    const roster = await tx.select().from(members).where(eq(members.projectId, projectId));
    const actor = roster.find((m) => m.userId === actorId);
    const target = roster.find((m) => m.userId === change.userId);
    const selfRemoval = change.kind === "remove" && change.userId === actorId;
    if (!selfRemoval && actor?.role !== "owner" && actor?.role !== "admin") throw new ApiFailure(403, "Only Project admins can change membership");
    if (change.kind === "transfer") {
      if (actor?.role !== "owner") throw new ApiFailure(403, "Only the owner can transfer ownership");
      if (!target || target.userId === actorId || target.role === "owner") throw new ApiFailure(400, "Choose another Project member");
      const [user] = await tx.select().from(users).where(eq(users.id, target.userId));
      if (!user || user.isAnonymous) throw new ApiFailure(400, "The new owner needs a registered account");
      await tx.update(members).set({ role: "admin" }).where(and(eq(members.projectId, projectId), eq(members.userId, actorId)));
      await tx.update(members).set({ role: "owner" }).where(and(eq(members.projectId, projectId), eq(members.userId, target.userId)));
      await logActivity(tx, { projectId, actorId, type: "member", text: `transferred ownership to ${user.name}` });
    } else {
      if (target?.role === "owner") throw new ApiFailure(409, "Transfer ownership before changing or removing the owner");
      if (change.kind === "set") {
        await tx.insert(members).values({ projectId, userId: change.userId, role: change.role }).onConflictDoUpdate({ target: [members.projectId, members.userId], set: { role: change.role } });
        if (target && target.role !== change.role) {
          const [who] = await tx.select({ name: users.name }).from(users).where(eq(users.id, change.userId));
          if (who) await logActivity(tx, { projectId, actorId, type: "member", text: `changed ${who.name}'s role to ${change.role}` });
        }
      } else if (target) {
        await tx.delete(members).where(and(eq(members.projectId, projectId), eq(members.userId, change.userId)));
        const [who] = selfRemoval ? [] : await tx.select({ name: users.name }).from(users).where(eq(users.id, change.userId));
        await logActivity(tx, { projectId, actorId, type: "member", text: selfRemoval ? "left the Project" : who ? `removed ${who.name} from the Project` : "removed a Project member" });
      }
    }
  });
}
