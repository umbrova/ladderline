# File and Folder Conventions

This page covers the **user's workspace** (created by `ladderline init`) — not the source code repo. Everything here is plain YAML/Markdown on disk; there is no database. See [[File-and-Folder-Conventions#why-plain-files]] below for why that's a deliberate choice.

## Workspace layout

```
ladderline/
├── config.yaml                          # workspace-level settings
├── cycles.yaml                          # all defined cycles (name, start, end)
├── ladders/
│   ├── any-role-ladder.yaml             # works for any department
│   └── engineering-ladder.yaml          # an example for one department
├── john-doe/
│   ├── person.yaml                      # ladder assignment + relationship (--as)
│   ├── 2026-02-10-working-with-others.md
│   └── 2026-03-22-ownership.md
└── erika-mustermann/
    ├── person.yaml
    └── 2026-03-10-working-with-others.md
```

## Naming rules

| What | Rule | Example |
|---|---|---|
| Person folder name (the person's **ID**) | the name in NFC, lowercased, keeping letters, marks and digits from any script and turning everything else into `-`; at most 60 characters, never cutting a letter from its marks; `-2`, `-3`... if the ID is taken (archived IDs included); empty IDs, `ladders`, `archived` and Windows device names (`con`, `nul`, `aux`, `prn`, `com1`–`com9`, `lpt1`–`lpt9`) can't be used; an automatic number for a second person with the same name; `track --id` picks one by hand | `"John Doe"` → `john-doe/`, `"प्रिया"` → `प्रिया/` |
| Note filename | `<date>-<tag>.md`; if a second note shares the same date+tag, append `-2`, `-3`, etc. | `2026-02-10-working-with-others.md`, `2026-02-10-working-with-others-2.md` |
| Tag IDs | kebab-case (see [[Naming-Conventions]]) | `working-with-others`, not `working_with_others` |
| Cycle names | `<year>-Q<n>` recommended; any single safe folder name is accepted (no `/ \ : * ? " < > \|`, not only dots, no trailing dot or space), since it becomes a folder under `cases/` | `2026-Q1` |

**The folder name is the ID.** Ladderline finds people by reading the folders and each `person.yaml`, never by rebuilding an ID from the name, and it never renames a folder. Folders made by 0.1.x keep their old IDs (`"José"` stays in `jos/`). IDs are compared in NFC and ignoring case, as Windows and macOS do for folder names, so `Priya/` and `priya/` count as the same ID. Two people can share a name. Ladderline shows their About line or email to tell them apart, or the ID if they have neither.

The **filename is a convenience for browsing on disk** — the frontmatter inside each file is the actual source of truth. Renaming a note file doesn't change what it means to Ladderline; editing its frontmatter does.

## File formats

### Ladder files (`.yaml`)

Pure structured data — no prose, so plain YAML is the cleanest fit.

```yaml
ladder: "Any role — current level to next level"
competencies:
  - id: working-with-others
    name: "Working with others"
    current_level: "Keeps people informed and is easy to work with"
    next_level: "Brings different teams together and settles disagreements fairly"
```

New workspaces get `any-role-ladder.yaml` and `engineering-ladder.yaml`. Workspaces made by 0.1.x keep the ladders they have, including `generic-ic-ladder.yaml`, and work as before.

### `person.yaml` (one per tracked person)

```yaml
name: "John Doe"
email: john@example.com        # optional
about: "Designer, Pune"        # optional
ladder: any-role-ladder.yaml
as: report
```

`email` and `about` are optional, so files made by older versions work unchanged. `about` is one short line. They tell people with the same name apart, and an email also finds a person in any command. Two active people can't have the same email; if files edited by hand do, the dashboard shows a warning. The email never appears in a case, a prompt file or a filtered export. Change these fields with `ladderline edit`, or by hand.

`ladder` is the name of a file directly inside `ladders/`. A path to anywhere else, or to a subfolder, is refused with a warning for that person.

### Note files (`.md` with YAML frontmatter)

Mostly prose with a few structured fields stapled on top — the standard pattern used by Obsidian, Jekyll, and Hugo, chosen specifically so a note opens and reads naturally in any plain text editor, not just inside Ladderline.

```markdown
---
person: john-doe
tag: working-with-others
date: 2026-02-10
cycle: 2026-Q1
---
Sales and finance each had their own refund process. Ran two short
meetings, wrote down one process both could accept, and customers
now get refunds in 3 days instead of 10.
```

A note with no tag (a **notag**) simply omits the `tag` field entirely rather than setting it to an empty string or placeholder.

`cycle:` is the review period the note was saved in. A note belongs to every cycle its date falls in, whatever this field says, so a cycle you add later includes older notes. A note that names a cycle but is dated outside it still counts for that cycle, and `case` warns about it.

`person:` holds the person's ID. Ladderline decides whose note it is by the folder it's in, not by this field.

Notes, `person.yaml` and `cycles.yaml` may use Windows line endings (CRLF) and may start with a byte-order mark (BOM), as some Windows editors save them.

## Manual editing is explicitly supported

Hand-creating or hand-editing a note file — in Obsidian, in any text editor, however — is a first-class way to use Ladderline, not a workaround. The tool reads any `.md` file with valid frontmatter in a person's folder, regardless of how it was created.

Malformed hand-edits (a missing field, a typo'd tag) must **surface as a visible warning, never silently disappear** from the dashboard or a case — consistent with the error-handling principle in [[Error-Handling]]:

```
⚠ john-doe/2026-02-10-working-with-others.md has an unrecognized tag
  "working-with-other". Did you mean: working-with-others?
```

A note is flagged like this when its frontmatter is missing, never closed or isn't valid YAML, when its date is missing or isn't a real `YYYY-MM-DD` date, or when its tag isn't on the person's ladder. A flagged note is left out of cases and counts, but it is never hidden: `case` and `notag list` print the warning, and the dashboard shows a warning banner and lists the note in the Notes tab, marked with its problem and file name. One bad file never stops the others from being read.

The same goes for a broken `person.yaml` or a missing or broken ladder: a warning appears for that person only, and everyone else works as normal. `case --all`, `notag list`, `export` and the dashboard report a broken `person.yaml`, and naming that person in a command says their file is broken.

## Deleting files manually needs no explicit resync

Because nothing is cached as a second source of truth, there's nothing to desync. The dashboard, `case`, `notag list`, and the Team grid all read straight off disk on every run — a manually deleted note simply isn't there on the next read.

If a note is deleted while the dashboard is already open in a browser tab, the currently-rendered page doesn't auto-update (no live file-watcher in v1) — re-navigating or hitting Refresh shows the current state immediately. A real file-watcher is a reasonable v1.5 nicety, not a v1 requirement.

## Why plain files

No database, no account, and nothing sent to a server: the dashboard's web server runs on your own computer, only while you use it. Everything is git-friendly, grep-able, and portable — a manager can back up or version their workspace with `git init` inside `./ladderline/` if they want history, with zero extra tooling from Ladderline itself. `export` and `import` always skip the `.git` folder, so back up that history separately. This also means there's never an export format to design or a risk of the project going unmaintained and trapping someone's data.
