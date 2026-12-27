# The API

How a script or another app reads and changes Todoi on someone's behalf. In the examples, `https://tasks.example.com` stands for the address of the person's Todoi server.

## Use a token

The person creates a token in Account › API tokens (https://tasks.example.com/account?s=tokens) and gives it to you. Send it with every request. The token uses Todoi with that person's permissions until it expires or they revoke it, and never does more than they could. It is Read only or Read and write, and reaches all Projects and the Inbox, or only picked Projects.

```
Authorization: Bearer tdi_…
Content-Type: application/json
```

`GET https://tasks.example.com/api/v1` with the token says whom it acts for, what it may do and where to start.

Activity entries show the person who granted access and that the change came through the API, for example “Maya via API”. The token name stays private. [API tokens](api-tokens.md) covers creating, limiting and revoking tokens.

## Operations

JSON and multipart uploads over HTTPS. Paths start at `https://tasks.example.com/api/v1`.

- An Item's key, such as `MP-102`, works wherever a path has an Item's `:id`.
- `GET` operations work with any token. The others need a Read and write token.
- A field marked `?` is optional. Todoi picks the `id` of anything you add, unless you send one of your own.
- The OpenAPI 3.1 document at https://tasks.example.com/api/v1/openapi.json has every field's type and each reply's shape. If this page and that document differ, the document is right.

### Account

- `GET /`: what the API is, where its docs are, whom the token acts for and what it may do
- `GET /me`: the person the token acts for, with their preferences and the id of their Inbox List
- `GET /me/export`: everything the person can see, as a `.zip` Todoi archive. Not for a token limited to some Projects

### Projects

- `GET /groups`: Project groups with their Projects. A limited token sees only its Projects
- `GET /projects?slug=`: the Project behind the short id in its link, such as `epd5vjxy38`
- `GET /projects/:id`: a Project with its Lists and members
- `GET /projects/:id/document`: a whole Project as its [project file](project-file.md) holds it: Lists, Items, Subitems and Comments
- `GET /activity?projectId=`: a Project's recent activity, newest first
- `GET /archive`: archived Projects and Items, and what is in the Trash. `?projectId=` gives one Project's Items and Lists
- `POST /projects`: add a Project to one of the person's Project groups: `{ "groupId", "name", "lists"?, "icon"?, "color"?, "visibility"?, "defaultView"?, "copyFrom"? }`. Not for a token limited to some Projects
- `PATCH /projects/:id`: change a Project: `{ "name"?, "description"?, "icon"?, "color"?, "background"? }`. Its owner and admins only
- `POST /projects/:id/archive`: archive a Project. Its owner and admins only
- `POST /projects/:id/restore`: bring a Project back from the Archive or the Trash. Its owner and admins only

`lists` is up to 20 pairs of a name and a Status role, such as `[["To-do", "TODO"], ["Done", "DONE"]]`. The role can be left out. `visibility` is `private`, `shared` or `public`, and `defaultView` is `list`, `board` or `calendar`.

### Lists and labels

- `POST /lists`: add a List to a Project: `{ "projectId", "name", "statusRole"?, "icon"? }`
- `PATCH /lists/:id`: rename, reorder, hide or restyle a List: `{ "name"?, "statusRole"?, "applyToExisting"?, "position"?, "hidden"?, "icon"?, "color"? }`
- `GET /labels?projectId=`: a Project's labels
- `POST /labels`: add a label to a Project: `{ "projectId", "name", "color" }`
- `PATCH /labels/:id`: rename, recolor or reorder a label: `{ "name"?, "color"?, "position"? }`

A `statusRole` is `NEW`, `BACKLOG`, `TODO`, `DOING`, `REVIEW`, `DONE`, `CANCELED` or `null`. A label's `color` is one of `green`, `yellow`, `orange`, `red`, `pink`, `blue`, `teal`, `lime`, `forest`, `olive`, `brown`, `maroon`, `purple`, `navy`, `ocean` and `gray`.

### Items

- `GET /items`: the Items of a Project (`?projectId=`) or a List (`?listId=`). With neither, the Inbox. `?assignee=me&dueBy=YYYY-MM-DD` gives the person's open Items across Projects, soonest first
- `GET /items/:id`: one Item
- `GET /items/:id/details`: an Item's labels, assignees, watchers, Comments, relations, Subitems and attachments
- `GET /projects/:id/items/:key`: the id of the Item with this key in a Project
- `POST /items`: add an Item: `{ "title", "listId"?, "parentItemId"?, "description"?, "status"?, "priority"?, "startDate"?, "dueDate"?, "dueTime"?, "labelIds"?, "newLabels"?, "assigneeIds"?, "position"? }`. Without `listId` it goes to the Inbox. The reply has its `id`, `key` and `url`
- `PATCH /items/:id`: change an Item's fields: title, description, status, priority, dates, `repeatRule`, `cover`, `parentItemId` and `position`. `{ "done": true }` completes it, `{ "archived": true }` archives it and `{ "deleted": true }` sends it to the Trash; `false` brings it back. `creator` corrects who made it: `{ "userId"?, "name"?, "agent"?, "model"?, "ai"? }`, with at least a person (`userId` or `name`), an agent or an `ai`; `model` is the AI's name as one text, and `null` goes back to what Todoi recorded
- `POST /items/:id/move`: move an Item to another List or place: `{ "listId", "position"? }`
- `PUT /items/:id/labels`: set an Item's labels: `{ "labelIds" }`. The list replaces the labels it had
- `PUT /items/:id/assignees`: set an Item's assignees: `{ "userIds" }`. The list replaces the assignees it had
- `POST /items/:id/relations`: relate an Item to another: `{ "targetId", "type" }`, where `type` is `blocked_by`, `blocks` or `related`
- `DELETE /items/:id/relations`: remove a relation, with the same two fields
- `DELETE /items/:id`: move an Item to the Trash, where it waits 90 days

A `status` takes the same seven values as a `statusRole`. `priority` is `URGENT`, `HIGH`, `MEDIUM`, `LOW` or `null`. Dates are `YYYY-MM-DD`. `position` is `top` or `bottom` when you add an Item.

### Comments

- `POST /items/:id/comments`: comment on an Item: `{ "body", "replyToId"? }`
- `PATCH /comments/:id`: edit a Comment the person wrote: `{ "body" }`
- `DELETE /comments/:id`: delete a Comment the person wrote

### Attachments and covers

- `GET /items/:id/attachments`: an Item's attachments
- `GET /attachments/:id/file`: download an attachment
- `POST /items/:id/attachments`: upload one file as multipart form data, and optionally make it the Item's cover: `file`, `requestId`, `expectedKey`, `cover?`, `expectedCover?`
- `POST /items/:id/cover`: use an image already on the Item as its cover: `{ "expectedKey", "expectedCover", "attachmentId" }`

[Attach a file or set a cover](#attach-a-file-or-set-a-cover) explains `requestId`, `expectedKey` and `expectedCover`.

### Search

- `GET /search?q=`: find Items by title or key. `limit?`
- `GET /search/full?q=`: search titles, descriptions and Comments. Filters: `projectId?`, `status?`, `assignee?`, `archived?`. Pages: `offset?`, and `limit?`, which is 20 unless you say and 50 at most

## Attach a file or set a cover

Read the Item first with `GET /items/:id` and compare its key and title with what you were asked for. The reply includes its attachments with their ids, and the current `cover`, which is `null` when there is none.

**A file on your device:** send one file as multipart form data. For example, after checking that AM-36 has no cover, a script can upload an image and make it the cover in one request:

```sh
curl --fail-with-body "https://tasks.example.com/api/v1/items/$ITEM_ID/attachments" \
  -H "Authorization: Bearer $TODOI_TOKEN" \
  -F "file=@map.v2.final.PNG" \
  -F "expectedKey=AM-36" -F "requestId=$REQUEST_ID" \
  -F "cover=true" -F "expectedCover=null"
```

For an Inbox Item, send an empty `expectedKey` in the form or `null` in JSON. For an ordinary attachment, leave out both cover fields. To replace a cover, send the current cover object from the Item, encoded as JSON in the form. If the cover changed meanwhile, the upload stops.

**An image already attached:** `POST /items/:id/cover` with JSON: the Item's key as `expectedKey`, the image's `attachmentId` and the current `cover` as `expectedCover`.

Use a fresh `requestId` for each upload, with 8–128 letters, digits, underscores or hyphens. If the response is lost, retry with the same id and inputs. Receipts are kept for 30 days. A retry returns the attachment id and the **current** cover, even if someone changed it since. After a conflict, read the Item again before choosing what to do.

## Replies and errors

- A request that isn't one of these answers 404, also for the app's own routes.
- An error has a status code and a plain sentence in `error`, a `code` such as `invalid` or `not_found`, and `fields` naming each field that was refused. A field a request doesn't take is refused, not ignored.
- Each token can make 600 requests every 10 minutes. Replies carry `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`.
- To retry a write safely, send the same `X-Todoi-Operation-Id` header again (8–128 letters, digits, underscores or hyphens). Todoi applies it once.

[If a request is refused](api-tokens.md#if-a-request-is-refused) lists the answers a token can get and what to do about each.

## Good manners

- Your own `id`, when you send one to know it before the reply, is 21 characters from `A–Z a–z 0–9 _ -`.
- Show the person the sentence in `error` rather than guessing what went wrong.
- Slow down before you reach the rate limit.
- Read before you write, and delete or archive only when the person asked you to.
