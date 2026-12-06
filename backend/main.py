"""Local-first personal budget dashboard."""

from __future__ import annotations

import csv
import io
import json
import mimetypes
import os
import re
import sqlite3
import sys
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, cast
from urllib.parse import parse_qs, urlsplit

ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1])).resolve()
DB_PATH = Path(os.environ.get("BUDGET_DB", str(ROOT / "budget.sqlite3")))
LEGACY_DB_PATH = os.environ.get("BUDGET_LEGACY_DB")
CATEGORIES = ["Uncategorised"]


def connect() -> sqlite3.Connection:
    """Open a connection to the local transaction database."""
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    return db


def migrate_legacy_database() -> None:
    """Snapshot the previous local database into Electron's user data folder."""
    if DB_PATH.exists() or not LEGACY_DB_PATH:
        return
    legacy_path = Path(LEGACY_DB_PATH)
    if not legacy_path.is_file() or legacy_path.resolve() == DB_PATH.resolve():
        return
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(legacy_path) as source, sqlite3.connect(DB_PATH) as target:
        source.backup(target)


def init_db() -> None:
    """Create the application tables if they do not exist yet."""
    with connect() as db:
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS transactions (
              id INTEGER PRIMARY KEY, date TEXT NOT NULL, amount REAL NOT NULL,
              description TEXT NOT NULL,
              category TEXT NOT NULL DEFAULT 'Uncategorised',
              excluded_from_budget INTEGER NOT NULL DEFAULT 0,
              UNIQUE(date, amount, description));
            CREATE TABLE IF NOT EXISTS budgets (
              category TEXT PRIMARY KEY, monthly_limit REAL NOT NULL DEFAULT 0);
            CREATE TABLE IF NOT EXISTS merchant_rules (
              merchant TEXT PRIMARY KEY, category TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS exclusion_rules (
              id INTEGER PRIMARY KEY, pattern TEXT NOT NULL UNIQUE);
            CREATE TABLE IF NOT EXISTS categories (
              name TEXT PRIMARY KEY, parent TEXT,
              is_active INTEGER NOT NULL DEFAULT 1);
            """
        )
        columns = {
            row["name"] for row in db.execute("PRAGMA table_info(transactions)")
        }
        if "excluded_from_budget" not in columns:
            db.execute(
                """ALTER TABLE transactions ADD COLUMN excluded_from_budget
                   INTEGER NOT NULL DEFAULT 0"""
            )
        category_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(categories)")
        }
        if "is_active" not in category_columns:
            db.execute(
                """ALTER TABLE categories ADD COLUMN is_active
                   INTEGER NOT NULL DEFAULT 1"""
            )
        category_names = set(CATEGORIES)
        for query in (
            "SELECT DISTINCT category FROM transactions",
            "SELECT category FROM budgets",
            "SELECT category FROM merchant_rules",
        ):
            category_names.update(row[0] for row in db.execute(query))
        db.executemany(
            "INSERT OR IGNORE INTO categories (name) VALUES (?)",
            [(name,) for name in category_names],
        )
        db.execute("UPDATE categories SET is_active = 0 WHERE name = 'Income'")


def merchant_key(description: str) -> str:
    """Normalize a statement description to a reusable merchant key."""
    text = description.upper().strip()
    for prefix in ("PURCH ", "CARD ", "POS "):
        if text.startswith(prefix):
            text = text[len(prefix) :]
    text = re.sub(r"\s+\d{4,}[*\d-]*.*$", "", text)
    return " ".join(text.split())[:80]


def apply_merchant_rule(db: sqlite3.Connection, merchant: str, category: str) -> int:
    """Apply a learned merchant category to every matching stored transaction."""
    matching_ids = [
        row["id"]
        for row in db.execute("SELECT id, description FROM transactions")
        if merchant_key(row["description"]) == merchant
    ]
    db.executemany(
        "UPDATE transactions SET category = ? WHERE id = ?",
        [(category, transaction_id) for transaction_id in matching_ids],
    )
    return len(matching_ids)


def categorize(description: str, rules: dict[str, str]) -> str:
    """Return the learned merchant rule category, or Uncategorised if none matches."""
    return rules.get(merchant_key(description), "Uncategorised")


def import_csv(content: str) -> dict[str, int]:
    """Import statement transactions and skip date/amount/description duplicates."""
    reader = csv.reader(io.StringIO(content.lstrip("\ufeff")))
    header: list[str] | None = None
    rows: list[tuple[str, float, str]] = []
    for row in reader:
        normalized = [cell.strip().lower() for cell in row]
        has_required_columns = all(
            column in normalized for column in ("date", "amount", "description")
        )
        if has_required_columns:
            header = normalized
            continue
        if not header or len(row) < len(header):
            continue
        data = dict(zip(header, [cell.strip() for cell in row]))
        try:
            parsed_date = date.fromisoformat(data["date"].replace("/", "-"))
            transaction_date = parsed_date.isoformat()
            amount = round(float(data["amount"].replace(",", "")), 2)
            description = data["description"].strip()
            if description and amount < 0:
                rows.append((transaction_date, amount, description))
        except (ValueError, KeyError):
            continue
    if not header:
        raise ValueError(
            "Could not find a Date, Amount and Description header in this CSV."
        )

    inserted = 0
    with connect() as db:
        rules = {
            row["merchant"]: row["category"]
            for row in db.execute("SELECT merchant, category FROM merchant_rules")
        }
        exclusion_patterns = [
            row["pattern"]
            for row in db.execute("SELECT pattern FROM exclusion_rules")
        ]
        for transaction_date, amount, description in rows:
            category = categorize(description, rules)
            excluded = int(
                any(
                    pattern.casefold() in description.casefold()
                    for pattern in exclusion_patterns
                )
            )
            cursor = db.execute(
                """INSERT OR IGNORE INTO transactions
                   (date, amount, description, category, excluded_from_budget)
                   VALUES (?, ?, ?, ?, ?)""",
                (transaction_date, amount, description, category, excluded),
            )
            inserted += cursor.rowcount
    return {"inserted": inserted, "duplicates": len(rows) - inserted, "read": len(rows)}


def payload() -> dict[str, Any]:
    """Return transactions, budgets and available category names."""
    with connect() as db:
        transactions = [
            dict(row)
            for row in db.execute(
                """SELECT * FROM transactions WHERE amount < 0
                   ORDER BY date DESC, id DESC"""
            )
        ]
        budgets = {
            row["category"]: row["monthly_limit"]
            for row in db.execute("SELECT * FROM budgets")
        }
        category_rows = [
            dict(row)
            for row in db.execute(
                "SELECT name, parent FROM categories WHERE is_active = 1"
            )
        ]
        exclusion_rules = [
            dict(row)
            for row in db.execute(
                "SELECT id, pattern FROM exclusion_rules ORDER BY pattern"
            )
        ]
        merchant_rules = [
            dict(row)
            for row in db.execute(
                "SELECT merchant, category FROM merchant_rules ORDER BY merchant"
            )
        ]
    categories = [row["name"] for row in category_rows]
    category_parents = {
        row["name"]: row["parent"] for row in category_rows if row["parent"]
    }
    return {
        "transactions": transactions,
        "budgets": budgets,
        "categories": categories,
        "category_parents": category_parents,
        "exclusion_rules": exclusion_rules,
        "merchant_rules": merchant_rules,
    }


class Handler(BaseHTTPRequestHandler):
    """Serve the local UI and its JSON API."""

    def log_message(self, *_args: Any) -> None:
        pass

    def send_json(self, data: dict[str, Any], status: int = 200) -> None:
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        request = urlsplit(self.path)
        if request.path == "/api/category-transactions":
            params = parse_qs(request.query)
            category = str((params.get("category") or [""])[0])
            try:
                page = max(0, int((params.get("page") or ["0"])[0]))
            except ValueError:
                self.send_json({"error": "Page must be a number"}, 400)
                return
            page_size = 5
            with connect() as db:
                tree = """WITH RECURSIVE descendants(name) AS (
                    SELECT name FROM categories WHERE name = ? AND is_active = 1
                    UNION ALL
                    SELECT child.name FROM categories child
                    JOIN descendants parent ON child.parent = parent.name
                    WHERE child.is_active = 1
                )"""
                total = db.execute(
                    f"""{tree} SELECT COUNT(*) FROM transactions
                        WHERE amount < 0
                          AND category IN (SELECT name FROM descendants)""",
                    (category,),
                ).fetchone()[0]
                transactions = [
                    dict(row)
                    for row in db.execute(
                        f"""{tree} SELECT * FROM transactions
                            WHERE amount < 0
                              AND category IN (SELECT name FROM descendants)
                            ORDER BY date DESC, id DESC LIMIT ? OFFSET ?""",
                        (category, page_size, page * page_size),
                    )
                ]
            self.send_json(
                {
                    "transactions": transactions,
                    "total": total,
                    "page": page,
                    "page_size": page_size,
                }
            )
            return
        if request.path == "/api" or request.path.startswith("/api/"):
            self.send_json(payload())
            return
        relative_path = request.path.lstrip("/")
        relative_file = relative_path or "renderer/index.html"
        path = ROOT / relative_file
        if not path.is_file():
            path = ROOT / "frontend" / relative_file
        resolved_path = path.resolve()
        if not path.is_file() or not resolved_path.is_relative_to(ROOT):
            self.send_error(404)
            return
        data = path.read_bytes()
        self.send_response(200)
        content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if content_type.startswith("text/"):
            content_type += "; charset=utf-8"
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self) -> None:
        try:
            raw_body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            body = cast(dict[str, Any], json.loads(raw_body))
            if self.path == "/api/import":
                self.send_json(import_csv(body["csv"]))
                return
            if self.path == "/api/transaction/category":
                with connect() as db:
                    row = db.execute(
                        "SELECT description FROM transactions WHERE id = ?",
                        (body["id"],),
                    ).fetchone()
                    if not row:
                        self.send_json({"error": "Transaction not found"}, 404)
                        return
                    db.execute(
                        """INSERT INTO categories (name) VALUES (?)
                           ON CONFLICT(name) DO UPDATE SET is_active = 1""",
                        (body["category"],),
                    )
                    db.execute(
                        "UPDATE transactions SET category = ? WHERE id = ?",
                        (body["category"], body["id"]),
                    )
                    db.execute(
                        "INSERT OR REPLACE INTO merchant_rules VALUES (?, ?)",
                        (merchant_key(row["description"]), body["category"]),
                    )
                    apply_merchant_rule(
                        db, merchant_key(row["description"]), body["category"]
                    )
                self.send_json({"ok": True})
                return
            if self.path == "/api/category":
                name = str(body.get("name", "")).strip()
                parent = str(body.get("parent") or "").strip() or None
                if not name:
                    self.send_json({"error": "Category name cannot be empty"}, 400)
                    return
                with connect() as db:
                    if parent == name:
                        self.send_json(
                            {"error": "A category cannot be its own parent"}, 400
                        )
                        return
                    if parent:
                        parent_row = db.execute(
                            """SELECT name FROM categories
                               WHERE name = ? AND is_active = 1""",
                            (parent,),
                        ).fetchone()
                        if not parent_row:
                            self.send_json({"error": "Parent category not found"}, 400)
                            return
                        ancestor: str | None = parent
                        while ancestor:
                            if ancestor == name:
                                self.send_json(
                                    {"error": "This would create a category loop"}, 400
                                )
                                return
                            ancestor_row = db.execute(
                                "SELECT parent FROM categories WHERE name = ?",
                                (ancestor,),
                            ).fetchone()
                            ancestor = ancestor_row["parent"] if ancestor_row else None
                    db.execute(
                        """INSERT INTO categories (name, parent) VALUES (?, ?)
                           ON CONFLICT(name) DO UPDATE SET
                             parent = excluded.parent, is_active = 1""",
                        (name, parent),
                    )
                self.send_json({"ok": True})
                return
            if self.path == "/api/transaction/exclusion":
                with connect() as db:
                    cursor = db.execute(
                        """UPDATE transactions SET excluded_from_budget = ?
                           WHERE id = ?""",
                        (int(bool(body["excluded"])), body["id"]),
                    )
                    if cursor.rowcount == 0:
                        self.send_json({"error": "Transaction not found"}, 404)
                        return
                self.send_json({"ok": True})
                return
            if self.path == "/api/exclusion-rule":
                pattern = str(body.get("pattern", "")).strip()
                if not pattern:
                    self.send_json(
                        {
                            "error": "Enter text to match in transaction descriptions"
                        },
                        400,
                    )
                    return
                with connect() as db:
                    db.execute(
                        "INSERT OR IGNORE INTO exclusion_rules (pattern) VALUES (?)",
                        (pattern,),
                    )
                    affected = db.execute(
                        """UPDATE transactions SET excluded_from_budget = 1
                           WHERE instr(lower(description), lower(?)) > 0""",
                        (pattern,),
                    ).rowcount
                    rule = db.execute(
                        "SELECT id, pattern FROM exclusion_rules WHERE pattern = ?",
                        (pattern,),
                    ).fetchone()
                self.send_json({"ok": True, "rule": dict(rule), "affected": affected})
                return
            if self.path == "/api/merchant-rule":
                merchant = merchant_key(str(body.get("merchant", "")).strip())
                category = str(body.get("category", "")).strip()
                if not merchant:
                    self.send_json(
                        {"error": "Enter a merchant or statement description"}, 400
                    )
                    return
                with connect() as db:
                    category_row = db.execute(
                        "SELECT name FROM categories WHERE name = ? AND is_active = 1",
                        (category,),
                    ).fetchone()
                    if not category_row:
                        self.send_json({"error": "Category not found"}, 404)
                        return
                    db.execute(
                        """INSERT OR REPLACE INTO merchant_rules (merchant, category)
                           VALUES (?, ?)""",
                        (merchant, category),
                    )
                    affected = apply_merchant_rule(db, merchant, category)
                self.send_json({"ok": True, "merchant": merchant, "affected": affected})
                return
            if self.path == "/api/budget":
                with connect() as db:
                    db.execute(
                        "INSERT OR REPLACE INTO budgets VALUES (?, ?)",
                        (body["category"], max(0, float(body["amount"]))),
                    )
                self.send_json({"ok": True})
                return
            self.send_json({"error": "Not found"}, 404)
        except Exception as exc:
            self.send_json({"error": str(exc)}, 400)

    def do_DELETE(self) -> None:
        """Remove a category or budget while preserving dependent transactions."""
        try:
            raw_body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            body = cast(dict[str, Any], json.loads(raw_body))
            if self.path == "/api/reset":
                with connect() as db:
                    db.execute("DELETE FROM transactions")
                    db.execute("DELETE FROM budgets")
                    db.execute("DELETE FROM merchant_rules")
                    db.execute("DELETE FROM exclusion_rules")
                    db.execute("DELETE FROM categories")
                    db.executemany(
                        "INSERT INTO categories (name) VALUES (?)",
                        [(category,) for category in CATEGORIES],
                    )
                self.send_json({"ok": True})
                return
            if self.path == "/api/exclusion-rule":
                with connect() as db:
                    cursor = db.execute(
                        "DELETE FROM exclusion_rules WHERE id = ?", (body["id"],)
                    )
                    if cursor.rowcount == 0:
                        self.send_json({"error": "Exclusion rule not found"}, 404)
                        return
                self.send_json({"ok": True})
                return
            if self.path == "/api/merchant-rule":
                with connect() as db:
                    cursor = db.execute(
                        "DELETE FROM merchant_rules WHERE merchant = ?",
                        (body["merchant"],),
                    )
                    if cursor.rowcount == 0:
                        self.send_json({"error": "Categorization rule not found"}, 404)
                        return
                self.send_json({"ok": True})
                return
            if self.path == "/api/category":
                name = str(body.get("name", "")).strip()
                if name == "Uncategorised":
                    self.send_json(
                        {
                            "error": "Uncategorised is required as a fallback category"
                        },
                        400,
                    )
                    return
                with connect() as db:
                    category = db.execute(
                        """SELECT parent FROM categories
                           WHERE name = ? AND is_active = 1""",
                        (name,),
                    ).fetchone()
                    if not category:
                        self.send_json({"error": "Category not found"}, 404)
                        return
                    fallback = category["parent"] or "Uncategorised"
                    db.execute(
                        """INSERT INTO categories (name) VALUES (?)
                           ON CONFLICT(name) DO UPDATE SET is_active = 1""",
                        (fallback,),
                    )
                    children = db.execute(
                        """UPDATE categories SET parent = ?
                           WHERE parent = ? AND is_active = 1""",
                        (category["parent"], name),
                    ).rowcount
                    transactions = db.execute(
                        "UPDATE transactions SET category = ? WHERE category = ?",
                        (fallback, name),
                    ).rowcount
                    db.execute(
                        "UPDATE merchant_rules SET category = ? WHERE category = ?",
                        (fallback, name),
                    )
                    db.execute("DELETE FROM budgets WHERE category = ?", (name,))
                    db.execute(
                        """UPDATE categories SET parent = NULL, is_active = 0
                           WHERE name = ?""",
                        (name,),
                    )
                self.send_json(
                    {
                        "ok": True,
                        "fallback": fallback,
                        "transactions_reassigned": transactions,
                        "children_reparented": children,
                    }
                )
                return
            if self.path != "/api/budget":
                self.send_json({"error": "Not found"}, 404)
                return
            with connect() as db:
                db.execute(
                    "DELETE FROM budgets WHERE category = ?", (body["category"],)
                )
            self.send_json({"ok": True})
        except Exception as exc:
            self.send_json({"error": str(exc)}, 400)


def main() -> None:
    """Initialize the local database and serve the Electron renderer and API."""
    migrate_legacy_database()
    init_db()
    port = int(os.environ.get("BUDGET_PORT", "0"))
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    actual_port = server.server_address[1]
    print(f"READY {actual_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
