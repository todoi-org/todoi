# Your account

You can use Todoi without an account. An account keeps your work for good, lets you log in on other devices and lets you work with others.

## Guest workspace or account

Opening Todoi gives you a guest workspace, without a name or an email address. It belongs to the browser you opened it in. Whoever runs your server can turn guest workspaces off (sign-up by invite only), or stop new accounts.

| | Guest workspace | Account |
| --- | --- | --- |
| Projects, Lists, Items and views | Yes | Yes |
| Kept | Until 7 days after you last used it, or until you clear your cookies | Until you delete it |
| Log in on another device | No | Yes |
| Invite people, or join through an invite | No | Yes, with a confirmed email address |
| Open a Shared Project's link | No | Yes |
| [API tokens](api-tokens.md) | No | Yes |
| Attachments | 2 MB a file, 4 MB in total | 10 MB a file, 200 MB in total. See [file limits](attachments-and-covers.md#limits) |
| Projects you're in | Up to 50 | Up to 1,000 |
| Items in your Projects and Inbox | Up to 10,000 | Up to 100,000 |
| Text in them | Up to 20 MB | Up to 100 MB |

Once that time is up, you can’t get back into a guest workspace. Todoi deletes it about 8 days after you last used it, unless other people work in one of its Projects.

Projects count whatever your role in them; Items count in the Projects you own, whoever added them, and Subitems and archived Items count too. Nothing in the Trash counts. Settings › Storage & sync shows how many you have. At the most, Todoi says so where you add one: leave or delete a Project, or delete Items, to make room.

Text is what you and others write in the Projects you own and in your Inbox: titles, descriptions, Comments and links. 20 MB is about 10,000 pages. Text in the Trash counts until it is deleted from there, and each Item or Comment counts as at least 200 bytes. Attachments have [their own limits](attachments-and-covers.md#limits).

## Create an account

1. Click your avatar at the top of the sidebar and choose **Create account**.
2. Enter your name, your email address and a password of at least 10 characters.
3. Open the link in the email Todoi sends, to confirm your address.

What you made as a guest moves into the account. Logging in to an account you already have does the same.

The confirmation email, and the login and password links below, need email set up on your server. Without it, Todoi writes each email to a folder on the server instead of sending it, so ask whoever runs it for the link.

A confirmed address is needed to invite people, to join through an invite and to get emails. Accepting an invite from the link in its email confirms the address too, so you can create the account and join at once. To send the link again, open Account › Security and click **Send confirmation** beside **Verified primary email**. The link works for 24 hours.

## Log in

| With | How |
| --- | --- |
| Email and password | Enter both and click **Log in** |
| A passkey | Click **Log in with a passkey**, or pick the passkey your browser offers in the email field |
| A link by email | Enter your email address, click **Email me a login link** and open the link in the email |

A login link logs you in on the device where you open it, so you can ask for it on your computer and open it on your phone. It works once, for 15 minutes. Only an address with a Todoi account gets one.

Forgot your password? Click **Forgot password?**, enter your address and click **Send reset link**. The link in the email works once, for 1 hour.

The account menu under your avatar shows your email address under your name, so you can tell accounts apart. **Log out** is in the same menu. You then get a new, empty guest workspace, or are asked to log in where the server has no guest workspaces.

## Passkeys

A passkey logs you in with your fingerprint, face or screen lock instead of a password.

1. Open Account › Sign-in methods and click **Manage** beside **Passkeys**.
2. Click **Add a passkey**.
3. Enter your password to confirm it's you, then follow the steps your device shows.

In the same dialog you can rename a passkey or remove it. A removed passkey can't log you in anymore.

## Change your email or password

Both are in Account › Sign-in methods.

- **Change email**: enter the new address, click **Send confirmation link** and confirm it's you. Open the link sent to the new address within 24 hours. Until then you log in with the old one, and the **Primary email** row shows the change is waiting.
- **Change password**: leave **Log out other devices** ticked to end your sessions elsewhere at the same time.

## My activity

Account › My activity lists your latest 50 changes, newest first, in the Projects you're a member of, with each Project's name. Filter by kind or by Project, and click an Item's key to open it. Changes in a Project you left, or one in the Trash, aren't shown.

## Devices

Account › Devices lists every device that is logged in, with when it was last seen. Click **Log out** beside one to end its session, or **Log out others** in Account › Security to keep only this device.

## Delete your account

1. Export first if you want a copy: see [Import and export](import-and-export.md#export-everything).
2. Open Account › Data and click **Delete** beside **Delete my account**.
3. Review what goes: your Account details, your Project groups, the Projects only you work in, their attachments and your Inbox. Click **Continue**.
4. Type your account's email address, click **Delete account** and confirm it's you.

You are logged out on every device at once. This can't be undone.

A Project you own that other members work in needs a new Owner first: [transfer it](share-a-project.md#leave-or-hand-over-a-project), and the dialog lets you continue. Projects that other people own stay, with your Comments in them.

## Good to know

- Your profile is in Account › Profile: your display name, your handle for `@name` mentions and [Quick add](quick-add.md), and an avatar image (PNG, JPEG, GIF or WebP, up to 2 MB) or color.
- Logging in with GitHub or Google is switched off unless whoever runs your server turns it on.
- Logging out doesn't erase what Todoi keeps on the device: see [Work offline](work-offline.md).
