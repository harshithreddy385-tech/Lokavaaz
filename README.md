# Lokavaaz

Lokavaaz is a pilot for private society decisions and a publicly readable complaints board. It uses Node.js with PostgreSQL or local SQLite. See [PostgreSQL setup and deployment](POSTGRES-SETUP.md) for the PostgreSQL connection and first startup. There is no government connection.

## Publish an update

The public trial runs at [lokavaaz.vercel.app](https://lokavaaz.vercel.app/). Run `npm test` on Node.js 24, commit the application changes, and push or merge them into `main`. Vercel builds that branch and updates the public site after a successful deployment. Check the commit in the Vercel project's **Deployments** tab and open [the health check](https://lokavaaz.vercel.app/healthz) to confirm database connectivity.

Vercel serves `public/` and routes requests to `api/index.mjs` using `vercel.json`. The production database is a separate Neon PostgreSQL database. Keep `DATABASE_URL` in Vercel's production environment. Previews need their own database for API requests. Never commit credentials, local data, or the `.vercel/` directory.

### Google sign-in on Vercel

The Google Cloud web client for the live site uses `https://lokavaaz.vercel.app` as its authorized JavaScript origin. Set only its public identifier as `GOOGLE_WEB_CLIENT_ID` in Vercel Production. Google Identity Services returns a signed ID token to the browser. The server verifies it against Google's public keys and the browser's sign-in nonce before starting a session. The existing local redirect flow and its client secret stay on the development machine.

## City directory and admin portal

Open **More → Find your city** to browse public groups. Signed-in members can create separate profiles for the same city. Verified groups appear first among matches. The badge reflects a review by Lokavaaz. It does not grant government authority or access to a private society.

Set `LOKAVAAZ_ADMIN_EMAIL` on the server to the owner's Google address and restart or redeploy. Sign in through Google with that address and open **More → Admin portal**. Password-only accounts and demos cannot administer the directory. Leave the setting empty to disable portal access.

Check the group, region and creator before verifying. You can revoke a badge, hide a listing or restore it without a badge. Each decision requires a private note and appears in the decision log. Hiding a listing leaves city reports intact.

## Run on Windows

1. Install Node.js 24 or newer if needed. Extract the entire ZIP. For PostgreSQL, follow [the setup guide](POSTGRES-SETUP.md) first.
2. Double-click **start.cmd** or run `node server.mjs` from this directory.
3. Keep the server running and visit [Lokavaaz](http://127.0.0.1:4173/). Use [the public board](http://127.0.0.1:4173/#public) to start with public records.
4. Stop a foreground server with Ctrl+C. If a server already uses this port, open the link above or set a different `PORT` before starting another copy.

The default server listens on the local computer only. Without `DATABASE_URL`, the first run creates a local SQLite database in `data/`. With `DATABASE_URL`, the server initializes PostgreSQL. The bundled SQLite library may print an experimental warning.

## Invite people on the same network

To let other computers or phones on the same Wi-Fi use the app, start **start-lan.cmd** instead. It prints a network address such as `http://192.168.1.20:4173`; keep the window open and share that address with the group. If Windows Firewall asks, allow Node.js on private networks. The server accepts requests for its local network addresses and localhost only.

One person signs in, chooses **Account → Add community** and shares the invitation code with residents. Each resident signs in, chooses **Colony → Join with code**, enters the code, confirms their name and house or flat number, and selects **Send request**. The president opens **More → Join requests** and chooses **Approve** or **Decline**. Approval unlocks private posts, projects and community funds. Anyone can select **Browse City board** without signing in or requesting membership.

This mode is for a trusted local network. Do not expose the port through router port forwarding or use it for sensitive public deployments; the pilot uses plain HTTP and is not production hardened.

## Exit or disband a community

Open **Your account → Exit community** as a resident. Leaving removes private access and withdraws votes on open items. A new join request needs approval. **Sign out** keeps your membership.

The president can choose **Disband community** and type **DISBAND** to confirm. This disables the invitation, cancels pending requests and removes all active memberships. Public cases remain visible. Private photos, posts, comments, votes, funds and work records remain in their original tables under the same society ID. The app has no restore button.

In pgAdmin, check `societies.disbanded_at` and `disbanded_by`. Filter `community_activity` by `sid` to review actions. Each `memberAtClosure` row stores a member's ID, name, role and house number at closure. The activity log begins when this update is installed. Restrict database access to trusted administrators because archived records contain private information.

## View local accounts and activity

For PostgreSQL, browse the tables in pgAdmin. **View-Database.cmd** opens the Windows Database Explorer for the local SQLite file `data/lokavaaz.sqlite` only.

- **Users** lists all accounts with registered members first. Search for **Registered** to hide the demo accounts.
- **Logins** shows valid sessions. The estimated start is the expiry minus seven days, in local time. One person may have several sessions. This does not tell you who is online or provide a full sign-in history.
- Select **Societies**, **Posts**, **Comments**, **Votes**, **Bookmarks**, **Activity**, **Work records** or **Photos** for the other data. Votes and bookmarks are totals by post. Photos show file information.
- Select any row for details, click a heading to sort, or press Ctrl+F to search. Select **Refresh data** or press F5 for changes made since you opened the table.

You can also use `node view-database.mjs` in an Antigravity terminal to open the numbered report menu. To check the Windows display controls without opening a window, run `powershell.exe -NoProfile -STA -File .\database-window.ps1 -Check`.

The viewer opens `data/lokavaaz.sqlite` read-only without starting a server or exporting a file. It can display data across societies to anyone with local file access. Keep the data folder and reports private. Password hashes, session keys and invitation codes are excluded.

## Finding your way around

- **[Community feed](http://127.0.0.1:4173/#feed)** shows the title, description, photo, votes and latest comment together. Choose **Report issue** or **Propose idea** to create a post. Photos can be attached inside the post form. The bookmark saves a post privately.
- **What’s new in your area** opens a local bulletin from the feed or the public board. Choose a city and optionally a ward or neighbourhood, then filter activity from the last 7 or 30 days. Society activity stays visible only to its members. Area choices are stored per account, or on the device for visitors. The bulletin uses the city and general area entered on public referrals. Older reports without a city are excluded until their city is known.
- **Comment** opens the discussion under a post. On desktop, use Enter to post or Shift+Enter for a new line. Select the comment count to show or hide earlier comments.
- **Saved post updates** appear under the bell. Bookmark a society post to track new comments, decisions and progress, including updates on a linked public case. Opening an update marks it read, and **Mark all as read** clears the unread count. The latest 100 updates are shown. Removing the bookmark stops tracking. Updates and read status are private to your account and available across signed-in devices on the same server.
- **Issues** and **Proposals** filter the feed. The magnifying glass searches posts, people and comments. The sliders show additional filters and sorting.
- **Details** opens decisions, escalation and post history. Presidents see **Review** on open items.
- **Projects** lists approved work, referrals and work awaiting verification. Verified projects leave this list. Reopened work comes back.
- **[Records](http://127.0.0.1:4173/#records)** lists every time work was reported complete. Search by title, record number, topic or date. Use the filter button to find verified work, pending checks or reopened repairs. Open a record for its evidence, final cost if supplied, original post, history and print or PDF options.
- **More** contains saved posts, the timeline, term report, government desk and account controls. Presidents can also select **Waiting for approval**.
- **Aa** opens a small row of five progressively larger dots (90%, 100%, 110%, 120%, 135%). Lokavaaz applies the chosen size immediately and remembers it on this device.

## Start with an empty community

New installations start without sample accounts, communities or posts. Create a community or request membership using an invitation code. The creator becomes the community president.

## Photos

The post form previews JPEG, PNG and WebP files. The browser reduces photos larger than 2 MB to fit the storage limit. Choose files up to 20 MB. The demo uses fictional [sample photos](SAMPLE-PHOTOS.md). Members of other societies see their own attachments and initials.

## How completed work is stored

When a president or official reports 100% completion, Lokavaaz writes a work record and evidence together. The resident can confirm it or report a problem. Each later completion gets its own number. Earlier records and their evidence remain available even if work is reopened. The approved budget and reported final cost are separate fields. Unknown costs are left blank. On startup, existing completion reports are included automatically.

Society records stay private. A referred public complaint has a single public completion record that also appears for members of the reporting society. Only those members can see the link to the original private post. Do not put personal information into the public verification note.

## Separate private societies

Select the community name at the top for the invitation code. Share that code only with intended residents. Resetting the code prevents new requests with the old code. Pending requests stay in **Join requests** until the president decides or the resident cancels. A resident can have one pending request or belong to one community at a time. Sign out before switching accounts in the same browser profile.

The join form starts with the registered name. The resident can change it for the membership without entering their email or password again. **Colony** shows the pending request and **Cancel request**. After cancellation or a decline the resident can submit another request. The president sees the submitted name, house or flat number and request date. The registered email stays private.

PostgreSQL stores the request, status and review history in `community_join_requests`. Approval sets `sid`, `resident_name` and `house_no` on the existing `users` row, preserving the registered `name` and `email`. Existing memberships may have blank resident details. Residents can see their saved details under **Your account**.

Regular approvals and permissions require at least one resident vote in favour and more votes for than against. Urgent issues can be reviewed immediately. Presidents may refer issues directly to the public desk. Requests for escalation appear in the review queue. Only the president can publish a referral. Approval creates a project, except for permissions, which become granted. Events and updates are informational. The view refreshes about every 20 seconds while visible, outside forms and reports.

For private society referrals, demo officials have no authority. To test a separate local official, set the environment variable `LOKAVAAZ_OFFICER_KEY` to a private random value before starting the server. Use **Account → Officer registration** with that key. Anyone with the key can register a local official with access to update all non-demo public cases. Leave it unset to disable this registration path. Never put the key in this project or the ZIP.

## Scope and limitations

- This is a prototype. No government systems receive data. Department selection labels the report and routes it into a shared local queue. No real notification, official identity verification, emergency response or deadline escalation service is provided.
- The resident review is a recorded attestation. A photo or note does not authenticate a claim. Corrections append to history. A database administrator could still modify the database.
- Use fictional information only. Photos may contain location metadata. Passwords are hashed, but there is no verified email, membership vetting, recovery or production-grade abuse prevention. Before public use, implement proper identity and department controls, moderation, data retention policies, encrypted deployment, backups and an independent security review.
- Keep the whole data folder private. To back up your work, stop the server and copy the entire data folder. Do not include it when sharing source.

## Development

Run `node --test test.mjs`. Tests use separate temporary SQLite databases and load sample records from `test-fixtures.mjs`. The application does not load these fixtures. `server.mjs` contains the HTTP API and schema. The client lives in `public/`.
