# CLI Reference

All commands are additive-only by default — nothing overwrites or deletes silently. Any destructive or ambiguous action (deleting a note/person, importing overlapping data) requires explicit confirmation. See [[Error-Handling]] for the full philosophy.

Every command supports `--help`. `ladderline help` with no arguments lists everything below.

---

### `ladderline init`
Creates the `./ladderline/` workspace in the current directory and prompts for a starter ladder.

```
ladderline init
ladderline init --demo      # also seed an obviously-fake demo person + notes
```

---

### `ladderline ladder list`
Shows all ladder files currently registered in the workspace.

```
ladderline ladder list
```

---

### `ladderline ladder add <file.yaml>`
Registers a custom or company ladder file into the workspace.

```
ladderline ladder add company-ladder.yaml
```

---

### `ladderline track "<name>"`
Starts tracking a person — creates their folder and records which ladder applies and their relationship to the manager.

```
ladderline track "John Doe" --ladder senior-to-staff-eng.yaml --as report
```

| Flag | Values | Required |
|---|---|---|
| `--ladder` | any registered ladder filename | yes |
| `--as` | `report`, `self`, `mentee`, `cross-team`, `peer` | yes |
| `--id` | the folder name (ID) to use instead of the one made from the name | no |

Tracking yourself for your own promotion case works the same way: `ladderline track "Me" --as self`.

The person's folder name is their **ID**, and it is printed when you track them. It keeps the letters, marks and digits of any script, lowercased, with everything else turned into `-` (`"Priya Sharma"` → `priya-sharma/`, `"प्रिया"` → `प्रिया/`, `"அருண்"` → `அருண்/`). It is at most 60 characters, cut between letters, never between a letter and its marks. See [[File-and-Folder-Conventions]].

- **Same name twice.** Tracking a name that's already tracked is refused, with a hint to pick an ID: `ladderline track "Priya" --id priya-mobile --ladder ... --as ...`.
- **Different names, same ID.** If `"Dr. Smith"` and `"Dr Smith"` both give `dr-smith`, the second becomes `dr-smith-2`.
- **Archived IDs are never reused.** If an archived person already has the ID, the new person gets the next free number (`raj-patel-2`), and a line says so.
- **Refused IDs:** an empty ID (a name made only of punctuation), `ladders`, `archived`, and Windows device names such as `con`, `nul`, `aux`, `prn`, `com1` or `lpt1`. An `--id` must already be in ID form (for example `priya-mobile`, not `Priya Mobile`).
- **Refused names:** a name starting with `id:`, because other commands would read it as an ID.

### Naming a person in other commands
Every command that takes a person (`note`, `case`, `notag list`, `export --person`, `note-delete`, `untrack`) accepts either their **name** or **`id:<id>`**:

```
ladderline note --person "Priya" ...
ladderline note --person "id:priya-mobile" ...
```

- A name matches ignoring case, spacing and punctuation, so `"dr smith"` finds `"Dr. Smith"` and `O'Brien` works with either apostrophe. An exact name match wins over a loose one.
- If more than one person matches, nothing changes; the command lists each one's name, ID and ladder, and shows how to pick one by ID in that command, for example `ladderline untrack "id:priya-mobile"`.
- An unknown person is an error in every command.
- If the person's `person.yaml` is broken, the command says so and names the file and the problem. `track` with that name is refused too, unless you add `--id` for a different person.
- Only active people are matched. Archived people are only found by `untrack --purge`.

---

### `ladderline note --person "<name>"`
Logs a single evidence entry against a person.

```
ladderline note --person "John Doe" --tag technical-direction \
  --date 2026-02-10 \
  "Pushed back on the caching design in the payments migration doc..."
```

| Flag | Values | Required |
|---|---|---|
| `--person` | a tracked person's name, or `id:<id>` | yes |
| `--tag` | a valid tag on that person's ladder | yes, unless `--notag` |
| `--notag` | flag, no value | required explicitly if no valid `--tag` is given |
| `--date` | a real date as `YYYY-MM-DD`, defaults to today (the computer's local date) | no |

Refuses to run if the person isn't tracked, if `--tag` doesn't match the person's assigned ladder, or if `--date` isn't a real `YYYY-MM-DD` date (so `2026-02-30` is refused) (see [[Error-Handling]]).

---

### `ladderline dashboard`
Starts the local web UI at `http://127.0.0.1` (no external network access). See the dashboard design doc for the Person / Team grid / Insights / Notes tabs.

```
ladderline dashboard
```

---

### `ladderline case "<name>"`
Assembles a case from that person's notes, grouped by tag, scoped to a cycle. Never invents or paraphrases — only assembles what was actually logged.

```
ladderline case "John Doe" --cycle 2026-Q1 --format docx
```

| Flag | Values | Required |
|---|---|---|
| `--cycle` | a defined cycle name | yes |
| `--format` | `docx` (default) or `md` | no |
| `--prompt` | flag, no value | no |

Refuses to run if there are zero notes for that person in the given cycle.

**Bad notes are warned about, not used.** A note with missing or broken frontmatter, a missing or invalid date, or a tag that isn't on the person's ladder is left out of the case, and a ⚠ line names its file and the problem (with "Did you mean" for a misspelt tag). The other notes are used as normal. The case file is named after the person's ID.

**Never overwrites.** If `cases/2026-Q1/john-doe.docx` already exists (say you've edited it), the new case is saved as `john-doe-2.docx`, then `john-doe-3.docx`, and so on. A `.prompt.txt` always gets the same number as its case. Every path written is printed.

**`--prompt`** generates a sibling `.prompt.txt` file alongside the case (e.g. `john-doe.prompt.txt`) — a ready-made prompt the user can paste into any LLM (Claude, ChatGPT, a local model) to turn the extractive case into polished narrative prose. Ladderline never calls an LLM itself; this keeps the core tool fully deterministic and puts the "invention" step explicitly in the user's hands, outside the tool. The prompt embeds its own guardrails (never invent or embellish beyond what's given, state gaps plainly rather than fabricating strengths, keep dates for traceability).

```
ladderline case "John Doe" --cycle 2026-Q1 --prompt
```

**Bulk mode:**
```
ladderline case --all --cycle 2026-Q1
ladderline case --all --cycle 2026-Q1 --as report
ladderline case --all --cycle 2026-Q1 --prompt
```
Generates one file per tracked person into `./cases/<cycle>/`, e.g. `./cases/2026-Q1/john-doe.docx`. `--as` filters to a relationship (e.g. only direct reports). `--prompt` generates one `.prompt.txt` per person alongside each case. Anyone with zero notes that cycle, or whose ladder is missing or broken, is skipped with a warning; the rest still generate. A broken `person.yaml` is reported with its file name and problem, whatever `--as` says. Existing files are never overwritten — see above.

---

### `ladderline notag list`
Lists notag entries (notes without a tag) so they can be reviewed and assigned. Same underlying view as the Notes tab in the dashboard, filtered to `tag: none`.

```
ladderline notag list --person "John Doe"
```

An unknown `--person` is an error. Notes that can't be read properly (see `case` above) are listed as warnings with their file names. Without `--person`, so is any broken `person.yaml`.

---

### `ladderline cycle add <name>`
Defines a named review period.

```
ladderline cycle add 2026-Q2 --start 2026-04-01 --end 2026-06-30
```

`--start` and `--end` must be real `YYYY-MM-DD` dates. The name becomes a folder under `cases/`, so it must be a single safe folder name: letters, digits, spaces, dots, dashes and underscores are fine; `/ \ : * ? " < > |`, a name made only of dots, and a trailing dot or space are refused.

---

### `ladderline export`
Zips the entire workspace for backup or transfer to another machine. Accepts optional filters to export a deliberate slice instead of everything — useful for sharing only one person's notes (e.g. for a 360) without exposing every other report's evidence.

```
ladderline export                          # full workspace
ladderline export --person "Jan Kowalski"  # just one person
ladderline export --cycle 2026-Q1          # just one cycle, across everyone
ladderline export --since 2026-01-01       # everything logged after a date
```

An unknown `--person` is an error. A full or one-person export includes every note file, even ones with problems; `--cycle` and `--since` include only notes that can be read. Someone whose `person.yaml` is broken is left out of the zip, and a warning names the file: fix it and export again for a complete backup.

---

### `ladderline import <file.zip>`
Restores or merges a workspace from an exported zip. Expects the same structure `export` produces — not designed to ingest an arbitrary hand-zipped folder.

```
ladderline import backup-2026-06-01.zip
```

- If no workspace exists in the current directory, import creates one (effectively `init` + `import` combined). If one exists, it merges into it.
- Every file in the zip must sit inside its `ladderline/` folder. If any entry would land anywhere else (for example `../x`, an absolute path, or a file next to `ladderline/`), the whole import is refused and nothing is written.
- Any `ladders/` files in the zip not already present locally are brought in automatically — a note pointing at a missing ladder would otherwise be orphaned. A note whose ladder truly can't be resolved lands as a **notag** entry with a warning, rather than failing silently.
- Conflicts are resolved **file-by-file**, not person-by-person — only genuinely overlapping filenames prompt a decision:
  ```
  ⚠ john-doe/2026-02-10-technical-direction.md already exists and differs.
    Merge (keep both, second file renamed) / Skip (keep existing) / Overwrite (replace)?
  ```
  Choose once for the whole import, or per-file.

---

### `ladderline note delete`
Removes a single note file. Always asks for confirmation — no `--force` shortcut, given how costly losing evidence is.

```
ladderline note delete --person "John Doe" --date 2026-02-10 --tag technical-direction
⚠ This will permanently delete this note. Are you sure? (y/N)
```

`--filename` picks one exact note when several match. It takes only the file name of a `.md` note directly inside that person's folder, like `2026-02-10-technical-direction.md` — anything with a folder, `..`, or another file type is refused.

---

### `ladderline untrack "<name>"`
Stops tracking a person. **Archives by default** — moves their folder to `archived/`, out of the dashboard and grid, but not destroyed. "Stopped tracking" and "this evidence never existed" are different intents, so archiving (not deleting) is the default.

```
ladderline untrack "Jan Kowalski"              # archives, recoverable
ladderline untrack "Jan Kowalski" --purge      # permanently deletes everything, asks twice
```

`--purge` matters for real deletion requests (e.g. GDPR-style) where archiving alone isn't sufficient.

- **Archiving never overwrites.** If `archived/` already has a folder with that ID, the person is archived as `<id>-2` (then `-3`, ...), and the folder used is printed.
- **Purge shows what it will delete first:** the person's name, ID and number of notes. You then type the name to confirm. If another person (active or archived) has the same name, you must type the ID instead.
- Purge is the only command that can find archived people: `ladderline untrack "id:archived/raj-patel" --purge`.

---

### `ladderline repair`
Fixes workspaces where 0.1.x left a person's files in the wrong place. Before 0.1.2, a name with no `a–z` or `0–9` characters (like `"प्रिया"`) got an empty ID, so its `person.yaml` and notes were written straight into the workspace folder. Names that gave `ladders` or `archived` wrote into those folders. Other commands only point to `repair` when they find such files; they never move anything.

```
ladderline repair
```

For each leftover it shows the person, the folder it will use (a new ID, never an existing folder), and every note with its date and first line. **Every name with an empty ID shared one location in 0.1.x, so these notes may be about different people.** You choose which notes to move (`1,3-4`, `all` or `none`), then confirm. Chosen notes and `person.yaml` move into the new folder; nothing is overwritten, and the only change inside a moved note is its `person:` field.

**Notes without a `person.yaml`.** Notes you didn't choose, or that were left with no `person.yaml`, can go to people you already track. `repair` lists them, asks for a person (a name or `id:<id>`), then which notes are theirs, and confirms before moving them. This repeats until none are left; press Enter instead of naming a person to leave the rest where they are. If the person already has a note with the same file name, the moved one gets a free name (`2026-02-05-reliability-2.md`). The pointer in other commands goes away once nothing is left.

If a `person.yaml` there is broken, fix it first, then run `repair` again. A note that isn't saved as UTF-8 text is left where it is.

---

### `ladderline ladder remove <file>`
Refuses if any tracked person is still assigned to that ladder, rather than silently orphaning them.

```
ladderline ladder remove senior-to-staff-eng.yaml
✗ 3 people are still assigned to senior-to-staff-eng.yaml — reassign them first, or use --force.
```

---

### `ladderline cycle remove <name>`
Lower risk — notes retain their `cycle` field as historical data regardless of whether the cycle definition still exists. Still warns if any notes reference the cycle being removed.

```
ladderline cycle remove 2026-Q1
```

---

### `ladderline help`
Lists all commands. Equivalent to running any command with no arguments.
