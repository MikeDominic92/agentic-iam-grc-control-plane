"""Dual-dialect persistence layer: stdlib sqlite3 (default) and PostgreSQL 16 via psycopg 3.

SQL in this code base is written once with ``?`` placeholders and portable types
(TEXT, INTEGER, DOUBLE PRECISION). Booleans are stored as INTEGER 0/1 and JSON
documents as canonical TEXT so both engines return byte-identical rows.
"""

from __future__ import annotations

import sqlite3
import threading
from contextlib import contextmanager
from typing import Any, Iterator, Sequence

from .config import DEFAULT_DATABASE_URL

TABLE_ORDER: tuple[str, ...] = (
    "identities",
    "entitlements",
    "connector_sync_logs",
    "jit_access_requests",
    "sod_policy_rules",
    "framework_controls",
    "control_crosswalk",
    "evidence_bundles",
    "audit_receipts",
)

SCHEMA: dict[str, str] = {
    "identities": """
        CREATE TABLE IF NOT EXISTS identities (
            id TEXT PRIMARY KEY,
            principal_type TEXT NOT NULL,
            display_name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE,
            title TEXT NOT NULL,
            department TEXT NOT NULL,
            status TEXT NOT NULL,
            owner_email TEXT,
            tenant_id TEXT NOT NULL,
            mfa_enabled INTEGER NOT NULL,
            risk_score INTEGER NOT NULL,
            terminated_at TEXT,
            last_login_at TEXT,
            created_at TEXT NOT NULL
        )""",
    "entitlements": """
        CREATE TABLE IF NOT EXISTS entitlements (
            id TEXT PRIMARY KEY,
            identity_id TEXT NOT NULL REFERENCES identities(id),
            provider TEXT NOT NULL,
            resource TEXT NOT NULL,
            permission_scope TEXT NOT NULL,
            privilege_level TEXT NOT NULL,
            is_standing INTEGER NOT NULL,
            is_wildcard INTEGER NOT NULL,
            granted_at TEXT NOT NULL,
            expires_at TEXT,
            last_used_at TEXT,
            drift_flag INTEGER NOT NULL,
            drift_reason TEXT
        )""",
    "connector_sync_logs": """
        CREATE TABLE IF NOT EXISTS connector_sync_logs (
            id TEXT PRIMARY KEY,
            connector_name TEXT NOT NULL,
            provider TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            http_status INTEGER NOT NULL,
            sync_status TEXT NOT NULL,
            records_expected INTEGER NOT NULL,
            records_received INTEGER NOT NULL,
            error_code TEXT,
            error_message TEXT,
            payload TEXT NOT NULL,
            tenant_id TEXT NOT NULL,
            observed_at TEXT NOT NULL
        )""",
    "jit_access_requests": """
        CREATE TABLE IF NOT EXISTS jit_access_requests (
            id TEXT PRIMARY KEY,
            identity_id TEXT NOT NULL REFERENCES identities(id),
            requester_name TEXT NOT NULL,
            requester_email TEXT NOT NULL,
            principal_type TEXT NOT NULL,
            provider TEXT NOT NULL,
            target_resource TEXT NOT NULL,
            requested_scope TEXT NOT NULL,
            duration_hours DOUBLE PRECISION NOT NULL,
            justification TEXT NOT NULL,
            ticket_ref TEXT,
            tenant_id TEXT,
            token_tenant_id TEXT,
            evidence_expired INTEGER NOT NULL,
            approver_email TEXT,
            policy_decision TEXT NOT NULL,
            policy_reasons TEXT NOT NULL,
            blocked_rules TEXT NOT NULL,
            recommended_scope TEXT NOT NULL,
            risk_score INTEGER NOT NULL,
            block_confidence DOUBLE PRECISION NOT NULL,
            human_status TEXT NOT NULL,
            decided_by TEXT,
            decision_note TEXT,
            approved_duration_hours DOUBLE PRECISION,
            decided_at TEXT,
            expires_at TEXT,
            receipt_hash TEXT,
            created_at TEXT NOT NULL
        )""",
    "sod_policy_rules": """
        CREATE TABLE IF NOT EXISTS sod_policy_rules (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            severity TEXT NOT NULL,
            framework_ref TEXT NOT NULL,
            decision_code TEXT NOT NULL,
            description TEXT NOT NULL,
            parameters TEXT NOT NULL
        )""",
    "framework_controls": """
        CREATE TABLE IF NOT EXISTS framework_controls (
            control_id TEXT PRIMARY KEY,
            oscal_id TEXT NOT NULL,
            catalog TEXT NOT NULL,
            title TEXT NOT NULL,
            family TEXT NOT NULL,
            description TEXT NOT NULL,
            drata_check TEXT NOT NULL,
            ccm_sql_check TEXT NOT NULL,
            evidence_source TEXT NOT NULL,
            evidence_collected_at TEXT NOT NULL,
            max_freshness_days INTEGER NOT NULL,
            sort_order INTEGER NOT NULL
        )""",
    "control_crosswalk": """
        CREATE TABLE IF NOT EXISTS control_crosswalk (
            id TEXT PRIMARY KEY,
            control_id TEXT NOT NULL REFERENCES framework_controls(control_id),
            framework TEXT NOT NULL,
            mapped_ref TEXT NOT NULL,
            rationale TEXT NOT NULL
        )""",
    "evidence_bundles": """
        CREATE TABLE IF NOT EXISTS evidence_bundles (
            id TEXT PRIMARY KEY,
            profile_id TEXT NOT NULL,
            generated_at TEXT NOT NULL,
            schema_version TEXT NOT NULL,
            questionnaire_claim_status TEXT NOT NULL,
            blocked_control_ids TEXT NOT NULL,
            controls_included INTEGER NOT NULL,
            bundle_sha256 TEXT NOT NULL,
            signature TEXT NOT NULL,
            json_bundle TEXT NOT NULL,
            markdown_report TEXT NOT NULL,
            receipt_hash TEXT
        )""",
    "audit_receipts": """
        CREATE TABLE IF NOT EXISTS audit_receipts (
            seq INTEGER PRIMARY KEY,
            event_type TEXT NOT NULL,
            actor TEXT NOT NULL,
            target_id TEXT,
            payload TEXT NOT NULL,
            payload_sha256 TEXT NOT NULL,
            prev_hash TEXT NOT NULL,
            receipt_hash TEXT NOT NULL UNIQUE,
            created_at TEXT NOT NULL
        )""",
}

INDEXES: tuple[str, ...] = (
    "CREATE INDEX IF NOT EXISTS idx_entitlements_identity ON entitlements(identity_id)",
    "CREATE INDEX IF NOT EXISTS idx_jit_identity ON jit_access_requests(identity_id)",
    "CREATE INDEX IF NOT EXISTS idx_crosswalk_control ON control_crosswalk(control_id)",
)


def _sqlite_path(url: str) -> str:
    # sqlite:///./relative.db -> ./relative.db ; sqlite:////abs/path.db -> /abs/path.db
    path = url[len("sqlite:///"):]
    return path or ":memory:"


class Database:
    """Thread-safe single-connection database handle shared by the API process."""

    def __init__(self, url: str | None = None):
        self.url = url or DEFAULT_DATABASE_URL
        self._lock = threading.RLock()
        self._depth = 0
        if self.url.startswith(("postgresql://", "postgres://")):
            try:
                import psycopg  # type: ignore[import-not-found]
                from psycopg.rows import dict_row  # type: ignore[import-not-found]
            except ImportError as exc:  # pragma: no cover - depends on optional driver
                raise RuntimeError(
                    "DATABASE_URL points at PostgreSQL but psycopg is not installed. "
                    "Run: pip install 'psycopg[binary]'"
                ) from exc
            self.dialect = "postgresql"
            self._conn = psycopg.connect(self.url, row_factory=dict_row, autocommit=False)
        elif self.url.startswith("sqlite:///"):
            self.dialect = "sqlite"
            self._conn = sqlite3.connect(_sqlite_path(self.url), check_same_thread=False)
            self._conn.row_factory = sqlite3.Row
        else:
            raise ValueError(f"Unsupported DATABASE_URL scheme: {self.url.split(':', 1)[0]}")

    # ------------------------------------------------------------------ helpers
    def _prepare(self, sql: str, params: Sequence[Any] | None) -> tuple[str, Sequence[Any] | None]:
        if self.dialect == "postgresql" and params:
            sql = sql.replace("%", "%%").replace("?", "%s")
        return sql, (tuple(params) if params else None)

    def _cursor_execute(self, sql: str, params: Sequence[Any] | None = None):
        sql, prepared = self._prepare(sql, params)
        cur = self._conn.cursor()
        if prepared is None:
            cur.execute(sql)
        else:
            cur.execute(sql, prepared)
        return cur

    @staticmethod
    def _row_to_dict(row: Any) -> dict[str, Any]:
        if isinstance(row, dict):
            return dict(row)
        return {key: row[key] for key in row.keys()}

    # --------------------------------------------------------------- public API
    @contextmanager
    def transaction(self) -> Iterator["Database"]:
        with self._lock:
            self._depth += 1
            try:
                yield self
            except BaseException:
                self._depth -= 1
                if self._depth == 0:
                    self._conn.rollback()
                raise
            else:
                self._depth -= 1
                if self._depth == 0:
                    self._conn.commit()

    def execute(self, sql: str, params: Sequence[Any] | None = None) -> None:
        with self.transaction():
            self._cursor_execute(sql, params).close()

    def executemany(self, sql: str, rows: Sequence[Sequence[Any]]) -> None:
        with self.transaction():
            for row in rows:
                self._cursor_execute(sql, row).close()

    def query(self, sql: str, params: Sequence[Any] | None = None) -> list[dict[str, Any]]:
        with self._lock:
            try:
                cur = self._cursor_execute(sql, params)
            except Exception:
                if self._depth == 0:
                    self._conn.rollback()
                raise
            try:
                rows = [self._row_to_dict(r) for r in cur.fetchall()]
            finally:
                cur.close()
            if self._depth == 0 and self.dialect == "postgresql":
                # Close the implicit read transaction so readers never pin stale snapshots.
                self._conn.commit()
            return rows

    def query_one(self, sql: str, params: Sequence[Any] | None = None) -> dict[str, Any] | None:
        rows = self.query(sql, params)
        return rows[0] if rows else None

    def scalar(self, sql: str, params: Sequence[Any] | None = None) -> Any:
        row = self.query_one(sql, params)
        if not row:
            return None
        return next(iter(row.values()))

    def insert(self, table: str, record: dict[str, Any]) -> None:
        cols = list(record.keys())
        placeholders = ", ".join("?" for _ in cols)
        self.execute(
            f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({placeholders})",
            [record[c] for c in cols],
        )

    def insert_many(self, table: str, records: Sequence[dict[str, Any]]) -> None:
        if not records:
            return
        cols = list(records[0].keys())
        placeholders = ", ".join("?" for _ in cols)
        sql = f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({placeholders})"
        self.executemany(sql, [[r[c] for c in cols] for r in records])

    # ------------------------------------------------------------------- schema
    def create_schema(self) -> None:
        with self.transaction():
            for table in TABLE_ORDER:
                self._cursor_execute(SCHEMA[table]).close()
            for ddl in INDEXES:
                self._cursor_execute(ddl).close()

    def drop_schema(self) -> None:
        with self.transaction():
            for table in reversed(TABLE_ORDER):
                self._cursor_execute(f"DROP TABLE IF EXISTS {table}").close()

    def table_exists(self, table: str) -> bool:
        if self.dialect == "sqlite":
            return bool(self.query_one("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [table]))
        return bool(
            self.query_one(
                "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = ?",
                [table],
            )
        )

    def count(self, table: str) -> int:
        if table not in SCHEMA:
            raise ValueError(f"unknown table {table}")
        return int(self.scalar(f"SELECT COUNT(*) AS n FROM {table}") or 0)

    def close(self) -> None:
        with self._lock:
            self._conn.close()


def connect(url: str | None = None) -> Database:
    return Database(url)
