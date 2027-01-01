# CLI Reference

All commands are additive-only by default — nothing overwrites or deletes silently. Deleting a note or a person asks you to confirm, and `import` keeps your files unless you add `--force`. See [[Error-Handling]] for the full philosophy.

Every command supports `--help`. `ladderline help` with no arguments lists everything below.

---

### `ladderline init`
Creates the `./ladderline/` workspace in the current directory, with two starter ladders: `any-role-ladder.yaml`, which works for any department, and `engineering-ladder.yaml`, an example for one.

```
ladderline init
ladderline init --demo      # also seed an obviously-fake demo person + notes
```

---

### `ladderline ladder list`
Shows the ladders registered in the workspace. A broken ladder file is shown as a warning, with what's wrong with it. A `person.yaml` that 0.1.x left in `ladders/` isn't a ladder, so it isn't shown.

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
ladderline track "John Doe" --ladder any-role-ladder.yaml --as report
```

| Flag | Values | Required |
|---|---|---|
| `--ladder` | the name of a ladder file directly inside `ladders/` (see `ladder list`) | yes |
| `--as` | `report`, `self`, `mentee`, `cross-team`, `peer` | yes |
| `--email` | their email; two active people can't have the same one | no |
| `--about` | one short line about them, like `"Designer, Pune"` (at most 80 characters) | no |
| `--id` | the folder name (ID) to use instead of the automatic one | no |

Tracking yourself for your own promotion case works the same way: `ladderline track "Me" --as self`.

The person's folder name is their **ID**, and it is printed when you track them. It keeps the letters, marks and digits of any script, lowercased, with everything else turned into `-` (`"Priya Sharma"` → `priya-sharma/`, `"प्रिया"` → `प्रिया/`, `"அருண்"` → `அருண்/`). It is at most 60 characters, cut between letters, never between a letter and its marks. See [[File-and-Folder-Conventions]].

- **Same name twice.** In a terminal, `track` asks for the full name. If it shares no word with the name you started with, it checks with you before adding anyone. If both people have exactly the same name, press Enter, then type a team, job or city, or their email. An email is saved as their email, anything else as their About line, and the ID is made automatically (`priya-2`). Pressing Enter there too cancels:

  ```
  "Demo Person" is already on your list.
  If this is someone else with a longer name, type their full name.
  If they have exactly the same name, press Enter:
  How will you tell them apart? Type a team, job or city, or their email (Enter to cancel): Mobile team
  ✓ Added Demo Person (Mobile team).
  ```

  In a script it's an error with an example: `ladderline track "Priya" --about "Designer, Pune" --ladder ... --as ...`. An About line must differ from the other Priya's. `--id` works too.
- **Different names, same ID.** If `"Dr. Smith"` and `"Dr Smith"` both give `dr-smith`, the second becomes `dr-smith-2`.
- **Archived IDs are never reused.** If an archived person already has the ID, the new person gets the next free number (`raj-patel-2`), and a line says so.
- **Refused IDs:** an empty ID (a name made only of punctuation), `ladders`, `archived`, and Windows device names such as `con`, `nul`, `aux`, `prn`, `com1` or `lpt1`. An `--id` must already be in ID form (for example `priya-mobile`, not `Priya Mobile`).
- **Refused names:** a name starting with `id:`, because other commands would read it as an ID.

### `ladderline edit "<person>"`
Changes a person's name, email or About line.

```
ladderline edit "Meera" --name "Meera Joshi"
ladderline edit "Meera" --email meera@example.com --about "Designer, Pune"
ladderline edit "Meera" --email=          # clears it
```

- `--email` or `--about` with an empty value clears it. Write `--email=`, which works in every shell (Windows PowerShell drops an empty `""`).
- **The folder and ID never change**, even when the name does. Comments and other fields in `person.yaml` stay as they are.
- A name that someone else already has needs an email or About line that tells the two apart.

---

### Naming a person in other commands
Every command that takes a person (`edit`, `note`, `case`, `notag list`, `export --person`, `note-delete`, `untrack`) accepts their **name**, the **first word or words** of it, their **email**, or **`id:<id>`**:

```
ladderline note --person "Priya" ...
ladderline note --person "priya@example.com" ...
ladderline note --person "id:priya-mobile" ...
```

- A name matches ignoring case, spacing and punctuation, so `"dr smith"` finds `"Dr. Smith"` and `O'Brien` works with either apostrophe. An exact name match wins over a loose one.
- **First words:** `"Meera"` finds `"Meera Joshi"` if nobody else matches. Only whole words from the start count, so `"Mee"` and `"Joshi"` don't. A full name always wins: if someone is called just `"Meera"`, that's who it finds.
- When you use part of a name or an email, the command says who it matched.
- **If several people match**, a terminal shows a numbered list with each name and About line (or email, or ID if they have neither). Type a number, or press Enter to cancel. In a script, the command lists them with their IDs, changes nothing and fails.
- **`untrack --purge` never accepts part of a name.** It needs the full name, the email or the ID, and you still type the confirmation.
- An unknown person is an error in every command.
- If the person's `person.yaml` is broken, the command says so and names the file and the problem. `track` with that name is refused too, unless you add `--id` for a different person.
- Only active people are matched. Archived people are only found by `untrack --purge`.

---

### `ladderline note --person "<name>"`
Logs a single evidence entry against a person.

```
ladderline note --person "John Doe" --tag working-with-others \
  --date 2026-02-10 \
  "Got sales and finance to agree on one refund process"
```

| Flag | Values | Required |
|---|---|---|
| `--person` | a tracked person: a name, an email or `id:<id>` | yes |
| `--tag` | a valid tag on that person's ladder | yes, unless `--notag` |
| `--notag` | flag, no value | required explicitly if no valid `--tag` is given |
| `--date` | a real date as `YYYY-MM-DD`, defaults to today (the computer's local date) | no |

Refuses to run if the person isn't tracked, if `--tag` doesn't match the person's assigned ladder, or if `--date` isn't a real `YYYY-MM-DD` date (so `2026-02-30` is refused) (see [[Error-Handling]]).

After the note is saved, one line may name up to 3 people with gaps in their evidence (a skill with no note in the last 30 days). No other command shows it.

---

### `ladderline dashboard`
Starts the local web UI at `http://127.0.0.1` (no external network access). It has Person, Team grid, Notes, Insights and Docs tabs.

```
ladderline dashboard
ladderline dashboard --port 4300
```

`--port` must be a whole number from 1 to 65535, or 0 for any free port (default 4200). If the port is already in use, the command says so and suggests a free one.

---

### `ladderline case "<name>"`
Assembles a case from that person's notes, grouped by tag, scoped to a cycle. Never invents or paraphrases — only assembles what was actually logged.

```
ladderline case "John Doe" --cycle 2026-Q1 --format docx
```

| Flag | Values | Required |
|---|---|---|
| `--cycle` | a defined cycle name | yes |
| `--format` | `docx` (default) or `md`; anything else is refused | no |
| `--prompt` | flag, no value | no |

Refuses to run if there are zero tagged notes for that person in the given cycle.

**Where it's saved.** Always in `cases/<cycle>/` beside the `ladderline/` folder, from whichever subfolder you run the command.

**Which notes it uses.** Every tagged note whose date is within the cycle, first and last day included. It doesn't matter if the cycle was added after the note, or overlaps another one. A note whose `cycle:` field names this cycle but whose date is outside it is still included, with a warning.

**Untagged notes are left out.** If there are any in the cycle, the terminal says how many, names up to 5 of the files, and explains how to tag them: open the file, add a line like `tag: ownership` between the `---` lines, and run `case` again. The case itself doesn't mention them.

**The last line** says how many notes the case is made from and the dates they cover. If some are dated outside the cycle, it says how many.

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
Generates one file per tracked person into `cases/<cycle>/` beside the `ladderline/` folder, e.g. `cases/2026-Q1/john-doe.docx`. `--as` filters to a relationship (e.g. only direct reports); a value that doesn't exist is an error, with a suggestion. If nobody matches, or nobody has notes to use, it says so and writes nothing. `--prompt` generates one `.prompt.txt` per person alongside each case. Anyone with zero notes that cycle, or whose ladder is missing or broken, is skipped with a warning; the rest still generate. A broken `person.yaml` is reported with its file name and problem, whatever `--as` says. Existing files are never overwritten — see above.

---

### `ladderline notag list`
Lists notag entries (notes without a tag) so they can be reviewed and assigned. Same underlying view as the Notes tab in the dashboard, filtered to `tag: none`.

```
ladderline notag list --person "John Doe"
```

An unknown `--person` is an error. Notes that can't be read properly (see `case` above) are listed as warnings with their file names. Without `--person`, so is any broken `person.yaml`.

---

### `ladderline cycle add <name>`
Defines a named review period. Notes already logged within its dates belong to it straight away. Cycles may overlap.

```
ladderline cycle add 2026-Q2 --start 2026-04-01 --end 2026-06-30
```

`--start` and `--end` must be real `YYYY-MM-DD` dates. The name becomes a folder under `cases/`, so it must be a single safe folder name: letters, digits, spaces, dots, dashes and underscores are fine; `/ \ : * ? " < > |`, a name made only of dots, and a trailing dot or space are refused.

---

### `ladderline export`
With no filters, makes a complete backup: every file in the workspace exactly as it is, including archived people, people with no notes, ladders nobody uses and broken files. Only Git's own files are skipped (see below). With filters, exports only that slice — useful for sharing one person's notes (e.g. for a 360) without exposing anyone else's.

```
ladderline export                          # everything, archived people included
ladderline export --person "Jan Kowalski"  # just one person
ladderline export --cycle 2026-Q1          # just one cycle, across everyone
ladderline export --since 2026-01-01       # everything logged on or after a date
```

- **Filtered exports never include anyone's email.** It's left out of each `person.yaml`, along with any comments in a file that had one. Note text is copied as you wrote it. A full export keeps emails. Importing a filtered export later doesn't remove an email you saved (see `import`).
- **Filtered exports never include archived people.** Only a full export does, so think before you share one.
- **Never overwrites.** If `ladderline-export.zip` exists, the new one is `ladderline-export-2.zip`, then `-3`, and so on. The full path is printed.
- An unknown `--person`, a `--cycle` that isn't defined (see `cycle list`) or an invalid `--since` date is an error, and no zip is written. The same goes for filters that are fine but match no notes.
- **Git's own files are never copied.** If you use Git inside `ladderline/`, any `.git` file or folder is skipped, and the command says so. Your Git history isn't in the backup.
- `--person` includes every note file of that person, even ones with problems; `--cycle` and `--since` include only notes that can be read. `--cycle` picks notes the same way `case` does, untagged ones included.
- In a filtered export, someone whose `person.yaml` is broken is left out, with a warning that names the file.
- Links inside the workspace aren't followed or copied; a warning names each one.

---

### `ladderline import <file.zip>`
Restores a workspace from a zip made by `export`, or merges it into the one here. Zips made by 0.1.x work too.

```
ladderline import ladderline-export.zip
ladderline import ladderline-export.zip --force
```

- It merges into the workspace in the current folder or the nearest folder above it, like every other command. Only if there is none does it create a new one, in the current folder. It prints which one it used.
- **Git's own files are never imported.** Any `.git` file or folder in the zip is skipped, and the command says so. Git runs programs it finds there, so a zip must not be able to add any.
- **Everything is checked before anything is written.** If any check below fails, nothing is imported.
- **Files that already exist** with the same content are left alone. If the content differs, your file is kept and the command lists what it skipped. Add `--force` to replace your files with the ones from the zip. It never asks file by file.
- **A saved email is never removed.** If a `person.yaml` in the zip has no email, as in a filtered export, the one you saved is kept, even with `--force`. An email in the zip replaces yours only with `--force`.
- **It never writes through a link.** If a file in the zip would land on a link in the workspace, or in a folder that is a link, the command names the link and stops, even with `--force`. The `ladderline/` folder itself may be a link to a workspace you keep somewhere else.
- **Two people are never mixed.** If an ID exists both here and in the zip but the names differ, the command lists them and stops, even with `--force`. It also stops if one of the names can't be read. To keep the zip's people apart, import it in a folder with no workspace in it or above it. If it's the same person, write their name the same way in both `person.yaml` files. That also applies to a backup made before you changed someone's name with `edit`.
- If two active people have the same email after the import, a warning names them.
- **Limits:** at most 20,000 files and 200 MB once unpacked. The real unpacked size is counted, not the size the zip claims.
- Every file in the zip must sit inside its `ladderline/` folder. An entry that would land anywhere else (for example `../x`, an absolute path, or a file next to `ladderline/`) is refused, and so is a damaged file.
- Ladders in the zip are added like any other file. If someone's ladder is in neither place, their notes stay as they are and a warning names the missing ladder.

---

### `ladderline note-delete`
Removes a single note file. Always asks for confirmation — no `--force` shortcut, given how costly losing evidence is.

```
ladderline note-delete --person "John Doe" --date 2026-02-10 --tag working-with-others
This will permanently delete this note. Are you sure? (y/N)
```

`--filename` picks one exact note when several match. It takes only the file name of a `.md` note directly inside that person's folder, like `2026-02-10-working-with-others.md` — anything with a folder, `..`, or another file type is refused.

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

**Notes without a `person.yaml`.** Notes you didn't choose, or that were left with no `person.yaml`, can go to people you already track. `repair` lists them, asks for a person (a name, an email or `id:<id>`), then which notes are theirs, and confirms before moving them. This repeats until none are left; press Enter instead of naming a person to leave the rest where they are. If the person already has a note with the same file name, the moved one gets a free name (`2026-02-05-ownership-2.md`). The pointer in other commands goes away once nothing is left.

If a `person.yaml` there is broken, fix it first, then run `repair` again. A note that isn't saved as UTF-8 text is left where it is.

---

### `ladderline ladder remove <file>`
Refuses if any tracked person is still assigned to that ladder, rather than silently orphaning them.

```
ladderline ladder remove company-ladder.yaml
✗ 3 people are still assigned to company-ladder.yaml — reassign them first, or use --force.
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
