# Development guide

This guide covers the local toolchain, Electron app, Python backend, renderer, packaging, and code checks.

## Toolchain

The project pins Node.js, Python, and uv in the root `.mise.toml`. Use mise for those executable versions and uv for the Python virtual environment and dependencies. The backend is configured to use the mise-managed Python and does not download a separate interpreter.

Install the project tools and dependencies from the repository root:

```sh
mise install node python uv
mise exec -- uv sync --locked
mise exec -- npm ci
```

Use `mise exec --` for project commands so they use the pinned versions even if another Node or Python version is active in your shell.

## Run the desktop app

```sh
mise exec -- npm start
```

Electron Forge starts the Electron main process. The main process launches the Python backend with `uv run`, waits for its dynamically assigned loopback port, and opens the Moneta window. Closing the app also stops the backend process tree.

The backend database is stored in Electron's user data directory. On first launch, Moneta migrates an existing `moneta-budget` profile, or snapshots the project `budget.sqlite3` if no old profile exists.

## Demo data

To repopulate the desktop app with repeatable sample expenses while developing, run:

```sh
mise exec -- uv run python backend/scripts/seed_demo_data.py
```

The script replaces its own `DEMO` transactions and rules while preserving imported data. Use
**Categories → Reset all data** to clear the app database and restore the default categories.

## Components

- **Backend (`backend/`):** `main.py` initializes SQLite, imports and deduplicates CSV transactions, applies category suggestions, and serves the local API plus renderer assets on `127.0.0.1`. `scripts/build_backend.py` builds its packaged executable.
- **Frontend (`frontend/`):** `electron/` contains the Electron main process, `renderer/` contains the dashboard page, application logic, themed dialogs, and styles, and `vendor/` holds the local Chart.js bundle. App icons are in `assets/`.
- **Packaging (`forge.config.cjs`):** Electron Forge packages the frontend desktop shell and the PyInstaller backend.

The renderer is served by the local backend in development and in packaged builds. There is no separate renderer dev server.

## Run the backend by itself

For API or backend debugging, start the backend on a known port and use a disposable database:

```sh
mise exec -- env BUDGET_PORT=8765 BUDGET_DB=/tmp/moneta-dev.sqlite3 uv run --locked python backend/main.py
```

The backend prints `READY 8765` when it is listening. Query `http://127.0.0.1:8765/api` with an HTTP client, then stop it with Ctrl+C. Omit `BUDGET_DB` only when you intend to use the ignored `budget.sqlite3` in the repository.

## Build a packaged app

```sh
mise exec -- npm run package
```

The `prepackage` script first builds the standalone Python backend with PyInstaller, then Electron Forge creates the app under `out/`. Build on each target operating system and architecture; the packaged backend is native to the build platform.

## Code checks

Run the formatting check, Python hooks, and dependency audit before committing:

```sh
mise exec -- npm run format:check
mise exec -- uv run --locked pre-commit run --all-files
mise exec -- npm audit --audit-level=high
```

To reformat supported frontend and documentation files, run `mise exec -- npm run format`.

## Data and CSV notes

The importer looks for `Date`, `Amount`, and `Description` headings and ignores rows before those headings. Duplicate transactions are identified by date, amount, and description. Category corrections create local merchant rules for later imports. Avoid committing CSV statements or SQLite databases; the sample `source/` directory and local database files are ignored by git.
