# Deployment

## Where it runs

Production is the TrueNAS App `digimon` on the NAS, behind a Cloudflare tunnel
and reachable on the tailnet as `<NAS>:3001`. The app holds two containers:
`card-deck-builder` and `cdb-watchtower`. Every other site on the NAS uses the
same watchtower for its updates.

`docker-compose.nas.yml` is the template that configuration started from. The
one in force is the App's own copy, so a change to the file here does nothing
until it is made there as well.

## A release

Push to `main`. `.github/workflows/image.yml` runs the checks, builds both
architectures on GitHub's runners, publishes to ghcr, and asks watchtower over
Tailscale to take the image. It then waits until `/api/health` reports the
commit it built, so a green run means that build is serving. A change to `.md`
files alone builds nothing.

Watch it with `gh run watch`, or read `<NAS>:3001/api/health`. `gh workflow run
image.yml` releases without a push.

- The NAS pulls finished images and runs nothing from this repository. Never
  add a self-hosted runner: the repository is public, and a runner executes
  whatever a workflow says on the machine it is installed on.
- The `pull_request` trigger runs the checks only. The jobs that publish or
  deploy are conditioned on not being a pull request; keep them that way.
- The container has no Docker socket. It is reachable from the internet, and
  with the socket a fault in the app would be a fault in the host.

## Changing the configuration

Watchtower recreates the container from its existing configuration and the new
image. Mounts, `user:`, environment and labels change only through the App:
Apps → digimon → Edit in TrueNAS, or `app.update`. Either one recreates both
containers, so the site and the shared watchtower are gone for a few seconds.

The Homepage card's group, name and icon are labels in the Dockerfile. The App
sets `homepage.href` and none of the others, because a label on the container
hides the image's.

## Environment variables

| variable | meaning | default |
|---|---|---|
| `CDB_REFRESH_IN_CONTAINER` | `1` runs the refresh daemon | off |
| `CDB_ADMIN_EMAILS` | administrators, comma-separated | none |
| `CDB_ADMIN_PASSWORD` | password of the first account | random, printed to the log |
| `CDB_BOOTSTRAP_ADMIN` | `off` creates no first account | on |
| `CDB_INSECURE_COOKIES` | `1` allows login over plain http | off |
| `CDB_DATA_DIR` | the data directory | `/app/data.nosync` |
| `CDB_BACKUP_DIR` | the local backup directory | `/app/backups`, if mounted |
| `TZ` | the days in logs, daily backups and price history | UTC |

- Without `CDB_INSECURE_COOKIES=1`, a login over plain http succeeds and the
  site still says signed out: the session cookie is `Secure` and the browser
  drops it. HTTPS in front needs no flag and is the better answer.
- Run the container with `init: true`. The entrypoint keeps two daemons beside
  the server, and PID 1 does not reap what they leave behind.
- The container's user has to own the data directory. On the NAS that is 568.

## SQLite and file locks

SQLite coordinates processes with POSIX locks, and those do not cross a
macOS↔VM bind mount, NFS or SMB. Two processes writing one file across such a
boundary produce `SQLITE_CORRUPT: database disk image is malformed`, while
`PRAGMA integrity_check` on the file still says `ok`.

- The data directory has to be a local disk on a Linux host, or a named volume.
- On the NAS, do not open the databases from its shell while the container is
  up. Use the app, or stop the container first.
- On a Mac, stop any container using `data.nosync/` before touching those files
  from the shell, and run `PRAGMA wal_checkpoint(TRUNCATE);` afterwards.

## Backups

The user database (decks, collection, prices, accounts) is replicated by
Litestream, started by `docker/entrypoint.sh` and supervised by
`scripts/backup-daemon.ts`.

- **The replica** is R2 when 设置 → 备份 has a bucket and a key pair, and a local
  directory otherwise. Litestream 0.5 allows one replica per database and
  refuses to start with two.
- **The local directory** is `/app/backups` when something is mounted there and
  it is writable, otherwise `<data>/backups/litestream`, with a note in the
  status line (`pickReplicaDir`). A backup on the volume it is backing up is
  lost together with it.
- **Hourly `VACUUM INTO` snapshots** are in `<replica dir>/snapshots`: every hour
  for two days, then one a day for a month. Restoring one takes only `cp`.
- **A daily snapshot** is written before the first change of the day, in
  `<data>/backups/digimon-user/`, and kept for 30 days.

Timings are in `src/lib/backup-config.ts`. Snapshot interval and retention are
global in Litestream 0.5, so both kinds of replica share them.

The daemon writes `backup-status.json` for the panel, with the newest LTX
timestamp and the last ERROR Litestream logged. Once a week it restores the
newest copy to a temporary file, runs `integrity_check` and counts decks.
Failures go to ntfy.

```
sudo docker exec card-deck-builder node /app/scripts-dist/backup-daemon.js --verify
```

Litestream is a second writer of the user database. That is why the file is in
WAL mode (`connection.ts` sets it on the attached file) and why every write in
`src/lib/db` runs as `tx.immediate(…)`: a deferred transaction that reads first
fails at once if Litestream holds the lock when it comes to write.
`tests/deck-write-contention.test.ts` checks both.

## Looking into a problem

- `sudo docker logs card-deck-builder` has the entrypoint, both daemons and
  Litestream. It does not survive a deployment.
- The error page's 详情 shows a digest. The last 200 server errors are kept with
  their cause: `sudo docker exec card-deck-builder grep <digest>
  /app/data.nosync/server-errors.log`. What browsers reported is beside it in
  `client-errors.log`.
