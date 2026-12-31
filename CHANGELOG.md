# Changelog

All notable changes to Ladderline are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and versioning follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- People are identified by their folder name (their ID). `track` prints the ID, and `--id` picks one by hand, e.g. `track "Priya" --id priya-mobile` for a second person called Priya.
- Every command that takes a person accepts a name or `id:<id>`. If a name matches more than one person, the command changes nothing, lists each one's name, ID and ladder, and shows how to pick one by ID in that command.
- `ladderline repair` moves the `person.yaml` and notes that 0.1.x left in the workspace root, `ladders/` or `archived/` into a folder of their own. It shows each note's date and first line, warns that they may be about different people, lets you choose which to move, and never overwrites. Notes left there without a `person.yaml` can be given to people you already track: name a person, choose their notes, and repeat until none are left or you stop. Other commands only point to `repair`, until nothing is left to move.
- Warnings for notes Ladderline can't use (missing or broken frontmatter, a missing or invalid date, or an unknown tag, with "Did you mean"), naming the file, in `case`, `notag list` and the dashboard. A broken `person.yaml` or a missing or broken ladder gives a warning for that person only; `case --all`, `notag list` and `export` name each broken `person.yaml` and its problem.
- Naming a person whose `person.yaml` is broken, or their ID, says the file is broken and what's wrong, instead of "isn't tracked yet". `track` doesn't start a second person with that name unless you add `--id`.

### Changed
- New IDs keep letters, marks and digits from any script, so "प्रिया" and "அருண்" can be tracked. IDs are at most 60 characters, cut without separating a letter from its marks. Windows device names (`con`, `nul`, `aux`, `prn`, `com1`–`com9`, `lpt1`–`lpt9`) are refused, as well as empty IDs, `ladders` and `archived`. Existing folders are never renamed, so workspaces from 0.1.x work unchanged.
- People are found by reading the folders and each `person.yaml`, never by rebuilding the ID from the name. IDs are compared in NFC and ignoring case.
- Tracking a name that is already tracked is refused, with a hint to add `--id`. Different names that give the same ID get `-2`, `-3`, and so on. An archived person's ID is never reused; the new person gets the next free number and is told why.
- Name matching ignores case, spacing and punctuation in any script, so "Dr Smith" finds "Dr. Smith" and O'Brien works with either apostrophe. An exact name match wins over a loose one. Only active people are matched, except by `untrack --purge`.
- `track` refuses a name starting with `id:`, which would be read as an ID.
- An unknown person is an error in every command, including `notag list` and `export --person`.
- `untrack --purge` first shows the person's name, ID and number of notes. If another person has the same name, you must type the ID to confirm.
- `untrack` archives as `<id>-2` (and so on) when `archived/` already has that ID, instead of failing or overwriting.
- Notes the dashboard can't use still appear in its Notes tab, marked with the problem and file name, and a warning banner lists all problems.
- The dashboard and its API use IDs: `/api/people` returns `id` (was `slug`) plus a `label`, and `/api/people/:id/overview` and `/api/notes?person=` take an ID. When two people share a name, the dashboard shows "Name (id)".
- Case files are named after the person's ID.

### Fixed
- Notes, `person.yaml` and `cycles.yaml` saved with Windows line endings or a byte-order mark are read correctly. Before, a note with CRLF line endings broke the whole note listing.
- One bad note, `person.yaml` or ladder no longer breaks the case, `notag list`, the Team grid, insights or the dashboard for everyone else.
- "Today" is the computer's local date, not the UTC date, for a note's default date, the demo workspace, staleness and the nudge.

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