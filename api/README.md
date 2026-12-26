# Account API and SQLite

The API stores accounts, friendships, pending requests, and live status in SQLite.
Music libraries remain on the client. Node.js **22.13 or later** is required.
SQLite uses Node's built-in `node:sqlite` module, so no SQLite npm driver or
database server is needed.

`SQLITE_PATH` selects the database. An absolute path is recommended in production;
relative paths resolve under `api/`, even when launching from the repository root.
The default is `api/data/maple.sqlite`. The API requires an existing, versioned
database and fails at startup if it is missing or incompatible.

## Local development testing

Use Node.js **22.13 or later**. For a disposable local setup, run these commands
from the repository root in two terminals.

Terminal 1 (API):

```sh
cd api
npm ci --include=dev
npm run preview
```

Terminal 2 (frontend, from the repository root):

```sh
npm ci --include=dev
npm run dev -- --port 5173 --strictPort
```

Open **http://localhost:5173**. The API runs at **http://localhost:3000**.
Sign in with username `guest` and password `guest` for a verified test account.
To test registration, create another account and open the verification link printed in the API terminal.
Password reset emails also print there. To test legacy enrollment, sign in with
username `legacy` and password `LegacyPreview1`, then follow the enrollment flow.

API preview generates its own secret and temporary database; no `.env`, build,
MySQL, or email service is needed. Ctrl+C stops it and deletes its database.
Stop any other API on port 3000 first. Use `localhost` consistently, and remove any
frontend `PUBLIC_API_URL` override pointing to a remote API.

For persistent local data, follow the installation steps below once, then run
`npm run dev` from `api/` alongside the frontend. Keep the local URL defaults in
`api/.env`. This mode needs real email delivery settings for verification and
password resets; use API preview for testing those flows without sending emails.

## New installation without existing accounts

From `api/`:

```sh
npm ci --include=dev
npm run build
cp .env.example .env
```

Generate a private `BETTER_AUTH_SECRET` (works in PowerShell and Unix shells):

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Copy the output into `api/.env`:

```dotenv
BETTER_AUTH_SECRET=paste-generated-value-here
```

Keep this value private and reuse it across restarts. Set the desired `SQLITE_PATH`, then:

```sh
npm run db:init
npm start
```

`npm run dev` starts the development API. Initialization refuses existing files.
**Do not initialize an empty database when migrating existing accounts.**

`npm start` and the `db:*` commands run compiled files under `dist/`. Run
`npm run build` after installing dependencies and whenever the API source changes.
The build requires development dependencies; production can omit them after building.

For production email verification and password resets, set `EMAIL_DELIVERY_ENABLED=true`,
`RESEND_API_KEY`, and `EMAIL_FROM` in `.env`. Check the public URLs, CORS, and passkey
settings in `.env.example` for your deployment.

## Migrating existing accounts

See [MIGRATION.md](MIGRATION.md) for MySQL migration, SQLite upgrades, compatibility,
and rollback instructions.

## Storage and backups

The API uses WAL, a five-second busy timeout, and full synchronous durability.
Account deletion and friend acceptance writes use synchronous transactions.
SQLite calls run on the Node event loop; monitor latency for write-heavy workloads.

Keep the database on persistent local storage outside the web root, with space
for images and WAL files. Do not use shared network storage for the WAL database
or expect separate application hosts to share it. Container deployments need a
persistent volume for the whole database directory.

Use SQLite's online backup facility or the CLI `.backup` command with a new
destination:

```sh
sqlite3 /your/private/data/maple-production.sqlite ".backup '/your/private/backup/maple-backup.sqlite'"
```

Do not copy just the main database file while the API is running: recent commits
may be in `-wal`. Never delete live `-wal` or `-shm` files. Restore a backup only
with all API processes stopped and ensure no stale sidecars remain at the restore
destination. Database files and SQL dumps are gitignored; keep backups separately.

## TURN server for transfers

Transfers connect devices directly. Some networks block that, and those transfers only
work through a TURN server, which relays the encrypted traffic. Maple doesn't include or
default to one. Without it, clients use STUN only and transfers on those networks fail.

Maple works with any TURN server that supports time-limited shared-secret credentials,
such as [coturn](https://github.com/coturn/coturn) with `use-auth-secret`. Generate a
secret for it (don't reuse `BETTER_AUTH_SECRET`) and set both values in `api/.env`:

```dotenv
TURN_URLS=turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp
TURN_SECRET=paste-generated-value-here
```

`TURN_SECRET` must be at least 32 characters. The API won't start if only one of the two is
set or a URL is invalid. A `turns:` URL over TCP helps on networks that block UDP.

A starting point for `turnserver.conf`, on a host with a public address:

```conf
use-auth-secret
static-auth-secret=paste-generated-value-here
realm=turn.example.com
cert=/path/to/fullchain.pem
pkey=/path/to/privkey.pem
fingerprint
no-multicast-peers
# Limit relays per account and overall.
user-quota=12
total-quota=1200
# Keep the relay from reaching private networks. Add your own internal ranges.
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=::1
denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
```

Open the listening ports and the relay port range (49152-65535/udp by default) in the
firewall, and keep both servers' clocks in sync, since credentials expire by time.

Credentials last 10 minutes. They're checked when a relay starts, so longer transfers
normally keep going. If your TURN server also rejects expired credentials on refresh, raise
`TURN_TTL_SECONDS` above your longest transfer. To revoke every issued credential, change
the secret on both servers.

### What clients receive

The shared secret stays on the server. When an offer is accepted, the two devices in that
transfer each get their own credentials with a message they already receive:

- the receiver, in the reply to `peer:respond`: `{ ok: true, transferId, iceServers }`
- the sender, in the `peer:decision` event: `{ transferId, accepted: true, iceServers }`

`iceServers` is a complete `RTCConfiguration.iceServers` list, STUN included:

```json
[
	{ "urls": ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] },
	{
		"urls": ["turn:turn.example.com:3478?transport=udp"],
		"username": "1798070400:6f1c…",
		"credential": "…"
	}
]
```

Use it only for that transfer, and don't store or log it. Every file in a batch is accepted
separately and gets its own. The field is missing when TURN isn't configured; use
the STUN servers above then, not PeerJS's defaults, whose TURN servers are gone.

## Managing linked apps

Anyone with an account can make an app under Settings → App → Your apps. To see, verify
or block apps, run this from `api/` after a build:

```sh
npm run apps -- list
npm run apps -- verify <client ID>
npm run apps -- block <client ID>
```

Blocking unlinks everyone right away and closes the app's connections within a minute.
`unverify` and `unblock` undo each. The server can stay running.
