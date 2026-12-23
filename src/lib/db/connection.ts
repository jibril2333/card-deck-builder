import fs from "node:fs";
import Database from "better-sqlite3";
import { GAMES, type GameId } from "@/lib/games";
import { runMigrations } from "./migrations";
import { bootstrapAdmin } from "./bootstrap-admin";
import { maybeDailyBackup } from "./backup";

// Cache connections across HMR reloads in dev.
type DBCache = { [K in GameId]?: Database.Database };
const globalForDB = globalThis as unknown as { __dbCache?: DBCache };
const cache: DBCache = (globalForDB.__dbCache ??= {});

const ENV_VAR_NAME: Record<GameId, string> = {
  digimon: "CDB_DIGIMON_DB",
};

export function getDB(game: GameId): Database.Database {
  let db = cache[game];
  if (!db) {
    const dbPath = GAMES[game].dbPath;
    if (!fs.existsSync(dbPath)) {
      throw new Error(
        `数据库文件不存在: ${dbPath}\n` +
          `全新安装请先建库:npm run init-db(会建好 schema,再按提示跑一次 ` +
          `在容器里跑一次刷新拉卡表)。\n` +
          `已经有库的话,检查 ${ENV_VAR_NAME[game]} 环境变量(在项目根目录的 ` +
          `.env.local 里设置),或确认默认路径下的 .db 文件存在。`,
      );
    }
    // How long a statement waits for another writer's lock before failing.
    // Written out rather than left at better-sqlite3's default (the same
    // 5s): the user database has a second writer — Litestream — and this is
    // the number that decides whether meeting it is a pause or an error.
    // It only helps a transaction that asks for the write lock up front,
    // though; see the note on `.immediate()` in deck-repo/cards.ts.
    db = new Database(dbPath, { timeout: 5_000 });
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    // Attach the per-user data file; ATTACH auto-creates it if missing.
    // After this point queries reference user-owned tables as `user.decks` etc.
    const userPath = GAMES[game].userDbPath;
    const escaped = userPath.replace(/'/g, "''");
    db.exec(`ATTACH DATABASE '${escaped}' AS user`);
    // WAL on the ATTACHED file too. `journal_mode = WAL` above only applies to
    // `main` (the card database), which left the file that actually matters —
    // decks, collection, accounts — in rollback mode. Two consequences: it
    // took a full journal write per change, and Litestream, which backs it up
    // by streaming the WAL, had nothing to stream. See scripts/backup-daemon.
    db.pragma("user.journal_mode = WAL");
    runMigrations(db);
    bootstrapAdmin(db);
    cache[game] = db;
  }
  return db;
}

/**
 * Snapshot the user DB if today's backup doesn't exist yet. Call at the top of
 * every mutating Server Action. The check is O(1) after the first call of the
 * day. We only back up user.db — the card database is scraper output and can
 * be scraped again, all but `price_history` (see price-history.ts).
 */
export function backupBeforeWrite(game: GameId): void {
  getDB(game); // ensures migrations have run so user.db is populated
  maybeDailyBackup(GAMES[game].userDbPath);
}
