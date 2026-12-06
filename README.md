# Moneta

<p align="center">
  <img src="frontend/assets/moneta.png" width="88" alt="Moneta app icon" />
</p>

<h3 align="center">A calmer way to understand your spending.</h3>

<p align="center">
  A private, local-first budget app for importing bank statements, organizing spending, and planning each month.
</p>

<p align="center">
  <a href="https://github.com/jmanwillz/moneta/releases/latest"><strong>Download Moneta</strong></a>
  &nbsp; · &nbsp;
  <a href="https://jmanwillz.github.io/moneta/">Visit the landing page</a>
</p>

<p align="center">
  <a href="https://github.com/jmanwillz/moneta/actions/workflows/formatting.yml"><img src="https://github.com/jmanwillz/moneta/actions/workflows/formatting.yml/badge.svg" alt="Formatting workflow" /></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-8da765?style=flat" alt="Available for macOS, Windows, and Linux" />
  <img src="https://img.shields.io/badge/Local--first-Your%20data%20stays%20yours-354438" alt="Local-first, your data stays yours" />
</p>

## A look inside

The previews below use synthetic demo data.

<p align="center">
  <img src="docs/images/overview.svg" width="100%" alt="Moneta overview with monthly totals, spending chart, category breakdown, and budgets" />
</p>

<p align="center">
  <img src="docs/images/transactions.svg" width="100%" alt="Moneta transaction list with categories, dates, and amounts" />
</p>

<p align="center">
  <img src="docs/images/analysis.svg" width="100%" alt="Moneta spending analysis with monthly trends and category comparisons" />
</p>

## Make money easier to follow

- **Import a statement:** Bring in bank CSV files. Moneta finds the transaction headings and skips duplicates.
- **Organize transactions:** Set categories, arrange them into parent and child groups, and filter or sort your list.
- **Teach it your habits:** Merchant rules remember your category choices for future imports.
- **Plan a month:** Set category budgets, track daily spending, and move between months.
- **Understand the bigger picture:** Compare spending over time and see which categories take the most room.

## Your data stays on your device

Moneta stores transactions, categories, merchant rules, and budgets in a local SQLite database on your computer. It does not connect to your bank or sync your financial data to a cloud service. Imported CSV data is processed by the app on your device.

## Download

Download the latest release for macOS Apple silicon, macOS Intel, Windows, or Linux from [GitHub Releases](https://github.com/jmanwillz/moneta/releases/latest). Moneta is free and open source.

## Run from source

Moneta is built with Electron and a Python backend. To run it from a source checkout, follow the [development guide](docs/README.md).

## Releases

Pushing a version tag such as `v1.0.0` builds downloadable ZIP packages for macOS Apple silicon, macOS Intel, Windows, and Linux, then publishes them as a GitHub Release. The landing page in `site/` deploys to GitHub Pages when it changes on `main`.
