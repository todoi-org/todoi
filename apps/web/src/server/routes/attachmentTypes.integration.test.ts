// Apps, installers and scripts (shared/uploads.ts › blockedName, executableBytes): the API refuses them as
// attachments, by name or by bytes, with 415, and refuses renaming a file to such a name (422).
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { app } from "../app";
import { db } from "../db";
import { attachments } from "../db/schema";
import { env } from "../env";

let robin: Person, itemId = "";

const upload = (...files: File[]) => {
  const form = new FormData();
  for (const f of files) form.append("files", f);
  return app.request(`/api/items/${itemId}/attachments`, { method: "POST", body: form, headers: { origin: env.APP_URL, cookie: robin.cookie } });
};
const stored = () => db.select().from(attachments).where(eq(attachments.itemId, itemId));

beforeAll(async () => {
  robin = await signUp("Robin");
  itemId = nanoid();
  expect((await call("/api/items", { cookie: robin.cookie, json: { id: itemId, title: "Installer notes" } })).status).toBe(201);
});

describe("file types an attachment can't be", () => {
  it("refuses an app, installer or script by its name, and a program by its bytes", async () => {
    const byName = await upload(new File(["@echo off"], "notes.txt"), new File(["@echo off"], "run.bat"));
    expect(byName.status).toBe(415);
    expect(await byName.json()).toMatchObject({ error: "run.bat can't be attached: apps, installers and scripts aren't accepted", code: "invalid" });
    const pe = new Uint8Array(0x90);
    pe.set([0x4d, 0x5a]);
    pe[0x3c] = 0x80;
    pe.set([0x50, 0x45, 0, 0], 0x80);
    const byBytes = await upload(new File([pe], "photo.png", { type: "image/png" }));
    expect(byBytes.status).toBe(415);
    expect((await byBytes.json()).error).toBe("photo.png can't be attached: apps, installers and scripts aren't accepted");
    expect(await stored()).toEqual([]);
  });

  it("takes everything else, scripts' source files included", async () => {
    const made = await upload(new File(["#!/bin/sh"], "deploy.sh"), new File(["%PDF-1.7"], "plan.pdf"));
    expect(made.status).toBe(201);
    expect((await stored()).map((a) => a.name).sort()).toEqual(["deploy.sh", "plan.pdf"]);
  });

  it("won't rename a file to such a name, as Windows would read it", async () => {
    const [file] = await stored();
    const rename = (name: string) => call(`/api/attachments/${file!.id}`, { method: "PATCH", cookie: robin.cookie, json: { name } });
    const refused = await rename("plan.EXE. ");
    expect(refused.status).toBe(422);
    expect((await refused.json()).error).toBe("A file can't be renamed to plan.EXE.: apps, installers and scripts aren't accepted");
    expect((await rename("plan.exe.pdf")).status).toBe(200);
  });
});
