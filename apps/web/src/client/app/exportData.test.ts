import { describe, expect, it } from "vitest";

import { ApiError, type Item, type Label } from "../data/api";
import { parseProjectFile } from "./importData";
import { canonicalDoc } from "../../shared/projectDoc/normalize";
import { docItem, docSubitem } from "../../shared/projectDoc/model";
import { docToText, exportDocText, ExportRefused, fileSlug, itemToDoc, itemToMarkdown, itemsToCsv, runDownload, selectionDoc, type ProjectFile } from "./exportData";
import { useFeedback } from "./feedback";

const item = (over: Partial<Item>): Item =>
  ({ id: "x", projectId: "p", listId: "l1", parentItemId: null, keyNumber: 12, title: "Ship it, \"now\"", description: null, status: "DOING", priorStatus: null, done: false, priority: "HIGH", startDate: null, dueDate: "2026-10-03", dueTime: null, repeatRule: null, repeatCount: 0, cover: null, notification: null, unread: false, position: 0, createdBy: null, archivedAt: null, deletedAt: null, createdAt: "", updatedAt: "", labelIds: ["lb"], assigneeIds: ["u1"], attachmentCount: 0, ...over }) as Item;
const ctx = { prefix: "MP", labels: [{ id: "lb", name: "design" } as Label], people: [{ id: "u1", name: "Robin Ito" }], listName: () => "Doing" };
// A Project's document as the server reads it: nothing in it yet, so an Item is written from what the app shows.
const empty: ProjectFile = { doc: { title: "Website", uuid: "p", scope: "project", lists: [] }, fileIds: {} };

describe("export builders", () => {
  it("writes an item as Markdown with properties, subitems and comments", () => {
    const md = itemToMarkdown(item({ description: "Body **here**" }), ctx, { subitems: [item({ title: "a", done: true }), item({ title: "b" })], comments: [{ author: "Robin Ito", body: "ok", date: "Oct 1" }] });
    expect(md.startsWith('# MP-12 Ship it, "now"\n\nList: Doing · Status: Doing · Priority: High · Due: 2026-10-03 · Labels: design · Assignees: Robin Ito\n\nBody **here**')).toBe(true);
    expect(md).toContain("- [x] a\n- [ ] b");
    expect(md).toContain("**Robin Ito** · Oct 1\n\nok");
  });
  it("writes a view as task lists per list and a CSV with quoting", async () => {
    expect(await docToText("md", selectionDoc(empty, [{ name: "Doing", items: [item({})] }], ctx))).toBe('# Doing\n- [ ] Ship it, "now"\nstatus: doing, prio: high, tags: design, assignee: @Robin Ito, due: 2026-10-03, key: MP-12\n\n<!--\ntitle: Website\nuuid: p\nformat: Embridge v0.3.0, github.com/embridge-foundation/embridge\n-->\n');
    const csv = itemsToCsv([item({})], ctx);
    expect(csv.split("\n")[0]).toBe("Title,List,Status,Priority,Due,Labels,Assignee,Key");
    expect(csv.split("\n")[1]).toBe('"Ship it, ""now""",Doing,Doing,High,2026-10-03,design,Robin Ito,MP-12');
    expect(fileSlug("Helicopters Europe website!")).toBe("helicopters-europe-website");
  });
  it("writes a view as the Todoi project file in YAML and JSON", async () => {
    const doc = selectionDoc(empty, [{ name: "Doing", items: [item({})] }], ctx);
    expect(await docToText("yaml", doc)).toBe('format: "todoi.project"\nversion: 1\nminor: 0\nscope: "selection"\ntitle: "Website"\nuuid: "p"\nlists:\n  - name: "Doing"\n    items:\n      - key: "MP-12"\n        title: "Ship it, \\"now\\""\n        done: false\n        status: "doing"\n        priority: "high"\n        due: "2026-10-03"\n        labels:\n          - "design"\n        assignees:\n          - "Robin Ito"\n');
    expect(JSON.parse(await docToText("json", doc))).toEqual({ format: "todoi.project", version: 1, minor: 0, scope: "selection", title: "Website", uuid: "p", lists: [{ name: "Doing", items: [{ key: "MP-12", title: 'Ship it, "now"', done: false, status: "doing", priority: "high", due: "2026-10-03", labels: ["design"], assignees: ["Robin Ito"] }] }] });
  });
  it("picks a view's Items from the Project's document, in the view's order, with all their details", () => {
    const file: ProjectFile = {
      doc: { title: "Website", uuid: "p", scope: "project", lists: [{ id: "lst1", name: "Doing", items: [
        docItem("A", { id: "fa", key: "MP-1", labels: ["b", "a"], comments: [{ author: "sam", at: "2026-09-20 14:30", text: "Hi", depth: 1 }], attachments: [{ label: "spec", url: "https://example.com/api/attachments/x/file", image: false }], fields: { ref: "7" }, subitems: [docSubitem("A1", { id: "fa1", comments: [{ author: null, at: null, text: "Sub note", depth: 1 }] })] }),
        docItem("B", { id: "fb", key: "MP-2" }),
      ] }] },
      fileIds: { l1: "lst1", a: "fa", b: "fb", a1: "fa1" },
    };
    const doc = selectionDoc(file, [{ listId: "l1", name: "Doing", items: [item({ id: "b", title: "B" }), item({ id: "a", title: "A" }), item({ id: "new", title: "Just made", keyNumber: 3 })] }, { name: "High", items: [item({ id: "a1", title: "A1" })] }], ctx);
    expect(doc).toMatchObject({ title: "Website", uuid: "p", scope: "selection" });
    expect(doc.lists.map((l) => [l.id, l.items.map((i) => [i.id, i.key, i.title])])).toEqual([["lst1", [["fb", "MP-2", "B"], ["fa", "MP-1", "A"], [null, "MP-3", "Just made"]]], [null, [["fa1", null, "A1"]]]]);
    const a = doc.lists[0]!.items[1]!;
    expect(a).toMatchObject({ labels: ["a", "b"], fields: { ref: "7" }, comments: [{ text: "Hi" }], attachments: [{ label: "spec" }] });
    expect(a.subitems[0]!.comments).toEqual([{ author: null, at: null, text: "Sub note", depth: 1 }]);
  });
  it("writes an item as a project file that Import reads back", async () => {
    const doc = itemToDoc("Website", item({ description: "Body" }), ctx, { subitems: [item({ title: "a", done: true, keyNumber: 13 })], comments: [{ author: "Robin Ito", at: "2026-10-01", text: "ok", depth: 1 }, { author: "Sam", at: "2026-10-02", text: "yes", depth: 2 }], attachments: [{ label: "spec.pdf", url: "https://example.com/api/attachments/a1/file", image: false }] });
    for (const format of ["yaml", "json"] as const) {
      const plan = parseProjectFile(await docToText(format, doc));
      expect(plan.warnings).toEqual(["1 attachment link comes along as a link. The files themselves aren't copied"]);
      expect(plan.name).toBe("Website");
      expect(plan.lists.map((l) => [l.name, l.items.map((i) => [i.title, i.subitems.map((s) => s.title)])])).toEqual([["Doing", [['Ship it, "now"', ["a"]]]]]);
      expect(plan.doc!.lists[0]!.items[0]!).toMatchObject({ description: "Body", attachments: [{ label: "spec.pdf", url: "https://example.com/api/attachments/a1/file" }], comments: [{ author: "Robin Ito" }, { author: "Sam", depth: 2 }] });
    }
  });

  it("writes who made an Item outside any Project, or just made, as the Project's own document would", async () => {
    const opus = { provider: "Claude", model: "Opus", version: "5.6" };
    const fields = { author: "Robin with Claude Opus 5.6", "author-agent": "Scout for @martin", ref: "7" };
    const credited = item({ syncExtra: { fields }, creator: { userId: "u1", agent: "Scout", model: "Claude Opus 5.6", for: [{ name: "martin" }], ai: opus } });
    const creator = { person: "Robin", agent: { name: "Scout", for: "@martin" }, ai: opus };
    for (const doc of [itemToDoc("Inbox", credited, ctx, { subitems: [credited] }), selectionDoc(empty, [{ name: "Doing", items: [credited] }], ctx, [item({ ...credited, id: "sub", parentItemId: "x" })])]) {
      const [top] = JSON.parse(await docToText("json", doc)).lists[0].items;
      for (const made of [top, top.subitems[0]]) expect(made).toMatchObject({ fields, creator });
      expect(await docToText("md", doc)).toContain("author: Robin with Claude Opus 5.6, author-agent: Scout for @martin");
      expect(parseProjectFile(await docToText("json", doc)).warnings).toEqual(["Fields Todoi doesn't show yet are kept with their Items for export: ref"]);
    }
  });
  it("writes JSON as version 1.1 when it says who made an Item, and as 1.0 for tools that ask for it", async () => {
    const doc = itemToDoc("P", item({ syncExtra: { fields: { author: "Robin with Claude Opus 5.6", "author-agent": "Scout" } }, creator: { userId: "u1", agent: "Scout", model: "Claude Opus 5.6", ai: { provider: "Claude", model: "Opus", version: "5.6" } } }), ctx);
    const [now, older] = [JSON.parse(await exportDocText("json", doc)), JSON.parse(await exportDocText("json", doc, 0))];
    expect([now.minor, older.minor]).toEqual([1, 0]);
    expect(older.lists[0].items[0]).not.toHaveProperty("creator");
    expect(older.lists[0].items[0].fields).toEqual({ author: "Robin with Claude Opus 5.6", "author-agent": "Scout", "author-provider": "Claude", "author-model": "Opus", "author-version": "5.6" });
    // Both read back as the same credit.
    const read = (file: unknown) => canonicalDoc(parseProjectFile(JSON.stringify(file)).doc!).lists;
    expect(read(older)).toEqual(read(now));
  });

  it("won't download a JSON selection without all of its Items' details", () => {
    expect(() => selectionDoc(empty, [{ name: "Doing", items: [item({})] }], ctx, [], true)).toThrow(/details/i);
  });

  it("downloads JSON at Import's limits, but refuses to write a file that cannot come back", async () => {
    const subitems = Array.from({ length: 500 }, (_, i) => docSubitem(`S${i}`));
    const comments = Array.from({ length: 200 }, () => ({ author: null, at: null, text: "OK", depth: 1 }));
    const task = docItem("Task", { subitems, comments });
    const lists = Array.from({ length: 50 }, (_, i) => ({ id: null, name: `L${i}`, items: i ? [] : [task] }));
    const doc = { ...empty.doc, lists };
    const plan = parseProjectFile(await exportDocText("json", doc));
    expect(plan.doc?.lists).toHaveLength(50);
    expect(plan.doc?.lists[0]?.items[0]).toMatchObject({ subitems, comments });
    await expect(exportDocText("json", { ...doc, lists: [...lists, { id: null, name: "Extra", items: [] }] })).rejects.toThrow("51 Lists");
    await expect(exportDocText("json", { ...doc, lists: [...lists, { id: null, name: "Extra", items: [] }] })).rejects.toBeInstanceOf(ExportRefused);
    task.comments.push(comments[0]!);
    task.subitems.push(subitems[0]!);
    await expect(exportDocText("json", doc)).rejects.toThrow("501 Subitems");
    task.subitems.pop();
    await expect(exportDocText("json", doc)).rejects.toThrow("201 Comments");
  });
});

describe("runDownload", () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("says why a download failed and offers Retry, which runs it again", async () => {
    useFeedback.setState({ toast: null, stack: [] });
    let calls = 0, done = 0;
    runDownload("json", async () => {
      if (++calls === 1) throw new Error("The server didn't answer");
    }, () => done++);
    await settle();
    const toast = useFeedback.getState().toast;
    expect(toast).toMatchObject({ message: "Couldn't export as JSON: The server didn't answer", icon: "circle-alert", actionLabel: "Retry", standalone: true });
    // Retry isn't an undo: nothing lands on the stack behind Z.
    expect(useFeedback.getState().stack).toEqual([]);
    toast!.undo!();
    // The failure goes as Retry starts, so it can't be pressed twice.
    expect(useFeedback.getState().toast).toBeNull();
    await settle();
    expect([calls, done]).toEqual([2, 1]);
  });

  it("offers no Retry where another try fails the same way", async () => {
    const failWith = async (error: Error) => {
      useFeedback.setState({ toast: null, stack: [] });
      runDownload("json", () => Promise.reject(error), () => undefined);
      await settle();
      const toast = useFeedback.getState().toast;
      return { message: toast?.message, action: toast?.undo ? toast.actionLabel : null };
    };
    // A file Import wouldn't take back comes out the same every time; its reason says what to export instead.
    expect(await failWith(new ExportRefused("The file has 51 Lists. Export a smaller selection"))).toEqual({ message: "Couldn't export as JSON: The file has 51 Lists. Export a smaller selection", action: null });
    // A request the server refused: the Project is gone, or the session ended (Sign in, as for any failed request).
    expect(await failWith(new ApiError(404, "This Project doesn't exist"))).toEqual({ message: "Couldn't export as JSON: This Project doesn't exist", action: null });
    expect(await failWith(new ApiError(401, "Your session ended"))).toEqual({ message: "Couldn't export as JSON: Your session ended", action: "Log in" });
    // A tab on an old build can't load the new writer: the reason says to reload.
    expect(await failWith(new TypeError("Failed to fetch dynamically imported module: https://example.com/assets/yaml-abc.js"))).toEqual({ message: "Couldn't export as JSON: Todoi was updated. Reload the page to get the new version.", action: null });
  });
});
