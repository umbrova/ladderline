# Changelog

All notable changes to Ladderline are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and versioning follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.3.0] - 2027-01-01

### Added
- `person.yaml` can have two optional fields: `email` and `about`, one short line like "Designer, Pune". Set them with `track --email` and `track --about`. Existing files work unchanged. Two active people can't have the same email.
- `ladderline edit <person>` changes a name, email or About line. An empty value (`--email=`) clears it. The folder and ID never change.
- The first word or words of a name find a person if only one matches ("Meera" finds "Meera Joshi"), and so does an email. The command says who it matched. `untrack --purge` never accepts part of a name.

### Changed
- Tracking a name that's already taken: a terminal asks for the full name, or for a team, job, city or email if both people have exactly the same name, and makes the ID itself. It checks with you before adding a name that shares no word with the one you started with. A script gets an error with an example. `--id` still works.
- If several people match, a terminal shows a numbered list to pick from. Scripts still get an error that lists them.
- `note-delete` finds the person before it asks you to confirm.
- New look for the dashboard: larger text, stronger contrast, and its own font, which is included in the package. It works in narrow windows and when zoomed in, and the browser refuses to load anything from the internet.
- The dashboard's people, notes and docs links work with the keyboard: Tab to reach them, Enter to open, with a clear outline around the one you're on. Screen readers announce them as buttons and links, and say which one is open.
- On the dashboard, people who share a name are told apart by their About line or email. IDs are shown only if they have neither.
- Plainer words on the dashboard: "Team member", "Skill", "No skill yet" and "Review period". Notes show the skill's name, and gaps in the Team grid say "None". Warnings say "unknown skill", and name the `tag:` line to fix in the file. Commands and files keep their words.

### Security
- An email never appears in a case, a prompt file or a filtered export. A full backup keeps it, and importing a filtered export, even with `--force`, never removes an email you saved.

## [0.2.1] - 2027-01-01

### Security
- `import` never writes through a link that is already in the workspace, even with `--force`. Before, a file from the zip could be written outside the workspace that way. Now the command names the link and stops before writing anything.
- Updated `adm-zip`, `js-yaml`, `body-parser`, `proxy-addr` and `qs` to versions without known security problems.

### Changed
- `import` refuses damaged or misleading zips that it accepted before, such as zips with overlapping files. Zips made by any version of `export` still import.

### Fixed
- `ladder add` with a path that doesn't exist, or that is a folder, says so instead of showing a raw error.
- `ladder list` shows only real ladders. A `person.yaml` that 0.1.x left in `ladders/` is no longer shown, and can't be picked with `track --ladder` or deleted with `ladder remove`. A broken ladder file is shown as a warning that says what's wrong.
- The wiki no longer describes a "staleness index", which doesn't exist.
- The screenshots, and the wiki's dashboard tour, show the starter ladder for any role instead of the old engineering one.
- `CONTRIBUTING.md` says how to update the GitHub wiki after each release.

## [0.2.0] - 2026-12-31

### What changes for you

If you're coming from 0.1.x:

- **Your workspace keeps working.** No folder is renamed and your ladder files aren't touched. Zips made by 0.1.x still import.
- **New workspaces start with different ladders.** `generic-ic-ladder.yaml` is now called `engineering-ladder.yaml`, and there's a new `any-role-ladder.yaml` for any department. If you have scripts that run `init` and then use the old name, change it.
- **Make a new backup.** Exports from 0.1.x left out archived people, people with no notes and ladders nobody used. `export` with no filters now copies every file. It includes archived people, so use `--person` when you share a zip.
- **Cases may include more notes.** A note now counts for every review period its date falls in, even one you added later.
- **Cases are saved beside the `ladderline/` folder,** not in the folder where you run the command. `import` also uses the workspace above the current folder, if there is one.
- **Mistyped options now stop the command.** A review period, `--as` value or `--format` that doesn't exist is an error in `case` and `export`. Before, you could get an empty zip or no cases, with no error.
- **If you see a line about `ladderline repair`,** an old version left some files in the wrong place. Run it to choose where they go.
- **Scripts that read the dashboard's API:** `slug` is now `id`, and `/api/people` returns an object with `people`, `warnings` and `ladderHint`.

### Added
- `any-role-ladder.yaml`, a starter ladder for any department: Delivering results, Good judgement, Working with others, Helping others grow, Ownership. The demo uses it.
- `case` says how many untagged notes from the period it left out, and how to tag them. This is only in the terminal, not in the case.
- `dashboard` says when its port is already in use, and suggests a free one.
- `export` warns when a backup is too big for `import`, and names any link it didn't copy.
- People are identified by their folder name (their ID). `track` prints the ID, and `--id` picks one by hand, e.g. `track "Priya" --id priya-mobile` for a second person called Priya.
- Every command that takes a person accepts a name or `id:<id>`. If a name matches more than one person, the command changes nothing, lists each one's name, ID and ladder, and shows how to pick one by ID in that command.
- `ladderline repair` moves the `person.yaml` and notes that 0.1.x left in the workspace root, `ladders/` or `archived/` into a folder of their own. It shows each note's date and first line, warns that they may be about different people, lets you choose which to move, and never overwrites. Notes left there without a `person.yaml` can be given to people you already track: name a person, choose their notes, and repeat until none are left or you stop. Other commands only point to `repair`, until nothing is left to move.
- Warnings for notes Ladderline can't use (missing or broken frontmatter, a missing or invalid date, or an unknown tag, with "Did you mean"), naming the file, in `case`, `notag list` and the dashboard. A broken `person.yaml` or a missing or broken ladder gives a warning for that person only; `case --all`, `notag list` and `export` name each broken `person.yaml` and its problem.
- Naming a person whose `person.yaml` is broken, or their ID, says the file is broken and what's wrong, instead of "isn't tracked yet". `track` doesn't start a second person with that name unless you add `--id`.

### Changed
- `export` with no filters copies every file in the workspace exactly as it is: archived people, people with no notes, unused ladders and broken files too. Filtered exports never include archived people.
- `export` and `import` skip every `.git` file or folder, at any depth and in any letter case, and say so. A zip can't bring in Git hooks.
- `import` uses the workspace in the current folder or the nearest one above it, like every other command. It creates a new one only when there is none.
- `export --cycle` refuses a review period that doesn't exist, and `case --as` a relationship that doesn't exist, with "Did you mean". If the filters are valid but match nothing, the command says so and writes nothing.
- Hints name a ladder only if it's the only one in the workspace. If there are several, they show `<file>` and point to `ladderline ladder list`.
- `export` never overwrites a zip. It uses `-2`, `-3` and so on, and prints the full path.
- `import` stops before writing anything if an ID belongs to different people here and in the zip, and lists them. `--force` doesn't change that.
- `import` takes at most 20,000 files and 200 MB, counting the real unpacked size, and checks the whole zip before writing anything.
- Cases are always saved in `cases/` beside the `ladderline/` folder, from whichever subfolder the command is run.
- A note belongs to a review period if its date is within it, even if the period was added later or overlaps another. A note that names the period but is dated outside it is still included, with a warning. `case`, `export --cycle`, and the dashboard's cycle readiness all use this rule.
- The "gaps in their evidence" reminder is shown only after `note`, on one line, with at most 3 names.
- New workspaces get `any-role-ladder.yaml` and `engineering-ladder.yaml` (the old `generic-ic-ladder.yaml`, renamed). Existing workspaces keep their own ladder files.
- Commands start faster: the packages for the dashboard and for docx files are loaded only when they're needed.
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
- `case` refuses any `--format` other than `docx` and `md`. Before, `--format pdf` wrote plain text into a `.pdf` file.
- The last line of a case no longer says that all its notes are from the period when some are dated outside it.
- `export` refuses an invalid `--since` date. Before, any text was accepted.
- `dashboard` refuses an invalid `--port`. Before, `42abc` was read as 42, and a port in use ended in a crash.
- A person's ladder must be a file directly inside `ladders/`. Before, a path in `person.yaml` could read a file from anywhere, and `export` could copy it into the zip.
- `import` no longer overwrites files in a `ladderline/` folder that has no `config.yaml`, and a damaged zip gives a clear message.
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
- `--version` reads the version from `package.json`, so it always matches the installed package. Before, the number was written by hand in the code.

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

[Unreleased]: https://github.com/umbrova/ladderline/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/umbrova/ladderline/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/umbrova/ladderline/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/umbrova/ladderline/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/umbrova/ladderline/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/umbrova/ladderline/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/umbrova/ladderline/releases/tag/v0.1.0