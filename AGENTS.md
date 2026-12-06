# Repository guidance

- Use the versions pinned in `.mise.toml`; run project tools with `mise exec --`.
- `backend/` contains the Python API and SQLite logic. `frontend/` contains the Electron shell, renderer, assets, and vendored libraries.
- Run the desktop app with `mise exec -- npm start`.
- Before finishing, run `mise exec -- npm run format:check`. For Python changes, also run `mise exec -- uv run --locked pre-commit run --all-files`.
- Do not use em dash punctuation in repository content.
- Keep bank CSV files and local SQLite databases out of commits.
