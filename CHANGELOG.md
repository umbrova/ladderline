# Changelog

All notable changes to Ladderline are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and versioning follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.2] - 2026-12-30

### Fixed
- `track` refuses a name whose ID would be empty (for example a name written only in a non-Latin script, like "प्रिया") or would be `ladders` or `archived`. Before, such a person's `person.yaml` was written to the workspace root, and `untrack --purge` then deleted the whole workspace. Existing IDs are unchanged.
- `untrack` (archive and `--purge`) now refuses any folder that isn't one person's folder directly inside the workspace or directly inside `archived/`, even if a bad ID got through some other way.
- `note --date` accepts only a real `YYYY-MM-DD` date. Before, any text was accepted, so `2026-02-30` was saved and a date like `../../../x` wrote a file outside the workspace. `cycle add --start` and `--end` are checked the same way.
- `note-delete --filename` accepts only the name of a `.md` note directly inside the person's folder. Before, a name containing `..` could delete files outside it.
- The dashboard escapes all workspace text (names, notes, tags, file names, cycles, errors), including inside attributes. Before, a note containing HTML, such as `<img src=x onerror=alert(1)>`, ran as code in the dashboard. Notes now always show as plain text.
- `case` never overwrites an existing case file. It saves `name-2.docx`, `name-3.docx` and so on instead, gives a `.prompt.txt` the same number as its case, and prints every path it writes.
- `import` refuses a zip with any entry that would land outside its `ladderline/` folder, and writes nothing. Before, merging into a workspace wrote `../` entries outside it, and a fresh import overwrote files next to the workspace.
- `cycle add` refuses a cycle name that isn't a single safe folder name, and `case` refuses one already in `cycles.yaml`. Before, a name like `../../x` made `case` write outside `cases/`.

## [0.1.1] - 2026-12-30

### Fixed
- `dashboard` now listens on `127.0.0.1` only. Before, it listened on every network interface, so other devices on the network could open it. The startup message now prints `http://127.0.0.1:<port>`.

## [0.1.0] - 2026-07-10

### Added
- `init` — create a workspace, with `--demo` seeding a realistic demo person and one deliberate evidence gap
- `ladder add` / `list` / `remove` — manage career ladder files, with a bundled default ladder
- `track` / `untrack` — start tracking a person (report, self, mentee, cross-team, or peer); `untrack` archives by default, `--purge` deletes permanently
- `note` / `note-delete` — log and delete evidence entries, always confirming before deletion
- `cycle add` / `list` / `remove` — define named review periods
- `case` — assemble a case for one person or `--all` tracked people, in docx or markdown, with an optional `--prompt` for LLM handoff
- `notag list` — review evidence not yet mapped to a competency
- `export` / `import` — back up or share a workspace (or a filtered slice of it) as a zip
- `dashboard` — local web UI with Person, Team grid, Notes, Insights, and Docs tabs
- Tier 1 nudges — a one-line staleness reminder before any command's output, and a matching dashboard badge
- Full test suite (99 tests) covering every core module and the dashboard's API

### Design principles
- Never invents or summarizes evidence — everything in a case traces back to a note you actually logged
- Fully local — plain YAML/Markdown files, no server, no database, no telemetry
- Gaps are shown honestly, never smoothed over

[Unreleased]: https://github.com/umbrova/ladderline/compare/v0.1.2...HEAD
[0.1.2]: https://github.com/umbrova/ladderline/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/umbrova/ladderline/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/umbrova/ladderline/releases/tag/v0.1.0