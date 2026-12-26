# API tokens

A token lets a tool use Todoi with your permissions, without your password. You decide what it may do, which Projects it reaches and when it expires. You need a Todoi account: a guest workspace can't create tokens.

## Create a token

1. Open **Account › API tokens** (`/account?s=tokens` on your server).
2. Name the token after the place it will be used, such as `CI deploy`.
3. Choose when it expires: 30 days, 90 days, 180 days or 1 year. Every token expires.
4. Choose its access and its Projects, from the table below.
5. Click **Create token** and copy it straight away. Todoi shows it once.

| Choice | What it means |
| --- | --- |
| Read only | It can look, but never change anything. The default |
| Read and write | It can change what you can change |
| All Projects and the Inbox | Every Project you're in, including ones you join later. The default |
| Only the Projects I pick | Up to 50 projects. Not your Inbox, no exports, and no new Projects |

## Keep it safe

- Treat a token like a password. Keep it in your tool's secret settings, never in a file you commit.
- Give each tool its own token, with the least access it needs.
- A token never does more than you can, and only uses the API's listed operations. It can't manage tokens, sign-in settings, members, invites or the account itself.
- A token's access and Projects are fixed. To change them, create a new token and revoke the old one.

## Revoke a token

1. Open **Account › API tokens**.
2. Click **Revoke** beside the token. It stops working at once, and this can't be undone.

The list shows when each token was last used, so a forgotten one is easy to spot.

## Send requests

Send the token with every request to `/api/v1` on your server. These pages use `https://tasks.example.com` as its address:

```
Authorization: Bearer tdi_…
Content-Type: application/json
```

Each token can make 600 requests every 10 minutes; the `RateLimit-Remaining` header says how many are left. `GET https://tasks.example.com/api/v1` checks a token: it answers with your name and what the token may do. [The API](api.md) lists the main operations.

## If a request is refused

| The answer | What to do |
| --- | --- |
| 401 This API token isn't valid | Check that you copied all of it, or create a new one |
| 401 This API token was revoked | Create a new one |
| 401 This API token expired on… | Create a new one |
| 401 API tokens work on /api/v1 | Send the request to `/api/v1` |
| 403 This API token can only read | Create a Read and write token |
| 400 colour isn't a field of this request | Use the field the answer suggests or lists |
| 403 This API token can't reach… | The Project, the Inbox or the export is outside the token's Projects. Create a token that includes it |
| 404 That isn't part of Todoi's API v1 | Use an operation that `/api/v1/openapi.json` lists |
| 429 This API token made too many requests | Wait the number of seconds in the `Retry-After` header |
| 429 Too many requests with an API token that doesn't work | Fix the token, then wait the seconds in `Retry-After` |
