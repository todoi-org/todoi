// Delete Project group asks first, in the app's words: the Project group and its Project by their content-type
// names, and the people who share its Projects named, since they lose access. Cancel deletes nothing.
// A throwaway account owns the Project group; Sam (from the sample workspace) is a member of its Project.
import { expect, test } from "@playwright/test";
import { nanoid } from "nanoid";

import type { ProjectDetail } from "../../src/client/data/api";
import { freshProject, seedProjectId, signIn, trackAccounts } from "./helpers";

const accounts = trackAccounts(test);

test("Delete Project group names its Project and the members who lose access, and Cancel keeps it", async ({ page, baseURL }) => {
  await signIn(page);
  const seed = (await (await page.request.get(`/api/projects/${await seedProjectId(page)}`)).json()) as ProjectDetail;
  const sam = seed.members.find((m) => m.role !== "owner")!;
  const up = await page.request.post("/api/auth/sign-up/email", { data: { name: "Group delete", email: `group-delete-${nanoid(8).toLowerCase()}@example.test`, password: "group-delete-test-password" }, headers: { origin: new URL(baseURL!).origin } });
  expect(up.ok(), await up.text()).toBeTruthy();
  // A request-made account: the page never sees its sign-up, so name it for the cleanup
  accounts.own(((await up.json()) as { user: { id: string } }).user.id);
  const groupId = nanoid();
  expect((await page.request.post("/api/groups", { data: { id: groupId, name: "Ada's work", keyPrefix: "AW" } })).status()).toBe(201);
  const f = await freshProject(page, "Shared plan", { groupId });
  expect((await page.request.put(`/api/projects/${f.projectId}/members/${sam.userId}`, { data: { role: "editor" } })).ok()).toBeTruthy();

  await page.goto("/groups");
  await page.getByRole("button", { name: "Delete Ada's work" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("heading")).toHaveText("Delete “Ada's work” and its Project?");
  await expect(dialog).toContainText(`“${f.name}” goes to the Trash with it. ${sam.name} will lose access.`);
  await expect(dialog.getByRole("button", { name: "Delete Project group and Project" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).last().click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Delete Ada's work" })).toBeVisible();
});
