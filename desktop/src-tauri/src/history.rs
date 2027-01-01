//! Local SQLite history for API-key usage, host translations, comments and
//! composed drafts. Only masked key tails are stored; full API keys never
//! enter this database.

use crate::state::lock_or_recover;
use directories::UserDirs;
use rusqlite::{params_from_iter, types::Value, Connection, OptionalExtension};
use sela_connector::events::UiEvent;
use sela_connector::keys::UsageEvent;
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const MAX_TEXT_CHARS: usize = 4000;
const MAX_REASON_CHARS: usize = 64;
const MAX_LANG_CHARS: usize = 16;
const MAX_SOURCE_ID_CHARS: usize = 64;
const MAX_TAIL_CHARS: usize = 32;
const MAX_MODEL_CHARS: usize = 80;
const SCHEMA_VERSION: i64 = 3;

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn cap(value: &str, max: usize) -> String {
    value.trim().chars().take(max).collect()
}

fn cap_opt(value: Option<&str>, max: usize) -> Option<String> {
    value.map(|v| cap(v, max)).filter(|v| !v.is_empty())
}

pub struct HistoryDb {
    conn: Mutex<Connection>,
}

#[derive(Debug, Clone, Default)]
pub struct LiveRecorder {
    pub session_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryQuery {
    #[serde(default)]
    pub search: String,
    #[serde(default = "default_kind")]
    pub kind: String,
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
}

fn default_kind() -> String {
    "all".into()
}
fn default_page() -> u32 {
    1
}
fn default_page_size() -> u32 {
    10
}
fn default_outcome() -> String {
    "all".into()
}

impl Default for HistoryQuery {
    fn default() -> Self {
        Self {
            search: String::new(),
            kind: default_kind(),
            page: default_page(),
            page_size: default_page_size(),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryRow {
    pub id: i64,
    pub ts: i64,
    pub session_id: Option<i64>,
    pub kind: String,
    pub source_id: Option<String>,
    pub original: String,
    pub translated: Option<String>,
    pub reason: Option<String>,
    pub lang: Option<String>,
    pub status: String,
    pub host_lang: Option<String>,
    pub target_lang: Option<String>,
    pub room: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPage {
    pub items: Vec<HistoryRow>,
    pub total: u64,
    pub page: u32,
    pub page_size: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UsageQuery {
    #[serde(default)]
    pub search: String,
    #[serde(default = "default_outcome")]
    pub outcome: String,
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
}

impl Default for UsageQuery {
    fn default() -> Self {
        Self {
            search: String::new(),
            outcome: default_outcome(),
            page: default_page(),
            page_size: default_page_size(),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UsageRow {
    pub id: i64,
    pub ts: i64,
    pub key_index: i64,
    pub key_tail: String,
    pub model: String,
    pub outcome: String,
    pub latency_ms: Option<u64>,
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub input_tokens: u64,
    #[serde(default)]
    pub output_tokens: u64,
    /// STT audio duration processed, in milliseconds (0 for AI calls).
    #[serde(default)]
    pub audio_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MetricsQuery {
    #[serde(default)]
    pub search: String,
    #[serde(default = "default_outcome")]
    pub role: String,
    #[serde(default = "default_outcome")]
    pub status: String,
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
}

impl Default for MetricsQuery {
    fn default() -> Self {
        Self {
            search: String::new(),
            role: "all".into(),
            status: "all".into(),
            page: 1,
            page_size: 10,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MetricsRow {
    pub id: i64,
    pub ts: i64,
    pub provider: String,
    pub key_tail: String,
    pub model: String,
    pub role: String,
    pub outcome: String,
    pub latency_ms: Option<u64>,
    pub input_tokens: u64,
    pub output_tokens: u64,
    /// STT audio duration processed, in milliseconds (0 for AI calls).
    pub audio_ms: u64,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MetricsTotals {
    pub calls: u64,
    pub ok: u64,
    pub errors: u64,
    pub input_tokens: u64,
    pub output_tokens: u64,
    /// STT calls are counted separately: speech-to-text bills by audio
    /// duration, not tokens, so they carry no input/output token counts.
    pub stt_calls: u64,
    pub stt_ok: u64,
    pub stt_errors: u64,
    pub stt_avg_ms: u64,
    /// Total audio duration sent to STT, in milliseconds (the STT billing unit).
    pub stt_audio_ms: u64,
}

/// Latency percentiles (ms) over every row matching the active filter.
/// Nearest-rank: pX = sorted[ceil(n * X) - 1]. `samples` counts rows with a
/// recorded latency (NULL latency rows are ignored).
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LatencyPercentiles {
    pub p50_ms: u64,
    pub p75_ms: u64,
    pub p90_ms: u64,
    pub p95_ms: u64,
    pub p99_ms: u64,
    pub samples: u64,
}

impl LatencyPercentiles {
    fn from_sorted(sorted: &[u64]) -> Self {
        let n = sorted.len();
        let samples = n as u64;
        if n == 0 {
            return Self::default();
        }
        let pct = |p: f64| -> u64 {
            let rank = ((n as f64) * p).ceil() as usize;
            sorted[rank.saturating_sub(1).min(n - 1)]
        };
        Self {
            p50_ms: pct(0.50),
            p75_ms: pct(0.75),
            p90_ms: pct(0.90),
            p95_ms: pct(0.95),
            p99_ms: pct(0.99),
            samples,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MetricsPage {
    pub items: Vec<MetricsRow>,
    pub total: u64,
    pub page: u32,
    pub page_size: u32,
    pub totals: MetricsTotals,
    pub latency_percentiles: LatencyPercentiles,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UsagePage {
    pub items: Vec<UsageRow>,
    pub total: u64,
    pub page: u32,
    pub page_size: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    #[serde(default = "default_format")]
    pub format: String,
    #[serde(default = "default_tab")]
    pub tab: String,
    #[serde(default)]
    pub search: String,
    #[serde(default = "default_kind")]
    pub filter: String,
}

fn default_format() -> String {
    "csv".into()
}
fn default_tab() -> String {
    "history".into()
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub path: String,
    pub rows: usize,
}

pub struct NewHistory<'a> {
    pub session_id: Option<i64>,
    pub ts: i64,
    pub kind: &'a str,
    pub source_id: Option<&'a str>,
    pub original: &'a str,
    pub translated: Option<&'a str>,
    pub reason: Option<&'a str>,
    pub lang: Option<&'a str>,
}

impl HistoryDb {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|_| "HISTORY_DIR".to_string())?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(parent, fs::Permissions::from_mode(0o700))
                    .map_err(|_| "HISTORY_DIR".to_string())?;
            }
        }
        // Create the database file with 0600 before SQLite opens it (no
        // window at the default umask) and make chmod failures explicit.
        #[cfg(unix)]
        {
            use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
            let existed = path.exists();
            OpenOptions::new()
                .create(true)
                .append(true)
                .mode(0o600)
                .open(path)
                .map_err(|_| "HISTORY_OPEN".to_string())?;
            if existed {
                fs::set_permissions(path, fs::Permissions::from_mode(0o600))
                    .map_err(|_| "HISTORY_OPEN".to_string())?;
            }
        }
        let conn = Connection::open(path).map_err(|_| "HISTORY_OPEN".to_string())?;
        let this = Self::init(conn)?;
        this.tighten_permissions(path);
        Ok(this)
    }

    /// SQLite creates `-wal`/`-shm` sidecars itself with the process umask;
    /// they hold recent rows, so restrict them too (checkpoint flushes WAL).
    fn tighten_permissions(&self, path: &Path) {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ =
                lock_or_recover(&self.conn)
                    .query_row("PRAGMA wal_checkpoint(PASSIVE)", [], |_| Ok(()));
            for suffix in ["", "-wal", "-shm"] {
                let p = PathBuf::from(format!("{}{}", path.display(), suffix));
                if p.exists() {
                    let _ = fs::set_permissions(&p, fs::Permissions::from_mode(0o600));
                }
            }
        }
        let _ = path;
    }

    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|_| "HISTORY_OPEN".to_string())?;
        Self::init(conn)
    }

    fn init(conn: Connection) -> Result<Self, String> {
        let _ = conn.busy_timeout(Duration::from_secs(2));
        // A database written by a newer app version must never be rewritten or
        // migrated by this older binary.
        let existing: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap_or(0);
        if existing > SCHEMA_VERSION {
            return Err("HISTORY_VERSION".to_string());
        }
        // PRAGMAs first: journal_mode cannot change inside a transaction.
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=NORMAL;
             PRAGMA foreign_keys=ON;
             PRAGMA secure_delete=ON;",
        )
        .map_err(|_| "HISTORY_SCHEMA".to_string())?;
        conn.execute_batch("BEGIN IMMEDIATE")
            .map_err(|_| "HISTORY_SCHEMA".to_string())?;
        if let Err(err) = Self::migrate(&conn) {
            let _ = conn.execute_batch("ROLLBACK");
            return Err(err);
        }
        if conn.execute_batch("COMMIT").is_err() {
            let _ = conn.execute_batch("ROLLBACK");
            return Err("HISTORY_SCHEMA".to_string());
        }
        // A crash/exit can leave the last session open; close it at startup.
        let _ = conn.execute(
            "UPDATE sessions SET ended_at = started_at WHERE ended_at IS NULL",
            [],
        );
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// Schema + migration steps. Runs inside the caller's transaction so a
    /// failure leaves the database untouched instead of half-migrated.
    fn migrate(conn: &Connection) -> Result<(), String> {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS sessions (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               started_at INTEGER NOT NULL,
               ended_at INTEGER,
               room TEXT,
               host TEXT,
               target TEXT,
               audio INTEGER NOT NULL DEFAULT 0,
               chat INTEGER NOT NULL DEFAULT 0
             );
             CREATE TABLE IF NOT EXISTS history (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
               ts INTEGER NOT NULL,
               kind TEXT NOT NULL CHECK(kind IN ('host','comment','draft')),
               source_id TEXT,
               original TEXT NOT NULL,
               translated TEXT,
               reason TEXT,
               lang TEXT,
               status TEXT NOT NULL CHECK(status IN ('ok','error')),
               UNIQUE(session_id, kind, source_id)
             );
             CREATE TABLE IF NOT EXISTS api_usage (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               ts INTEGER NOT NULL,
               key_index INTEGER NOT NULL,
               key_tail TEXT NOT NULL,
               model TEXT NOT NULL,
               outcome TEXT NOT NULL,
               latency_ms INTEGER,
               provider TEXT NOT NULL DEFAULT '',
               role TEXT NOT NULL DEFAULT '',
               input_tokens INTEGER NOT NULL DEFAULT 0,
               output_tokens INTEGER NOT NULL DEFAULT 0,
               audio_ms INTEGER NOT NULL DEFAULT 0
             );
             CREATE INDEX IF NOT EXISTS idx_history_ts ON history(ts DESC);
             CREATE INDEX IF NOT EXISTS idx_history_kind_ts ON history(kind, ts DESC);
             CREATE INDEX IF NOT EXISTS idx_usage_ts ON api_usage(ts DESC);",
        )
        .map_err(|_| "HISTORY_SCHEMA".to_string())?;
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap_or(0);
        // Migrations only run for databases older than SCHEMA_VERSION: a
        // current database skips the every-startup dedupe DELETE and ALTERs.
        if version < SCHEMA_VERSION {
            // Legacy databases predate the unique identity index and may hold
            // duplicates (NULL session_id was distinct under UNIQUE); keep the
            // earliest row of each identity before creating the index.
            conn.execute(
                "DELETE FROM history WHERE rowid NOT IN (
                   SELECT MIN(rowid) FROM history
                   GROUP BY COALESCE(session_id, 0), kind, COALESCE(source_id, '')
                 )",
                [],
            )
            .map_err(|_| "HISTORY_SCHEMA".to_string())?;
        }
        conn.execute_batch(
            "CREATE UNIQUE INDEX IF NOT EXISTS ux_history_identity
               ON history(COALESCE(session_id, 0), kind, COALESCE(source_id, ''));",
        )
        .map_err(|_| "HISTORY_SCHEMA".to_string())?;
        // v1 databases predate per-call latency; add the column in place and
        // only stamp the new version after every migration step succeeded.
        if version < SCHEMA_VERSION {
            let has_latency = conn
                .prepare("PRAGMA table_info(api_usage)")
                .and_then(|mut stmt| {
                    let cols = stmt.query_map([], |row| row.get::<_, String>(1))?;
                    Ok(cols.filter_map(Result::ok).any(|name| name == "latency_ms"))
                })
                .unwrap_or(false);
            if !has_latency {
                conn.execute("ALTER TABLE api_usage ADD COLUMN latency_ms INTEGER", [])
                    .map_err(|_| "HISTORY_SCHEMA".to_string())?;
            }
        }
        let cols: Vec<String> = conn
            .prepare("PRAGMA table_info(api_usage)")
            .and_then(|mut stmt| {
                let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
                Ok(rows.filter_map(Result::ok).collect())
            })
            .unwrap_or_default();
        for (name, ddl) in [
            (
                "provider",
                "ALTER TABLE api_usage ADD COLUMN provider TEXT NOT NULL DEFAULT ''",
            ),
            (
                "role",
                "ALTER TABLE api_usage ADD COLUMN role TEXT NOT NULL DEFAULT ''",
            ),
            (
                "input_tokens",
                "ALTER TABLE api_usage ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0",
            ),
            (
                "output_tokens",
                "ALTER TABLE api_usage ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0",
            ),
            (
                "audio_ms",
                "ALTER TABLE api_usage ADD COLUMN audio_ms INTEGER NOT NULL DEFAULT 0",
            ),
        ] {
            if version < SCHEMA_VERSION && !cols.iter().any(|c| c == name) {
                conn.execute(ddl, [])
                    .map_err(|_| "HISTORY_SCHEMA".to_string())?;
            }
        }
        if version < SCHEMA_VERSION {
            conn.execute_batch(&format!("PRAGMA user_version = {SCHEMA_VERSION};"))
                .map_err(|_| "HISTORY_SCHEMA".to_string())?;
        }
        Ok(())
    }

    pub fn start_session(
        &self,
        started_at: i64,
        room: Option<&str>,
        host: &str,
        target: &str,
        audio: bool,
        chat: bool,
    ) -> Result<i64, String> {
        let conn = lock_or_recover(&self.conn);
        conn.execute(
            "UPDATE sessions SET ended_at = ? WHERE ended_at IS NULL",
            [started_at],
        )
        .map_err(|_| "HISTORY_WRITE".to_string())?;
        conn.execute(
            "INSERT INTO sessions (started_at, room, host, target, audio, chat)
             VALUES (?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                started_at,
                cap_opt(room, 120),
                cap(host, MAX_LANG_CHARS),
                cap(target, MAX_LANG_CHARS),
                audio as i64,
                chat as i64
            ],
        )
        .map_err(|_| "HISTORY_WRITE".to_string())?;
        Ok(conn.last_insert_rowid())
    }

    pub fn end_session(&self, session_id: i64, ended_at: i64) -> Result<(), String> {
        let conn = lock_or_recover(&self.conn);
        conn.execute(
            "UPDATE sessions SET ended_at = ? WHERE id = ? AND ended_at IS NULL",
            rusqlite::params![ended_at, session_id],
        )
        .map_err(|_| "HISTORY_WRITE".to_string())?;
        Ok(())
    }

    /// Close the open live session (if any) at `now_ms` and detach it from
    /// `live` so the next session start allocates a fresh row.
    pub fn close_live_session(&self, live: &mut LiveRecorder) -> Result<(), String> {
        if let Some(id) = live.session_id.take() {
            self.end_session(id, now_ms())?;
        }
        Ok(())
    }

    pub fn record_history(&self, entry: NewHistory<'_>) -> Result<bool, String> {
        let original = cap(entry.original, MAX_TEXT_CHARS);
        if original.is_empty() {
            return Ok(false);
        }
        let translated = entry
            .translated
            .map(|t| cap(t, MAX_TEXT_CHARS))
            .filter(|t| !t.is_empty());
        let reason = cap_opt(entry.reason, MAX_REASON_CHARS);
        let lang = cap_opt(entry.lang, MAX_LANG_CHARS);
        let source_id = cap_opt(entry.source_id, MAX_SOURCE_ID_CHARS);
        let status = if translated.is_some() && reason.is_none() {
            "ok"
        } else {
            "error"
        };
        let conn = lock_or_recover(&self.conn);
        // Upsert by the identity index: only a real duplicate is ignored (and an
        // earlier error row is upgraded by a later success), while FK/CHECK
        // violations still surface as HISTORY_WRITE instead of vanishing.
        let changed = conn
            .execute(
                "INSERT INTO history
                 (session_id, ts, kind, source_id, original, translated, reason, lang, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(COALESCE(session_id, 0), kind, COALESCE(source_id, ''))
                 DO UPDATE SET
                   ts = excluded.ts,
                   original = excluded.original,
                   translated = excluded.translated,
                   reason = excluded.reason,
                   lang = excluded.lang,
                   status = excluded.status
                 WHERE history.status = 'error' AND excluded.status = 'ok'",
                rusqlite::params![
                    entry.session_id,
                    entry.ts,
                    entry.kind,
                    source_id,
                    original,
                    translated,
                    reason,
                    lang,
                    status
                ],
            )
            .map_err(|_| "HISTORY_WRITE".to_string())?;
        Ok(changed > 0)
    }

    pub fn record_usage(&self, event: &UsageEvent) -> Result<(), String> {
        let conn = lock_or_recover(&self.conn);
        conn.execute(
            "INSERT INTO api_usage (ts, key_index, key_tail, model, outcome, latency_ms, provider, role, input_tokens, output_tokens, audio_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                event.at_ms as i64,
                event.key_index as i64,
                cap(&event.key_tail, MAX_TAIL_CHARS),
                cap(&event.model, MAX_MODEL_CHARS),
                cap(&event.outcome, MAX_REASON_CHARS),
                event.latency_ms.map(|v| v as i64),
                cap(&event.provider, 40),
                cap(&event.role, 16),
                event.input_tokens.min(i64::MAX as u64) as i64,
                event.output_tokens.min(i64::MAX as u64) as i64,
                event.audio_ms.min(i64::MAX as u64) as i64
            ],
        )
        .map_err(|_| "HISTORY_WRITE".to_string())?;
        Ok(())
    }

    pub fn record_ui_event(&self, live: &mut LiveRecorder, event: &UiEvent) -> Result<(), String> {
        let ts = now_ms();
        match event {
            UiEvent::Session {
                active,
                room,
                host,
                target,
                audio,
                chat,
            } => {
                if *active {
                    if live.session_id.is_none() {
                        let host = host.as_deref().unwrap_or("auto");
                        let target = target.as_deref().unwrap_or("id");
                        let id = self.start_session(
                            ts,
                            room.as_deref(),
                            host,
                            target,
                            audio.unwrap_or(false),
                            chat.unwrap_or(false),
                        )?;
                        live.session_id = Some(id);
                    }
                } else if let Some(id) = live.session_id.take() {
                    self.end_session(id, ts)?;
                }
            }
            UiEvent::Result {
                id,
                original,
                text,
                reason,
                kind,
            } => {
                let Some(original) = original.as_deref() else {
                    return Ok(());
                };
                let kind = if kind.as_deref() == Some("host") || id.starts_with('h') {
                    "host"
                } else {
                    "comment"
                };
                self.record_history(NewHistory {
                    session_id: live.session_id,
                    ts,
                    kind,
                    source_id: Some(id),
                    original,
                    translated: text.as_deref(),
                    reason: reason.as_deref(),
                    lang: None,
                })?;
            }
            UiEvent::Composed {
                id,
                original,
                text,
                lang,
                reason,
            } => {
                let Some(original) = original.as_deref() else {
                    return Ok(());
                };
                self.record_history(NewHistory {
                    session_id: live.session_id,
                    ts,
                    kind: "draft",
                    source_id: Some(id),
                    original,
                    translated: text.as_deref(),
                    reason: reason.as_deref(),
                    lang: lang.as_deref(),
                })?;
            }
            _ => {}
        }
        Ok(())
    }

    pub fn query_history(&self, query: &HistoryQuery) -> Result<HistoryPage, String> {
        let page_size = normalize_page_size(query.page_size);
        let (where_sql, values) = history_filter(&query.search, &query.kind);
        let conn = lock_or_recover(&self.conn);
        let total: i64 = conn
            .query_row(
                &format!("SELECT COUNT(*) FROM history h{where_sql}"),
                params_from_iter(values.iter()),
                |row| row.get(0),
            )
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        let total = total.max(0) as u64;
        let max_page = total.div_ceil(page_size as u64).max(1) as u32;
        let page = query.page.max(1).min(max_page);
        let offset = (page.saturating_sub(1) as i64) * page_size as i64;
        let mut select_values = values;
        select_values.push(Value::Integer(page_size as i64));
        select_values.push(Value::Integer(offset));
        let mut stmt = conn
            .prepare(&format!(
                "SELECT h.id, h.ts, h.session_id, h.kind, h.source_id, h.original,
                        h.translated, h.reason, h.lang, h.status, s.host, s.target, s.room
                 FROM history h LEFT JOIN sessions s ON s.id = h.session_id
                 {where_sql}
                 ORDER BY h.ts DESC, h.id DESC LIMIT ? OFFSET ?"
            ))
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        let items = stmt
            .query_map(params_from_iter(select_values.iter()), |row| {
                Ok(HistoryRow {
                    id: row.get(0)?,
                    ts: row.get(1)?,
                    session_id: row.get(2)?,
                    kind: row.get(3)?,
                    source_id: row.get(4)?,
                    original: row.get(5)?,
                    translated: row.get(6)?,
                    reason: row.get(7)?,
                    lang: row.get(8)?,
                    status: row.get(9)?,
                    host_lang: row.get(10)?,
                    target_lang: row.get(11)?,
                    room: row.get(12)?,
                })
            })
            .map_err(|_| "HISTORY_QUERY".to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        Ok(HistoryPage {
            items,
            total,
            page,
            page_size,
        })
    }

    pub fn query_usage(&self, query: &UsageQuery) -> Result<UsagePage, String> {
        let page_size = normalize_page_size(query.page_size);
        let (where_sql, values) = usage_filter(&query.search, &query.outcome);
        let conn = lock_or_recover(&self.conn);
        let total: i64 = conn
            .query_row(
                &format!("SELECT COUNT(*) FROM api_usage u{where_sql}"),
                params_from_iter(values.iter()),
                |row| row.get(0),
            )
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        let total = total.max(0) as u64;
        let max_page = total.div_ceil(page_size as u64).max(1) as u32;
        let page = query.page.max(1).min(max_page);
        let offset = (page.saturating_sub(1) as i64) * page_size as i64;
        let mut select_values = values;
        select_values.push(Value::Integer(page_size as i64));
        select_values.push(Value::Integer(offset));
        let mut stmt = conn
            .prepare(&format!(
                "SELECT u.id, u.ts, u.key_index, u.key_tail, u.model, u.outcome, u.latency_ms,
                        u.provider, u.role, u.input_tokens, u.output_tokens, u.audio_ms
                 FROM api_usage u{where_sql}
                 ORDER BY u.ts DESC, u.id DESC LIMIT ? OFFSET ?"
            ))
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        let items = stmt
            .query_map(params_from_iter(select_values.iter()), |row| {
                Ok(UsageRow {
                    id: row.get(0)?,
                    ts: row.get(1)?,
                    key_index: row.get(2)?,
                    key_tail: row.get(3)?,
                    model: row.get(4)?,
                    outcome: row.get(5)?,
                    latency_ms: row.get::<_, Option<i64>>(6)?.map(|v| v.max(0) as u64),
                    provider: row.get(7)?,
                    role: row.get(8)?,
                    input_tokens: row.get::<_, i64>(9)?.max(0) as u64,
                    output_tokens: row.get::<_, i64>(10)?.max(0) as u64,
                    audio_ms: row.get::<_, i64>(11)?.max(0) as u64,
                })
            })
            .map_err(|_| "HISTORY_QUERY".to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        Ok(UsagePage {
            items,
            total,
            page,
            page_size,
        })
    }

    pub fn query_metrics(&self, query: &MetricsQuery) -> Result<MetricsPage, String> {
        let page_size = normalize_page_size(query.page_size);
        let (where_sql, values) = metrics_filter(&query.search, &query.role, &query.status);
        let conn = lock_or_recover(&self.conn);
        let totals = conn
            .query_row(
                &format!(
                    "SELECT COUNT(*),
                            COALESCE(SUM(CASE WHEN u.outcome = 'ok' THEN 1 ELSE 0 END), 0),
                            COALESCE(SUM(CASE WHEN u.outcome = 'ok' THEN 0 ELSE 1 END), 0),
                            COALESCE(SUM(u.input_tokens), 0),
                            COALESCE(SUM(u.output_tokens), 0),
                            COALESCE(SUM(CASE WHEN u.role = 'stt' THEN 1 ELSE 0 END), 0),
                            COALESCE(SUM(CASE WHEN u.role = 'stt' AND u.outcome = 'ok' THEN 1 ELSE 0 END), 0),
                            COALESCE(SUM(CASE WHEN u.role = 'stt' AND u.outcome <> 'ok' THEN 1 ELSE 0 END), 0),
                            COALESCE(SUM(CASE WHEN u.role = 'stt' THEN u.latency_ms END), 0),
                            COALESCE(COUNT(CASE WHEN u.role = 'stt' AND u.latency_ms IS NOT NULL THEN 1 END), 0),
                            COALESCE(SUM(CASE WHEN u.role = 'stt' THEN u.audio_ms END), 0)
                     FROM api_usage u{where_sql}"
                ),
                params_from_iter(values.iter()),
                |row| {
                    let stt_calls = row.get::<_, i64>(5)?.max(0) as u64;
                    let stt_latency_sum = row.get::<_, i64>(8)?.max(0) as u64;
                    let stt_latency_n = row.get::<_, i64>(9)?.max(0) as u64;
                    Ok(MetricsTotals {
                        calls: row.get::<_, i64>(0)?.max(0) as u64,
                        ok: row.get::<_, i64>(1)?.max(0) as u64,
                        errors: row.get::<_, i64>(2)?.max(0) as u64,
                        input_tokens: row.get::<_, i64>(3)?.max(0) as u64,
                        output_tokens: row.get::<_, i64>(4)?.max(0) as u64,
                        stt_calls,
                        stt_ok: row.get::<_, i64>(6)?.max(0) as u64,
                        stt_errors: row.get::<_, i64>(7)?.max(0) as u64,
                        stt_avg_ms: stt_latency_sum.checked_div(stt_latency_n).unwrap_or(0),
                        stt_audio_ms: row.get::<_, i64>(10)?.max(0) as u64,
                    })
                },
            )
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        let total = totals.calls;
        // Percentiles come from every matching row (not just this page), with a
        // recorded latency; computed in Rust (SQLite has no percentile function).
        let mut latency_sql = where_sql.clone();
        if latency_sql.is_empty() {
            latency_sql = " WHERE u.latency_ms IS NOT NULL".to_string();
        } else {
            latency_sql.push_str(" AND u.latency_ms IS NOT NULL");
        }
        let mut latencies: Vec<u64> = conn
            .prepare(&format!(
                "SELECT u.latency_ms FROM api_usage u{latency_sql} ORDER BY u.latency_ms"
            ))
            .map_err(|_| "HISTORY_QUERY".to_string())?
            .query_map(params_from_iter(values.iter()), |row| {
                Ok(row.get::<_, i64>(0)?.max(0) as u64)
            })
            .map_err(|_| "HISTORY_QUERY".to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        latencies.sort_unstable();
        let latency_percentiles = LatencyPercentiles::from_sorted(&latencies);
        let max_page = total.div_ceil(page_size as u64).max(1) as u32;
        let page = query.page.max(1).min(max_page);
        let offset = (page.saturating_sub(1) as i64) * page_size as i64;
        let mut select_values = values;
        select_values.push(Value::Integer(page_size as i64));
        select_values.push(Value::Integer(offset));
        let mut stmt = conn
            .prepare(&format!(
                "SELECT u.id, u.ts, u.provider, u.key_tail, u.model, u.role, u.outcome,
                        u.latency_ms, u.input_tokens, u.output_tokens, u.audio_ms
                 FROM api_usage u{where_sql}
                 ORDER BY u.ts DESC, u.id DESC LIMIT ? OFFSET ?"
            ))
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        let items = stmt
            .query_map(params_from_iter(select_values.iter()), |row| {
                Ok(MetricsRow {
                    id: row.get(0)?,
                    ts: row.get(1)?,
                    provider: row.get(2)?,
                    key_tail: row.get(3)?,
                    model: row.get(4)?,
                    role: row.get(5)?,
                    outcome: row.get(6)?,
                    latency_ms: row.get::<_, Option<i64>>(7)?.map(|v| v.max(0) as u64),
                    input_tokens: row.get::<_, i64>(8)?.max(0) as u64,
                    output_tokens: row.get::<_, i64>(9)?.max(0) as u64,
                    audio_ms: row.get::<_, i64>(10)?.max(0) as u64,
                })
            })
            .map_err(|_| "HISTORY_QUERY".to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        Ok(MetricsPage {
            items,
            total,
            page,
            page_size,
            totals,
            latency_percentiles,
        })
    }

    pub fn clear_data(&self) -> Result<(), String> {
        self.clear_data_inner(false).map(|_| ())
    }

    /// Clear all history/usage rows but keep an active session alive: the open
    /// session row is read first and re-inserted afterwards with the same
    /// metadata and a fresh `started_at`. Returns the new session id (or None
    /// when no session was open).
    pub fn clear_data_preserving_session(&self) -> Result<Option<i64>, String> {
        self.clear_data_inner(true)
    }

    fn clear_data_inner(&self, preserve_session: bool) -> Result<Option<i64>, String> {
        type OpenSession = (Option<String>, Option<String>, Option<String>, bool, bool);
        let conn = lock_or_recover(&self.conn);
        let open: Option<OpenSession> = if preserve_session {
            conn.query_row(
                "SELECT room, host, target, audio, chat FROM sessions
                 WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get::<_, i64>(3)? != 0,
                        row.get::<_, i64>(4)? != 0,
                    ))
                },
            )
            .optional()
            .map_err(|_| "HISTORY_WRITE".to_string())?
        } else {
            None
        };
        if let Err(err) = conn.execute_batch(
            "BEGIN IMMEDIATE;
             DELETE FROM history;
             DELETE FROM api_usage;
             DELETE FROM sessions;",
        ) {
            tracing::warn!(%err, "history clear failed");
            let _ = conn.execute_batch("ROLLBACK");
            return Err("HISTORY_WRITE".to_string());
        }
        if let Err(err) = conn.execute_batch("COMMIT") {
            tracing::warn!(%err, "history clear commit failed");
            let _ = conn.execute_batch("ROLLBACK");
            return Err("HISTORY_WRITE".to_string());
        }
        // WAL frames and freed pages would still hold the deleted text otherwise.
        // VACUUM cannot run inside a transaction; checkpoint first, rebuild the
        // file (also drops old content from free pages), then truncate WAL again.
        // These can fail on a busy/disk-full DB; report it instead of claiming a
        // clean wipe that left deleted text on disk.
        if conn
            .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
            .is_err()
            || conn.execute_batch("VACUUM;").is_err()
            || conn
                .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
                .is_err()
        {
            let _ = conn.execute_batch("PRAGMA secure_delete=ON;");
            return Err("HISTORY_VACUUM".to_string());
        }
        let _ = conn.execute_batch("PRAGMA secure_delete=ON;");
        match open {
            Some((room, host, target, audio, chat)) => {
                conn.execute(
                    "INSERT INTO sessions (started_at, room, host, target, audio, chat)
                     VALUES (?, ?, ?, ?, ?, ?)",
                    rusqlite::params![now_ms(), room, host, target, audio as i64, chat as i64],
                )
                .map_err(|_| "HISTORY_WRITE".to_string())?;
                Ok(Some(conn.last_insert_rowid()))
            }
            None => Ok(None),
        }
    }

    /// Rename an unreadable database file (and its `-wal`/`-shm` sidecars)
    /// aside so the next launch does not hit the same failure forever.
    pub fn backup_corrupt(path: &Path) -> Option<PathBuf> {
        static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        if !path.exists() {
            return None;
        }
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let suffix = format!(
            ".corrupt-{stamp}-{}",
            SEQ.fetch_add(1, std::sync::atomic::Ordering::SeqCst)
        );
        let base = path.as_os_str().to_string_lossy().to_string();
        let backup = PathBuf::from(format!("{base}{suffix}"));
        // Move the WAL/SHM sidecars with the database so a stale `-wal` is not
        // left beside the fresh DB (which would replay unrelated frames).
        let mut sidecar_ok = true;
        for sidecar in ["-wal", "-shm"] {
            let from = PathBuf::from(format!("{base}{sidecar}"));
            if from.exists() {
                let to = PathBuf::from(format!("{}{sidecar}", backup.display()));
                if fs::rename(&from, &to).is_err() {
                    sidecar_ok = false;
                    // Quarantine a locked leftover so SQLite cannot replay it.
                    let _ = fs::remove_file(&from);
                }
            }
        }
        if fs::rename(path, &backup).is_err() {
            return None;
        }
        if !sidecar_ok {
            tracing::warn!("history sidecar could not be moved to the corrupt backup");
        }
        Some(backup)
    }

    /// One statement, no LIMIT/OFFSET: a LIVE session writing rows concurrently
    /// cannot shift offsets and duplicate/skip rows in an export.
    fn all_history(&self, search: &str, filter: &str) -> Result<Vec<HistoryRow>, String> {
        let (where_sql, values) = history_filter(search, filter);
        let conn = lock_or_recover(&self.conn);
        let mut stmt = conn
            .prepare(&format!(
                "SELECT h.id, h.ts, h.session_id, h.kind, h.source_id, h.original,
                        h.translated, h.reason, h.lang, h.status, s.host, s.target, s.room
                 FROM history h LEFT JOIN sessions s ON s.id = h.session_id
                 {where_sql}
                 ORDER BY h.ts DESC, h.id DESC"
            ))
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        let items = stmt
            .query_map(params_from_iter(values.iter()), |row| {
                Ok(HistoryRow {
                    id: row.get(0)?,
                    ts: row.get(1)?,
                    session_id: row.get(2)?,
                    kind: row.get(3)?,
                    source_id: row.get(4)?,
                    original: row.get(5)?,
                    translated: row.get(6)?,
                    reason: row.get(7)?,
                    lang: row.get(8)?,
                    status: row.get(9)?,
                    host_lang: row.get(10)?,
                    target_lang: row.get(11)?,
                    room: row.get(12)?,
                })
            })
            .map_err(|_| "HISTORY_QUERY".to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        Ok(items)
    }

    fn all_usage(&self, search: &str, filter: &str) -> Result<Vec<UsageRow>, String> {
        let (where_sql, values) = usage_filter(search, filter);
        let conn = lock_or_recover(&self.conn);
        let mut stmt = conn
            .prepare(&format!(
                "SELECT u.id, u.ts, u.key_index, u.key_tail, u.model, u.outcome, u.latency_ms,
                        u.provider, u.role, u.input_tokens, u.output_tokens, u.audio_ms
                 FROM api_usage u{where_sql}
                 ORDER BY u.ts DESC, u.id DESC"
            ))
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        let items = stmt
            .query_map(params_from_iter(values.iter()), |row| {
                Ok(UsageRow {
                    id: row.get(0)?,
                    ts: row.get(1)?,
                    key_index: row.get(2)?,
                    key_tail: row.get(3)?,
                    model: row.get(4)?,
                    outcome: row.get(5)?,
                    latency_ms: row.get::<_, Option<i64>>(6)?.map(|v| v.max(0) as u64),
                    provider: row.get(7)?,
                    role: row.get(8)?,
                    input_tokens: row.get::<_, i64>(9)?.max(0) as u64,
                    output_tokens: row.get::<_, i64>(10)?.max(0) as u64,
                    audio_ms: row.get::<_, i64>(11)?.max(0) as u64,
                })
            })
            .map_err(|_| "HISTORY_QUERY".to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|_| "HISTORY_QUERY".to_string())?;
        Ok(items)
    }

    pub fn export_to_dir(
        &self,
        dir: &Path,
        request: &ExportRequest,
    ) -> Result<ExportResult, String> {
        let format = request.format.trim().to_ascii_lowercase();
        let tab = request.tab.trim().to_ascii_lowercase();
        let now = now_ms();
        let (content, rows) = match (format.as_str(), tab.as_str()) {
            ("csv", "history") => {
                let rows = self.all_history(&request.search, &request.filter)?;
                let mut out = String::from(
                    "waktu_iso,jenis,bahasa,teks_asli,terjemahan,ruang,status,alasan\n",
                );
                for row in &rows {
                    let lang_pair = match (row.host_lang.as_deref(), row.target_lang.as_deref()) {
                        (Some(host), Some(target)) => {
                            format!("{} → {}", host.to_uppercase(), target.to_uppercase())
                        }
                        _ => String::new(),
                    };
                    out.push_str(&csv_line(&[
                        &iso8601_utc(row.ts),
                        &row.kind,
                        &lang_pair,
                        &row.original,
                        row.translated.as_deref().unwrap_or(""),
                        row.room.as_deref().unwrap_or(""),
                        &row.status,
                        row.reason.as_deref().unwrap_or(""),
                    ]));
                    out.push('\n');
                }
                (out, rows.len())
            }
            ("csv", "usage") => {
                let rows = self.all_usage(&request.search, &request.filter)?;
                let mut out = String::from(
                    "waktu_iso,kunci,model,provider,peran,hasil,latensi_ms,token_masuk,token_keluar,audio_ms\n",
                );
                for row in &rows {
                    let key = format!("Kunci {} {}", row.key_index, row.key_tail);
                    let latency = row.latency_ms.map(|v| v.to_string()).unwrap_or_default();
                    out.push_str(&csv_line(&[
                        &iso8601_utc(row.ts),
                        &key,
                        &row.model,
                        &row.provider,
                        &row.role,
                        &row.outcome,
                        &latency,
                        &row.input_tokens.to_string(),
                        &row.output_tokens.to_string(),
                        &row.audio_ms.to_string(),
                    ]));
                    out.push('\n');
                }
                (out, rows.len())
            }
            ("json", "history") => {
                let rows = self.all_history(&request.search, &request.filter)?;
                let value = serde_json::json!({
                    "schema_version": SCHEMA_VERSION,
                    "exported_at": iso8601_utc(now),
                    "tab": "history",
                    "filter": request.filter,
                    "search": request.search,
                    "rows": rows,
                });
                (
                    serde_json::to_string_pretty(&value)
                        .map_err(|_| "EXPORT_ENCODE".to_string())?,
                    rows.len(),
                )
            }
            ("json", "usage") => {
                let rows = self.all_usage(&request.search, &request.filter)?;
                let value = serde_json::json!({
                    "schema_version": SCHEMA_VERSION,
                    "exported_at": iso8601_utc(now),
                    "tab": "usage",
                    "filter": request.filter,
                    "search": request.search,
                    "rows": rows,
                });
                (
                    serde_json::to_string_pretty(&value)
                        .map_err(|_| "EXPORT_ENCODE".to_string())?,
                    rows.len(),
                )
            }
            _ => return Err("EXPORT_FORMAT".into()),
        };
        fs::create_dir_all(dir).map_err(|_| "EXPORT_DIR".to_string())?;
        let stamp = compact_utc(now);
        let mut suffix = 1u32;
        let (path, mut file) = loop {
            let path = if suffix == 1 {
                dir.join(format!("sela-{tab}-{stamp}.{format}"))
            } else {
                dir.join(format!("sela-{tab}-{stamp}-{suffix}.{format}"))
            };
            let mut opts = OpenOptions::new();
            opts.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            match opts.open(&path) {
                Ok(file) => break (path, file),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    suffix = suffix.saturating_add(1);
                    if suffix > 1000 {
                        return Err("EXPORT_WRITE".to_string());
                    }
                }
                Err(_) => return Err("EXPORT_WRITE".to_string()),
            }
        };
        file.write_all(content.as_bytes())
            .map_err(|_| "EXPORT_WRITE".to_string())?;
        file.sync_all().map_err(|_| "EXPORT_WRITE".to_string())?;
        Ok(ExportResult {
            path: path.to_string_lossy().to_string(),
            rows,
        })
    }
}

pub fn default_export_dir() -> PathBuf {
    if let Some(dirs) = UserDirs::new() {
        if let Some(downloads) = dirs.download_dir() {
            if downloads.is_dir() {
                return downloads.to_path_buf();
            }
        }
        return dirs.home_dir().to_path_buf();
    }
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn normalize_page_size(size: u32) -> u32 {
    match size {
        10 | 25 | 50 => size,
        _ => 10,
    }
}

/// Bundled SQLite rejects LIKE patterns above SQLITE_MAX_LIKE_PATTERN_LENGTH
/// (50 000); cap pasted search text well below it.
const MAX_SEARCH_CHARS: usize = 200;

fn cap_search(search: &str) -> String {
    search.chars().take(MAX_SEARCH_CHARS).collect()
}

fn history_filter(search: &str, filter: &str) -> (String, Vec<Value>) {
    let search = cap_search(search);
    let mut clauses: Vec<String> = Vec::new();
    let mut values: Vec<Value> = Vec::new();
    let kind = filter.trim().to_ascii_lowercase();
    if matches!(kind.as_str(), "host" | "comment" | "draft") {
        clauses.push("h.kind = ?".into());
        values.push(Value::Text(kind));
    }
    let search = search.trim();
    if !search.is_empty() {
        let pattern = Value::Text(format!("%{}%", escape_like(search)));
        clauses.push(
            "(LOWER(COALESCE(h.original,'')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(h.translated,'')) LIKE LOWER(?) ESCAPE '\\')".into(),
        );
        values.push(pattern.clone());
        values.push(pattern);
    }
    let sql = if clauses.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", clauses.join(" AND "))
    };
    (sql, values)
}

fn usage_filter(search: &str, outcome: &str) -> (String, Vec<Value>) {
    let search = cap_search(search);
    let mut clauses: Vec<String> = Vec::new();
    let mut values: Vec<Value> = Vec::new();
    match outcome.trim().to_ascii_lowercase().as_str() {
        "ok" => clauses.push("u.outcome = 'ok'".into()),
        "quota" => clauses.push("u.outcome = 'QUOTA'".into()),
        "error" => clauses.push("u.outcome <> 'ok'".into()),
        _ => {}
    }
    let search = search.trim();
    if !search.is_empty() {
        let pattern = Value::Text(format!("%{}%", escape_like(search)));
        clauses.push(
            "(LOWER(u.key_tail) LIKE LOWER(?) ESCAPE '\\' OR LOWER(u.model) LIKE LOWER(?) ESCAPE '\\')".into(),
        );
        values.push(pattern.clone());
        values.push(pattern);
    }
    let sql = if clauses.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", clauses.join(" AND "))
    };
    (sql, values)
}

fn metrics_filter(search: &str, role: &str, status: &str) -> (String, Vec<Value>) {
    let search = cap_search(search);
    let mut clauses: Vec<String> = Vec::new();
    let mut values: Vec<Value> = Vec::new();
    let role = role.trim().to_ascii_lowercase();
    if matches!(role.as_str(), "translate" | "compose" | "stt") {
        clauses.push("u.role = ?".into());
        values.push(Value::Text(role));
    }
    match status.trim().to_ascii_lowercase().as_str() {
        "ok" => clauses.push("u.outcome = 'ok'".into()),
        "error" => clauses.push("u.outcome <> 'ok'".into()),
        _ => {}
    }
    let search = search.trim();
    if !search.is_empty() {
        let pattern = Value::Text(format!("%{}%", escape_like(search)));
        clauses.push(
            "(LOWER(COALESCE(u.model,'')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(u.provider,'')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(u.key_tail,'')) LIKE LOWER(?) ESCAPE '\\')".into(),
        );
        values.push(pattern.clone());
        values.push(pattern.clone());
        values.push(pattern);
    }
    let sql = if clauses.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", clauses.join(" AND "))
    };
    (sql, values)
}

fn escape_like(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(ch, '%' | '_' | '\\') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

fn csv_line(fields: &[&str]) -> String {
    fields
        .iter()
        .map(|field| csv_field(field))
        .collect::<Vec<_>>()
        .join(",")
}

fn csv_field(value: &str) -> String {
    // Neutralise spreadsheet formulas before quoting: a leading ' forces the
    // cell to be treated as text by Excel/LibreOffice.
    let guarded = matches!(
        value.trim_start().as_bytes().first(),
        Some(b'=' | b'+' | b'-' | b'@' | b'\t' | b'\r')
    );
    let owned;
    let value = if guarded {
        owned = format!("'{value}");
        owned.as_str()
    } else {
        value
    };
    if value
        .chars()
        .any(|ch| matches!(ch, ',' | '"' | '\n' | '\r'))
    {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

fn utc_parts(ms: i64) -> (i64, u32, u32, u32, u32, u32) {
    let secs = ms.div_euclid(1000);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    (
        year,
        month,
        day,
        (rem / 3600) as u32,
        ((rem % 3600) / 60) as u32,
        (rem % 60) as u32,
    )
}

fn iso8601_utc(ms: i64) -> String {
    let (y, mo, d, h, mi, s) = utc_parts(ms);
    format!("{y:04}-{mo:02}-{d:02}T{h:02}:{mi:02}:{s:02}Z")
}

fn compact_utc(ms: i64) -> String {
    let (y, mo, d, h, mi, s) = utc_parts(ms);
    format!("{y:04}{mo:02}{d:02}-{h:02}{mi:02}{s:02}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static SEQ: AtomicU64 = AtomicU64::new(0);

    fn temp_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "sela-history-test-{}-{}",
            std::process::id(),
            SEQ.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn result_event(id: &str, original: &str, text: Option<&str>, reason: Option<&str>) -> UiEvent {
        UiEvent::Result {
            id: id.into(),
            original: Some(original.into()),
            text: text.map(str::to_string),
            reason: reason.map(str::to_string),
            kind: Some(if id.starts_with('h') { "host" } else { "chat" }.into()),
        }
    }

    #[test]
    fn metrics_query_filters_aggregates_and_migrates_v2_columns() {
        let db = HistoryDb::open_in_memory().unwrap();
        let mk = |ts: u64, model: &str, role: &str, outcome: &str, i: u64, o: u64, prov: &str| {
            UsageEvent {
                at_ms: ts,
                key_index: 1,
                key_tail: "…aaaa".into(),
                model: model.into(),
                outcome: outcome.into(),
                latency_ms: Some(100),
                role: role.into(),
                input_tokens: i,
                output_tokens: o,
                audio_ms: if role == "stt" { 1_200 } else { 0 },
                provider: prov.into(),
                custom: prov != "google",
            }
        };
        db.record_usage(&mk(
            1000,
            "gemini-3.5-flash-lite",
            "translate",
            "ok",
            50,
            10,
            "google",
        ))
        .unwrap();
        db.record_usage(&mk(2000, "gpt-4o-mini", "translate", "ok", 30, 8, "p-1"))
            .unwrap();
        db.record_usage(&mk(3000, "whisper-1", "stt", "QUOTA", 0, 0, "p-1"))
            .unwrap();
        db.record_usage(&mk(4000, "gpt-4o-mini", "compose", "ok", 12, 4, "p-1"))
            .unwrap();
        let all = db.query_metrics(&MetricsQuery::default()).unwrap();
        assert_eq!(all.total, 4);
        assert_eq!(
            all.totals,
            MetricsTotals {
                calls: 4,
                ok: 3,
                errors: 1,
                input_tokens: 92,
                output_tokens: 22,
                stt_calls: 1,
                stt_ok: 0,
                stt_errors: 1,
                stt_avg_ms: 100,
                stt_audio_ms: 1_200,
            }
        );
        assert_eq!(all.items[0].model, "gpt-4o-mini", "newest first");
        assert_eq!(all.items[0].provider, "p-1");
        assert_eq!(all.items[0].role, "compose");
        assert_eq!(
            (all.items[0].input_tokens, all.items[0].output_tokens),
            (12, 4)
        );
        let stt = db
            .query_metrics(&MetricsQuery {
                role: "stt".into(),
                ..MetricsQuery::default()
            })
            .unwrap();
        assert_eq!(stt.total, 1);
        assert_eq!(stt.totals.errors, 1);
        let errors = db
            .query_metrics(&MetricsQuery {
                status: "error".into(),
                ..MetricsQuery::default()
            })
            .unwrap();
        assert_eq!(errors.total, 1);
        assert_eq!(errors.items[0].outcome, "QUOTA");
        let ok = db
            .query_metrics(&MetricsQuery {
                status: "ok".into(),
                ..MetricsQuery::default()
            })
            .unwrap();
        assert_eq!(ok.total, 3);
        assert_eq!(ok.totals.calls, 3, "totals follow the active filter");
        let search = db
            .query_metrics(&MetricsQuery {
                search: "p-1".into(),
                ..MetricsQuery::default()
            })
            .unwrap();
        assert_eq!(search.total, 3, "search matches provider id");
        let paged = db
            .query_metrics(&MetricsQuery {
                page: 2,
                page_size: 10,
                ..MetricsQuery::default()
            })
            .unwrap();
        assert_eq!(paged.page, 1, "out-of-range page clamps");
        let _ = db.query_usage(&UsageQuery::default()).unwrap();
    }

    #[test]
    fn sqlite_file_is_private_and_migrations_survive_reopen() {
        let dir = temp_dir();
        let path = dir.join("history.db");
        {
            let db = HistoryDb::open(&path).unwrap();
            let sid = db
                .start_session(1000, Some("@room"), "id", "en", true, true)
                .unwrap();
            db.record_history(NewHistory {
                session_id: Some(sid),
                ts: 1200,
                kind: "host",
                source_id: Some("h1"),
                original: "Halo",
                translated: Some("Hello"),
                reason: None,
                lang: None,
            })
            .unwrap();
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(&path).unwrap().permissions().mode() & 0o777,
                0o600
            );
            assert_eq!(
                fs::metadata(&dir).unwrap().permissions().mode() & 0o777,
                0o700
            );
        }
        let reopened = HistoryDb::open(&path).unwrap();
        let page = reopened.query_history(&HistoryQuery::default()).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].original, "Halo");
        assert_eq!(page.items[0].host_lang.as_deref(), Some("id"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn records_host_comment_draft_idempotently_and_filters_paginates() {
        let db = HistoryDb::open_in_memory().unwrap();
        let mut live = LiveRecorder::default();
        db.record_ui_event(
            &mut live,
            &UiEvent::Session {
                active: true,
                room: Some("@room".into()),
                host: Some("id".into()),
                target: Some("en".into()),
                audio: Some(true),
                chat: Some(true),
            },
        )
        .unwrap();
        db.record_ui_event(
            &mut live,
            &result_event("h1", "Halo semua", Some("Hello all"), None),
        )
        .unwrap();
        // Duplicate event for the same source id is ignored.
        db.record_ui_event(
            &mut live,
            &result_event("h1", "Halo semua", Some("Hello all"), None),
        )
        .unwrap();
        db.record_ui_event(
            &mut live,
            &result_event("c1", "Apa kabar?", Some("How are you?"), None),
        )
        .unwrap();
        db.record_ui_event(&mut live, &result_event("c2", "Gagal", None, Some("QUOTA")))
            .unwrap();
        db.record_ui_event(
            &mut live,
            &UiEvent::Composed {
                id: "d1".into(),
                original: Some("Draf saya".into()),
                text: Some("My draft".into()),
                lang: Some("en".into()),
                reason: None,
            },
        )
        .unwrap();
        db.record_ui_event(
            &mut live,
            &UiEvent::Session {
                active: false,
                room: None,
                host: None,
                target: None,
                audio: None,
                chat: None,
            },
        )
        .unwrap();
        let page = db.query_history(&HistoryQuery::default()).unwrap();
        assert_eq!(page.total, 4);
        let comments = db
            .query_history(&HistoryQuery {
                kind: "comment".into(),
                ..HistoryQuery::default()
            })
            .unwrap();
        assert_eq!(comments.total, 2);
        assert!(comments
            .items
            .iter()
            .any(|row| row.status == "error" && row.reason.as_deref() == Some("QUOTA")));
        let search = db
            .query_history(&HistoryQuery {
                search: "kabar".into(),
                ..HistoryQuery::default()
            })
            .unwrap();
        assert_eq!(search.total, 1);
        assert_eq!(search.items[0].original, "Apa kabar?");
        let drafts = db
            .query_history(&HistoryQuery {
                kind: "draft".into(),
                ..HistoryQuery::default()
            })
            .unwrap();
        assert_eq!(drafts.total, 1);
        assert_eq!(drafts.items[0].lang.as_deref(), Some("en"));
        let page2 = db
            .query_history(&HistoryQuery {
                page: 2,
                page_size: 10,
                ..HistoryQuery::default()
            })
            .unwrap();
        assert_eq!(page2.page, 1, "page clamps to the last available page");
    }

    #[test]
    fn usage_search_filter_and_export_roundtrip() {
        let db = HistoryDb::open_in_memory().unwrap();
        db.record_usage(&UsageEvent {
            at_ms: 1_700_000_000_000,
            key_index: 1,
            key_tail: "…aaaa".into(),
            model: "gemini-3.5-flash-lite".into(),
            outcome: "ok".into(),
            latency_ms: Some(120),
            role: "translate".into(),
            input_tokens: 100,
            output_tokens: 20,
            audio_ms: 0,
            provider: "google".into(),
            custom: false,
        })
        .unwrap();
        db.record_usage(&UsageEvent {
            at_ms: 1_700_000_001_000,
            key_index: 1,
            key_tail: "…aaaa".into(),
            model: "gemini-3.5-flash-lite".into(),
            outcome: "QUOTA".into(),
            latency_ms: Some(340),
            role: "compose".into(),
            input_tokens: 0,
            output_tokens: 0,
            audio_ms: 0,
            provider: "google".into(),
            custom: false,
        })
        .unwrap();
        db.record_usage(&UsageEvent {
            at_ms: 1_700_000_002_000,
            key_index: 2,
            key_tail: "…bbbb".into(),
            model: "live".into(),
            outcome: "AUTH".into(),
            latency_ms: None,
            role: "stt".into(),
            input_tokens: 0,
            output_tokens: 0,
            audio_ms: 0,
            provider: "google".into(),
            custom: false,
        })
        .unwrap();
        let all = db.query_usage(&UsageQuery::default()).unwrap();
        assert_eq!(all.total, 3);
        let ok = db
            .query_usage(&UsageQuery {
                outcome: "ok".into(),
                ..UsageQuery::default()
            })
            .unwrap();
        assert_eq!(ok.total, 1);
        let errors = db
            .query_usage(&UsageQuery {
                outcome: "error".into(),
                ..UsageQuery::default()
            })
            .unwrap();
        assert_eq!(errors.total, 2);
        let by_tail = db
            .query_usage(&UsageQuery {
                search: "bbbb".into(),
                ..UsageQuery::default()
            })
            .unwrap();
        assert_eq!(by_tail.total, 1);
        assert_eq!(by_tail.items[0].model, "live");
        let ok_row = &ok.items[0];
        assert_eq!(ok_row.latency_ms, Some(120));
    }

    #[test]
    fn exports_csv_and_json_with_escaping_and_private_file() {
        let db = HistoryDb::open_in_memory().unwrap();
        let sid = db
            .start_session(1_700_000_000_000, Some("@room"), "id", "en", true, true)
            .unwrap();
        db.record_history(NewHistory {
            session_id: Some(sid),
            ts: 1_700_000_000_000,
            kind: "comment",
            source_id: Some("c1"),
            original: "Halo, \"dunia\";\nbaris baru",
            translated: Some("Hello, world"),
            reason: None,
            lang: None,
        })
        .unwrap();
        db.record_usage(&UsageEvent {
            at_ms: 1_700_000_000_000,
            key_index: 1,
            key_tail: "…aaaa".into(),
            model: "gemini-3.5-flash-lite".into(),
            outcome: "ok".into(),
            latency_ms: Some(120),
            role: "translate".into(),
            input_tokens: 100,
            output_tokens: 20,
            audio_ms: 0,
            provider: "google".into(),
            custom: false,
        })
        .unwrap();
        let dir = temp_dir();
        let csv = db
            .export_to_dir(
                &dir,
                &ExportRequest {
                    format: "csv".into(),
                    tab: "history".into(),
                    search: String::new(),
                    filter: "all".into(),
                },
            )
            .unwrap();
        assert_eq!(csv.rows, 1);
        let body = fs::read_to_string(&csv.path).unwrap();
        assert!(body.contains("\"Halo, \"\"dunia\"\";"));
        assert!(body.contains("Hello, world"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(&csv.path).unwrap().permissions().mode() & 0o777,
                0o600
            );
        }
        assert_eq!(csv_field("=1+1"), "'=1+1");
        assert_eq!(csv_field("@SUM(A1)"), "'@SUM(A1)");
        assert_eq!(csv_field("+cmd"), "'+cmd");
        assert_eq!(csv_field("-2"), "'-2");
        assert_eq!(csv_field("safe"), "safe");
        let json = db
            .export_to_dir(
                &dir,
                &ExportRequest {
                    format: "json".into(),
                    tab: "usage".into(),
                    search: String::new(),
                    filter: "all".into(),
                },
            )
            .unwrap();
        let parsed: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&json.path).unwrap()).unwrap();
        assert_eq!(parsed["tab"], "usage");
        assert_eq!(parsed["schema_version"], SCHEMA_VERSION);
        assert_eq!(parsed["rows"].as_array().unwrap().len(), 1);
        assert_eq!(parsed["rows"][0]["keyTail"], "…aaaa");
        assert_eq!(parsed["rows"][0]["latencyMs"], 120);
        let usage_csv = db
            .export_to_dir(
                &dir,
                &ExportRequest {
                    format: "csv".into(),
                    tab: "usage".into(),
                    search: String::new(),
                    filter: "all".into(),
                },
            )
            .unwrap();
        let usage_body = fs::read_to_string(usage_csv.path).unwrap();
        assert!(usage_body.starts_with(
            "waktu_iso,kunci,model,provider,peran,hasil,latensi_ms,token_masuk,token_keluar,audio_ms\n"
        ));
        assert!(
            usage_body.contains(",120,100,20,0\n"),
            "latency, tokens and audio duration exported: {usage_body}"
        );
        db.clear_data().unwrap();
        assert_eq!(db.query_history(&HistoryQuery::default()).unwrap().total, 0);
        assert_eq!(db.query_usage(&UsageQuery::default()).unwrap().total, 0);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn timestamps_format_as_utc_and_like_wildcards_are_escaped() {
        assert_eq!(iso8601_utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(compound(1_700_000_000_000), "20231114-221320");
        assert_eq!(escape_like("50%_a\\b"), "50\\%\\_a\\\\b");
    }

    fn compound(ms: i64) -> String {
        compact_utc(ms)
    }

    #[test]
    fn record_history_surfaces_constraint_violations_and_upgrades_error_rows() {
        let db = HistoryDb::open_in_memory().unwrap();
        // FK violation: session 999 does not exist. INSERT OR IGNORE used to hide
        // this as Ok(false); now it must be an explicit error.
        let bad = db.record_history(NewHistory {
            session_id: Some(999),
            ts: 1000,
            kind: "host",
            source_id: Some("h1"),
            original: "Halo",
            translated: Some("Hello"),
            reason: None,
            lang: None,
        });
        assert_eq!(
            bad,
            Err("HISTORY_WRITE".to_string()),
            "FK violation is visible"
        );
        let sid = db
            .start_session(1000, Some("@room"), "id", "en", true, true)
            .unwrap();
        // Error row first, then a successful retry for the same id upgrades it.
        assert!(db
            .record_history(NewHistory {
                session_id: Some(sid),
                ts: 1100,
                kind: "host",
                source_id: Some("h1"),
                original: "Halo",
                translated: None,
                reason: Some("LATE"),
                lang: None,
            })
            .unwrap());
        assert!(db
            .record_history(NewHistory {
                session_id: Some(sid),
                ts: 1200,
                kind: "host",
                source_id: Some("h1"),
                original: "Halo",
                translated: Some("Hello"),
                reason: None,
                lang: None,
            })
            .unwrap());
        let page = db.query_history(&HistoryQuery::default()).unwrap();
        assert_eq!(page.total, 1, "still one row for the same identity");
        assert_eq!(page.items[0].status, "ok");
        assert_eq!(page.items[0].translated.as_deref(), Some("Hello"));
        // Success row is never downgraded by a later error.
        assert_eq!(
            db.record_history(NewHistory {
                session_id: Some(sid),
                ts: 1300,
                kind: "host",
                source_id: Some("h1"),
                original: "Halo",
                translated: None,
                reason: Some("LATE"),
                lang: None,
            }),
            Ok(false)
        );
        let page = db.query_history(&HistoryQuery::default()).unwrap();
        assert_eq!(page.items[0].status, "ok");
    }

    #[test]
    fn newer_user_version_is_rejected_instead_of_mutated() {
        let dir = temp_dir();
        let path = dir.join("history.db");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch("PRAGMA user_version = 99;").unwrap();
        }
        assert_eq!(
            HistoryDb::open(&path).err().as_deref(),
            Some("HISTORY_VERSION")
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn current_version_open_skips_legacy_dedupe() {
        // A v3 database with the unique index in place opens without running
        // the legacy dedupe DELETE; duplicate distinct rows survive untouched.
        let dir = temp_dir();
        let path = dir.join("history.db");
        let db = HistoryDb::open(&path).unwrap();
        let sid = db
            .start_session(1000, Some("@room"), "id", "en", true, true)
            .unwrap();
        db.record_history(NewHistory {
            session_id: Some(sid),
            ts: 1,
            kind: "comment",
            source_id: Some("c1"),
            original: "satu",
            translated: Some("one"),
            reason: None,
            lang: None,
        })
        .unwrap();
        db.record_history(NewHistory {
            session_id: Some(sid),
            ts: 2,
            kind: "comment",
            source_id: Some("c2"),
            original: "dua",
            translated: Some("two"),
            reason: None,
            lang: None,
        })
        .unwrap();
        drop(db);
        let reopened = HistoryDb::open(&path).unwrap();
        assert_eq!(
            reopened
                .query_history(&HistoryQuery::default())
                .unwrap()
                .total,
            2,
            "current-version rows are not rewritten on open"
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn session_id_null_rows_deduplicate_on_the_unique_identity_index() {
        let db = HistoryDb::open_in_memory().unwrap();
        // SQLite treats NULLs as distinct in UNIQUE(session_id, ...), so a draft
        // saved twice without a session used to duplicate. The expression index
        // closes that hole.
        for _ in 0..2 {
            let _ = db.record_history(NewHistory {
                session_id: None,
                ts: 1000,
                kind: "draft",
                source_id: Some("d1"),
                original: "Halo",
                translated: Some("Hello"),
                reason: None,
                lang: Some("en"),
            });
        }
        let page = db.query_history(&HistoryQuery::default()).unwrap();
        assert_eq!(page.total, 1, "NULL-session identity is unique");
    }

    #[test]
    fn clear_data_is_transactional_and_truncates_wal() {
        let dir = temp_dir();
        let path = dir.join("history.db");
        let db = HistoryDb::open(&path).unwrap();
        let sid = db
            .start_session(1000, Some("@room"), "id", "en", true, true)
            .unwrap();
        db.record_history(NewHistory {
            session_id: Some(sid),
            ts: 1100,
            kind: "host",
            source_id: Some("h1"),
            original: "Rahasia sekali",
            translated: Some("Big secret"),
            reason: None,
            lang: None,
        })
        .unwrap();
        db.clear_data().unwrap();
        assert_eq!(db.query_history(&HistoryQuery::default()).unwrap().total, 0);
        let wal = PathBuf::from(format!("{}-wal", path.display()));
        if wal.exists() {
            let raw = fs::read(&wal).unwrap();
            assert!(
                !String::from_utf8_lossy(&raw).contains("Rahasia sekali"),
                "truncated WAL must not retain deleted text"
            );
        }
        let raw = fs::read(&path).unwrap();
        assert!(
            !String::from_utf8_lossy(&raw).contains("Rahasia sekali"),
            "vacuumed main file must not retain deleted text"
        );
        // Writes still work after clear + vacuum.
        let sid2 = db
            .start_session(2000, Some("@room"), "id", "en", true, true)
            .unwrap();
        assert!(db
            .record_history(NewHistory {
                session_id: Some(sid2),
                ts: 2100,
                kind: "host",
                source_id: Some("h2"),
                original: "Halo lagi",
                translated: Some("Hello again"),
                reason: None,
                lang: None,
            })
            .unwrap());
        let _ = fs::remove_dir_all(dir);
    }

    #[cfg(unix)]
    #[test]
    fn wal_and_shm_sidecars_are_private_like_the_database() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp_dir();
        let path = dir.join("history.db");
        let db = HistoryDb::open(&path).unwrap();
        let sid = db
            .start_session(1000, Some("@room"), "id", "en", true, true)
            .unwrap();
        db.record_history(NewHistory {
            session_id: Some(sid),
            ts: 1100,
            kind: "host",
            source_id: Some("h1"),
            original: "Halo",
            translated: Some("Hello"),
            reason: None,
            lang: None,
        })
        .unwrap();
        for suffix in ["", "-wal", "-shm"] {
            let p = PathBuf::from(format!("{}{}", path.display(), suffix));
            if p.exists() {
                assert_eq!(
                    fs::metadata(&p).unwrap().permissions().mode() & 0o777,
                    0o600,
                    "{} must be 0600",
                    p.display()
                );
            }
        }
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn close_live_session_ends_old_row_so_next_start_creates_a_new_session() {
        let db = HistoryDb::open_in_memory().unwrap();
        let mut live = LiveRecorder::default();
        db.record_ui_event(
            &mut live,
            &UiEvent::Session {
                active: true,
                room: Some("@room".into()),
                host: Some("id".into()),
                target: Some("en".into()),
                audio: Some(true),
                chat: Some(true),
            },
        )
        .unwrap();
        let first = live.session_id.unwrap();
        // Stop: the helper ends the row and detaches the id.
        db.close_live_session(&mut live).unwrap();
        assert!(live.session_id.is_none());
        // Next start allocates a brand-new row, not the stale one.
        db.record_ui_event(
            &mut live,
            &UiEvent::Session {
                active: true,
                room: Some("@room2".into()),
                host: Some("id".into()),
                target: Some("en".into()),
                audio: Some(true),
                chat: Some(true),
            },
        )
        .unwrap();
        let second = live.session_id.unwrap();
        assert_ne!(second, first);
        let conn = db.conn.lock().unwrap();
        let ended: Option<i64> = conn
            .query_row("SELECT ended_at FROM sessions WHERE id = ?", [first], |r| {
                r.get(0)
            })
            .unwrap();
        assert!(ended.is_some(), "old session row must get ended_at");
        let new_ended: Option<i64> = conn
            .query_row(
                "SELECT ended_at FROM sessions WHERE id = ?",
                [second],
                |r| r.get(0),
            )
            .unwrap();
        assert!(new_ended.is_none(), "new session stays open");
    }

    #[test]
    fn clear_data_preserving_session_reinserts_open_session_and_keeps_results_attributable() {
        let db = HistoryDb::open_in_memory().unwrap();
        let mut live = LiveRecorder::default();
        db.record_ui_event(
            &mut live,
            &UiEvent::Session {
                active: true,
                room: Some("@room".into()),
                host: Some("id".into()),
                target: Some("en".into()),
                audio: Some(true),
                chat: Some(false),
            },
        )
        .unwrap();
        let old_sid = live.session_id.unwrap();
        db.record_ui_event(&mut live, &result_event("c1", "Halo", Some("Hello"), None))
            .unwrap();
        let new_sid = db.clear_data_preserving_session().unwrap();
        assert!(new_sid.is_some());
        let new_sid = new_sid.unwrap();
        assert_ne!(new_sid, old_sid);
        live.session_id = Some(new_sid);
        // A result after clear references the new session row: no FK error, and
        // the join to session metadata still works.
        db.record_ui_event(&mut live, &result_event("c2", "Apa", Some("What"), None))
            .expect("result after clear references the new session row");
        let page = db.query_history(&HistoryQuery::default()).unwrap();
        assert_eq!(page.total, 1);
        let row = &page.items[0];
        assert_eq!(row.session_id, Some(new_sid));
        assert_eq!(row.room.as_deref(), Some("@room"));
        assert_eq!(row.host_lang.as_deref(), Some("id"));
        assert_eq!(row.target_lang.as_deref(), Some("en"));
        // No open session -> None and nothing re-inserted.
        let conn = db.conn.lock().unwrap();
        conn.execute(
            "UPDATE sessions SET ended_at = 1 WHERE ended_at IS NULL",
            [],
        )
        .unwrap();
        drop(conn);
        assert_eq!(db.clear_data_preserving_session().unwrap(), None);
    }

    #[test]
    fn legacy_duplicate_rows_dedupe_before_unique_identity_index() {
        let dir = temp_dir();
        let path = dir.join("history.db");
        {
            // Simulate a legacy DB: no unique index, NULL session rows duplicated.
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE sessions (
                   id INTEGER PRIMARY KEY AUTOINCREMENT,
                   started_at INTEGER NOT NULL,
                   ended_at INTEGER,
                   room TEXT, host TEXT, target TEXT,
                   audio INTEGER NOT NULL DEFAULT 0,
                   chat INTEGER NOT NULL DEFAULT 0
                 );
                 CREATE TABLE history (
                   id INTEGER PRIMARY KEY AUTOINCREMENT,
                   session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
                   ts INTEGER NOT NULL,
                   kind TEXT NOT NULL,
                   source_id TEXT,
                   original TEXT NOT NULL,
                   translated TEXT,
                   reason TEXT,
                   lang TEXT,
                   status TEXT NOT NULL
                 );
                 INSERT INTO history (session_id, ts, kind, source_id, original, status)
                   VALUES (NULL, 1, 'comment', 'c1', 'satu', 'ok'),
                          (NULL, 2, 'comment', 'c1', 'dua', 'ok'),
                          (NULL, 3, 'host', 'h1', 'tiga', 'ok');
                 PRAGMA user_version = 1;",
            )
            .unwrap();
        }
        let db = HistoryDb::open(&path).unwrap();
        let page = db.query_history(&HistoryQuery::default()).unwrap();
        assert_eq!(page.total, 2, "duplicate NULL-session identity deduped");
        let originals: Vec<&str> = page.items.iter().map(|r| r.original.as_str()).collect();
        assert!(originals.contains(&"satu"), "earliest row kept");
        assert!(!originals.contains(&"dua"));
        assert!(originals.contains(&"tiga"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn opening_non_sqlite_file_fails_and_backup_corrupt_renames_with_sidecars() {
        let dir = temp_dir();
        let path = dir.join("history.db");
        fs::write(&path, b"not a sqlite database at all").unwrap();
        assert!(HistoryDb::open(&path).is_err());
        // SQLite deletes a stale -wal while closing its failed open attempt,
        // so recreate the sidecar right before the backup call.
        fs::write(dir.join("history.db-wal"), b"wal").unwrap();
        let backup = HistoryDb::backup_corrupt(&path).expect("backup created");
        assert!(backup
            .file_name()
            .unwrap()
            .to_string_lossy()
            .contains(".corrupt-"));
        assert!(!path.exists());
        assert!(backup.exists());
        let wal_backup = PathBuf::from(format!("{}-wal", backup.display()));
        assert!(wal_backup.exists(), "wal sidecar moved aside too");
        // Backup with no file present is a no-op.
        assert!(HistoryDb::backup_corrupt(&path).is_none());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn metrics_latency_percentiles_use_every_filtered_row_and_skip_nulls() {
        let db = HistoryDb::open_in_memory().unwrap();
        let mk = |i: u64, latency: Option<u64>, role: &str, outcome: &str| UsageEvent {
            at_ms: 1000 + i,
            key_index: 1,
            key_tail: "…aaaa".into(),
            model: "m".into(),
            outcome: outcome.into(),
            latency_ms: latency,
            role: role.into(),
            input_tokens: 1,
            output_tokens: 1,
            audio_ms: 0,
            provider: "p".into(),
            custom: false,
        };
        // 100 translate rows with latencies 1..=100 plus 5 NULL-latency rows.
        for i in 0..100u64 {
            db.record_usage(&mk(i, Some(i + 1), "translate", "ok"))
                .unwrap();
        }
        for i in 0..5u64 {
            db.record_usage(&mk(200 + i, None, "translate", "QUOTA"))
                .unwrap();
        }
        let page = db.query_metrics(&MetricsQuery::default()).unwrap();
        let p = &page.latency_percentiles;
        assert_eq!(p.samples, 100, "NULL latencies are not samples");
        assert_eq!(p.p50_ms, 50);
        assert_eq!(p.p75_ms, 75);
        assert_eq!(p.p90_ms, 90);
        assert_eq!(p.p95_ms, 95);
        assert_eq!(p.p99_ms, 99);
        // Percentiles follow the filter, not the page: page size 10 still sees all 100.
        let paged = db
            .query_metrics(&MetricsQuery {
                page: 2,
                page_size: 10,
                ..MetricsQuery::default()
            })
            .unwrap();
        assert_eq!(paged.latency_percentiles, page.latency_percentiles);
        // Role filter narrows the distribution (no stt rows -> empty).
        let stt = db
            .query_metrics(&MetricsQuery {
                role: "stt".into(),
                ..MetricsQuery::default()
            })
            .unwrap();
        assert_eq!(stt.latency_percentiles, LatencyPercentiles::default());
        assert_eq!(stt.latency_percentiles.samples, 0);
        // A single sample is its own every percentile.
        db.record_usage(&mk(300, Some(700), "stt", "ok")).unwrap();
        let one = db
            .query_metrics(&MetricsQuery {
                role: "stt".into(),
                ..MetricsQuery::default()
            })
            .unwrap();
        assert_eq!(
            one.latency_percentiles,
            LatencyPercentiles {
                p50_ms: 700,
                p75_ms: 700,
                p90_ms: 700,
                p95_ms: 700,
                p99_ms: 700,
                samples: 1
            }
        );
        // Wire shape: camelCase fields for the UI.
        let json = serde_json::to_value(&page).unwrap();
        assert_eq!(json["latencyPercentiles"]["p50Ms"], 50);
        assert_eq!(json["latencyPercentiles"]["p99Ms"], 99);
        assert_eq!(json["latencyPercentiles"]["samples"], 100);
    }
}
