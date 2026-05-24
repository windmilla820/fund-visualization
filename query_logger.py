"""
查询日志记录模块
- SQLite 数据库存储（结构化查询）
- JSON 日志文件（方便直接查看）
"""

import os
import json
import sqlite3
import threading
from datetime import datetime

LOG_DIR = os.path.join(os.path.dirname(__file__), "logs")
DB_PATH = os.path.join(LOG_DIR, "query_log.db")
JSON_LOG_PATH = os.path.join(LOG_DIR, "query_log.jsonl")

_local = threading.local()


def _ensure_dir():
    os.makedirs(LOG_DIR, exist_ok=True)


def _get_conn():
    if not hasattr(_local, "conn") or _local.conn is None:
        _ensure_dir()
        _local.conn = sqlite3.connect(DB_PATH, check_same_thread=False)
        _local.conn.execute("PRAGMA journal_mode=WAL")
    return _local.conn


def init_db():
    """初始化数据库表"""
    _ensure_dir()
    conn = _get_conn()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS api_log (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            ts          TEXT NOT NULL,
            method      TEXT,
            path        TEXT,
            query_args  TEXT,
            api_skill   TEXT,
            fund_code   TEXT,
            status_code INTEGER,
            duration_ms REAL,
            error       TEXT
        );

        CREATE TABLE IF NOT EXISTS user_action_log (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            ts          TEXT NOT NULL,
            action      TEXT NOT NULL,
            detail      TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_api_ts ON api_log(ts);
        CREATE INDEX IF NOT EXISTS idx_api_skill ON api_log(api_skill);
        CREATE INDEX IF NOT EXISTS idx_api_fund ON api_log(fund_code);
        CREATE INDEX IF NOT EXISTS idx_action_ts ON user_action_log(ts);
        CREATE INDEX IF NOT EXISTS idx_action_type ON user_action_log(action);
    """)
    conn.commit()


def _write_jsonl(record: dict):
    """追加一行 JSON 到日志文件"""
    _ensure_dir()
    with open(JSON_LOG_PATH, "a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")


def log_api_call(
    method: str,
    path: str,
    query_args: dict,
    api_skill: str = None,
    fund_code: str = None,
    status_code: int = 200,
    duration_ms: float = 0,
    error: str = None,
):
    """记录一次后端 API 调用"""
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
    try:
        conn = _get_conn()
        conn.execute(
            """INSERT INTO api_log
               (ts, method, path, query_args, api_skill, fund_code, status_code, duration_ms, error)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                ts, method, path,
                json.dumps(query_args, ensure_ascii=False),
                api_skill, fund_code, status_code, duration_ms, error,
            ),
        )
        conn.commit()
    except Exception:
        pass

    try:
        _write_jsonl({
            "type": "api_call",
            "ts": ts,
            "method": method,
            "path": path,
            "query_args": query_args,
            "api_skill": api_skill,
            "fund_code": fund_code,
            "status_code": status_code,
            "duration_ms": round(duration_ms, 2),
            "error": error,
        })
    except Exception:
        pass


def log_user_action(action: str, detail: dict = None):
    """记录一次前端用户行为"""
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
    detail_str = json.dumps(detail, ensure_ascii=False) if detail else None
    try:
        conn = _get_conn()
        conn.execute(
            "INSERT INTO user_action_log (ts, action, detail) VALUES (?, ?, ?)",
            (ts, action, detail_str),
        )
        conn.commit()
    except Exception:
        pass

    try:
        _write_jsonl({
            "type": "user_action",
            "ts": ts,
            "action": action,
            "detail": detail,
        })
    except Exception:
        pass
