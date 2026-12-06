"""Seed repeatable demo expenses into the Moneta desktop database."""

from __future__ import annotations

import argparse
import os
import random
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def desktop_database_path() -> Path:
    """Return Electron's normal user-data database location for this platform."""
    if sys.platform == "darwin":
        return (
            Path.home()
            / "Library"
            / "Application Support"
            / "Moneta"
            / "budget.sqlite3"
        )
    if sys.platform == "win32":
        app_data_value = os.environ.get("APPDATA")
        app_data = (
            Path(app_data_value)
            if app_data_value
            else Path.home() / "AppData" / "Roaming"
        )
        return app_data / "Moneta" / "budget.sqlite3"
    config_home_value = os.environ.get("XDG_CONFIG_HOME")
    config_home = (
        Path(config_home_value) if config_home_value else Path.home() / ".config"
    )
    return config_home / "Moneta" / "budget.sqlite3"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--database",
        type=Path,
        help=(
            "database file to seed "
            "(defaults to BUDGET_DB or the Electron user database)"
        ),
    )
    args = parser.parse_args()
    configured_database = os.environ.get("BUDGET_DB")
    database = args.database or (
        Path(configured_database) if configured_database else desktop_database_path()
    )
    database = database.expanduser().resolve()
    database.parent.mkdir(parents=True, exist_ok=True)
    os.environ["BUDGET_DB"] = str(database)
    sys.path.insert(0, str(ROOT))

    from backend.main import connect, init_db  # noqa: PLC0415

    init_db()
    rng = random.Random(20261206)
    category_specs = [
        ("Fresh produce", "Groceries", "DEMO MARKET", 35, 700),
        ("Household", "Groceries", "DEMO HOME STORE", 45, 900),
        ("Fuel", "Transport", "DEMO FUEL", 100, 1400),
        ("Ride-hailing", "Transport", "DEMO RIDES", 35, 480),
        ("Cafe", "Dining", "DEMO CAFE", 25, 300),
        ("Restaurants", "Dining", "DEMO DINING", 90, 1250),
        ("Pharmacy", "Health", "DEMO PHARMACY", 35, 900),
        ("Utilities", "Bills", "DEMO UTILITIES", 220, 2400),
        ("Housing", None, "DEMO RENT", 7500, 12500),
        ("Shopping", None, "DEMO SHOP", 100, 2200),
        ("Entertainment", None, "DEMO CINEMA", 50, 650),
        ("Other", None, "DEMO SERVICES", 40, 850),
    ]
    weights = [15, 6, 9, 8, 8, 7, 4, 4, 2, 8, 4, 3]
    today = date.today()
    transactions: list[tuple[str, float, str, str, int]] = []
    serial = 1
    for days_ago in range(364, -1, -1):
        transaction_day = today - timedelta(days=days_ago)
        transaction_count = rng.choices((0, 1, 2, 3), weights=(12, 48, 31, 9))[0]
        for _ in range(transaction_count):
            subcategory, parent, merchant, minimum, maximum = rng.choices(
                category_specs, weights=weights, k=1
            )[0]
            amount = -rng.randrange(minimum, maximum + 1, 5)
            description = f"{merchant} {serial:05d}"
            transactions.append(
                (transaction_day.isoformat(), amount, description, subcategory, 0)
            )
            serial += 1

    with connect() as db:
        db.execute("DELETE FROM transactions WHERE description LIKE 'DEMO %'")
        db.execute("DELETE FROM merchant_rules WHERE merchant LIKE 'DEMO %'")
        db.execute(
            "DELETE FROM exclusion_rules WHERE pattern = 'DEMO INTERNAL TRANSFER'"
        )
        for subcategory, parent, _merchant, _minimum, _maximum in category_specs:
            db.execute(
                """INSERT INTO categories (name, parent, is_active) VALUES (?, ?, 1)
                   ON CONFLICT(name) DO UPDATE SET parent = excluded.parent,
                     is_active = 1""",
                (subcategory, parent),
            )
        db.executemany(
            """INSERT INTO transactions
               (date, amount, description, category, excluded_from_budget)
               VALUES (?, ?, ?, ?, ?)""",
            transactions,
        )
        merchants = {
            (merchant, subcategory)
            for subcategory, _parent, merchant, _minimum, _maximum in category_specs
        }
        db.executemany(
            "INSERT OR REPLACE INTO merchant_rules (merchant, category) VALUES (?, ?)",
            sorted(merchants),
        )
        db.execute(
            "INSERT OR IGNORE INTO exclusion_rules (pattern) VALUES (?)",
            ("DEMO INTERNAL TRANSFER",),
        )
        transfer_rows = []
        for month_offset in range(12):
            month_number = today.year * 12 + today.month - 1 - month_offset
            transfer_year, zero_based_month = divmod(month_number, 12)
            transfer_day = date(transfer_year, zero_based_month + 1, 1)
            transfer_rows.append(
                (
                    transfer_day.isoformat(),
                    -57000.0,
                    f"DEMO INTERNAL TRANSFER {transfer_day:%Y%m}",
                    "Other",
                    1,
                )
            )
        db.executemany(
            """INSERT OR REPLACE INTO transactions
               (date, amount, description, category, excluded_from_budget)
               VALUES (?, ?, ?, ?, ?)""",
            transfer_rows,
        )
        demo_budgets = [
            ("Fresh produce", 3500),
            ("Fuel", 2800),
            ("Restaurants", 2200),
            ("Shopping", 3000),
            ("Utilities", 2500),
        ]
        db.executemany(
            "INSERT OR IGNORE INTO budgets (category, monthly_limit) VALUES (?, ?)",
            demo_budgets,
        )

    total_seeded = len(transactions) + len(transfer_rows)
    print(f"Seeded {total_seeded} demo expenses into {database}")


if __name__ == "__main__":
    main()
