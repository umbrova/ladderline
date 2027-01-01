# Ladderline

[![npm version](https://img.shields.io/npm/v/@umbrova/ladderline.svg)](https://www.npmjs.com/package/@umbrova/ladderline)

**Track career-ladder evidence, locally, as it happens.**

![ladderline init — a workspace created, banner, and next steps](docs/screenshots/cli-init.png)

There's also a local dashboard — [see the full tour with screenshots →](../../wiki/Dashboard-Tour)


Every manager knows the feeling: promo season arrives, and you're trying to reconstruct six months of a report's growth from memory, old Slack messages, and a vague sense that *something* good happened in March. Ladderline works for any department, and fixes that by giving you a place to jot a two-line note the moment something evidence-worthy happens — tagged against your team's actual career ladder — so a real, dated record builds itself quietly all year. When it's time to write the case, you're assembling, not remembering.

- **Local-first.** Everything lives in plain YAML/Markdown files on your computer — no account, no database, and nothing is sent anywhere. The optional dashboard is a small web server that runs on your own computer and can only be opened from it.
- **Never invents.** Cases are assembled only from what you actually logged. Gaps are shown honestly, not smoothed over.
- **Plain files, no lock-in.** Notes are Markdown with YAML frontmatter — open them in any text editor, or Obsidian, or grep them. Nothing about this tool traps your data.

## Install

```bash
npm install -g @umbrova/ladderline
```

Or try it without installing anything:

```bash
npx @umbrova/ladderline init
```

## Quick start

```bash
# Create a workspace in the current folder
ladderline init

# Define a review period
ladderline cycle add 2026-Q1 --start 2026-01-01 --end 2026-03-31

# Start tracking someone against the starter ladder for any role
ladderline track "John Doe" --ladder any-role-ladder.yaml --as report

# Log evidence the moment something happens — takes 10 seconds
ladderline note "Got sales and finance to agree on one refund process" \
  --person "John Doe" --tag working-with-others --date 2026-02-10

# See it all in the local dashboard
ladderline dashboard

# When review time comes, assemble a case from everything you logged
ladderline case "John Doe" --cycle 2026-Q1
```

That last command writes `cases/2026-Q1/john-doe.docx`, beside the `ladderline/` folder — a structured brief grouped by competency, every line traceable to a dated note you actually wrote, with any competency that has zero evidence shown honestly rather than glossed over. It never overwrites an existing case: run it again and you get `john-doe-2.docx`.

## Ladders

A ladder is the list of skills you collect evidence for. A new workspace has two to start from:

- `any-role-ladder.yaml` works for any department: Delivering results, Good judgement, Working with others, Helping others grow, Ownership.
- `engineering-ladder.yaml` is an example made for one department.

If your company has its own ladder, write it in the same simple format and add it with `ladderline ladder add <file>`. The format is in the [wiki](../../wiki/File-and-Folder-Conventions).

## What it's for

- **Tracking direct reports** heading toward a promotion
- **Your own case**, if you're building evidence for your own next level
- **Peer or 360 contributions** — logging what you noticed about someone outside your reporting line, for when their manager asks

Track anyone with `--as report | self | mentee | cross-team | peer` — the mechanism is the same regardless of the relationship.

## Commands

| Command | What it does |
|---|---|
| `ladderline init [--demo]` | Create a new workspace, optionally seeded with a demo person and one deliberate evidence gap |
| `ladderline ladder list` | Show ladders registered in this workspace |
| `ladderline ladder add <file>` | Register a ladder file |
| `ladderline ladder remove <file> [--force]` | Remove a registered ladder |
| `ladderline track <name> --ladder <file> --as <relationship> [--email <email>] [--about <text>] [--id <id>]` | Start tracking a person. An email or a short About line (`"Designer, Pune"`) tells people with the same name apart |
| `ladderline edit <person> [--name <name>] [--email <email>] [--about <text>]` | Change a person's name, email or About line; `--email=` or `--about=` with nothing after it clears it. Their folder never changes |
| `ladderline untrack <name> [--purge]` | Stop tracking (archives by default; `--purge` permanently deletes, asks you to type the name, or the ID if the name is shared, to confirm; never takes part of a name) |
| `ladderline repair` | Move files that 0.1.x left in the workspace root, `ladders/` or `archived/` into the right person's folder; you choose which notes |
| `ladderline note <text> --person <name> [--tag <id> \| --notag] [--date <date>]` | Log a single evidence note |
| `ladderline note-delete --person <name> --date <date> [--tag <id> \| --notag] [--filename <name>]` | Delete a single note (always asks to confirm) |
| `ladderline cycle add <name> --start <date> --end <date>` | Define a review period |
| `ladderline cycle list` | Show defined cycles |
| `ladderline cycle remove <name>` | Remove a defined cycle |
| `ladderline case [name] --cycle <name> [--format docx\|md] [--all] [--as <relationship>] [--prompt]` | Assemble a case — one person, or `--all` for everyone |
| `ladderline notag list [--person <name>]` | List notes not yet mapped to a competency |
| `ladderline export [--person <name>] [--cycle <name>] [--since <date>]` | With no filters, back up every file in the workspace to a zip, archived people included (only Git's own `.git` files are skipped). With filters, zip only that slice, never archived people or anyone's email. Never overwrites a zip |
| `ladderline import <file.zip> [--force]` | Merge an export into the workspace here or above, or create one if there is none. Files that differ are skipped unless you add `--force`; if an ID belongs to different people, it stops and changes nothing |
| `ladderline dashboard [--port <port>]` | Launch the local web dashboard |

Wherever a command takes a person, you can give their name, the first word or words of it (`"Meera"` finds Meera Joshi), their email, or `id:<id>` (their folder name). If several people match, you pick one from a numbered list; in a script, the command lists them, changes nothing and fails.

An email never appears in a case, a prompt file or a filtered export. A full backup keeps it.

Every command supports `--help`. Full details, file formats, and conventions live in the [wiki](../../wiki).



## The dashboard

`ladderline dashboard` starts a local web server (default `http://127.0.0.1:4200`, reachable only on your machine) with five views:

- **Person** — one person at a time, each competency as a row, with note counts and how fresh the evidence is
- **Team grid** — everyone at a glance, competencies as columns, for spotting gaps before calibration
- **Notes** — every logged note, filterable and expandable to its raw file
- **Insights** — coverage percentage, what's going stale, your own logging cadence, and cycle readiness
- **Docs** — the same reference material as the wiki, rendered locally so it works fully offline

A small badge in the top bar surfaces when something needs attention — after you log a note, the terminal also shows one line naming up to 3 people with gaps in their evidence.

## Why plain files

Every note is Markdown with YAML frontmatter:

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

You can write these by hand — in Obsidian, in any editor, however you like. Ladderline doesn't care how a note was created, only that it's a valid file in the right place. Full conventions are documented in the [wiki](../../wiki).

## Feedback

- Bugs or ideas → [Issues](../../issues) or [Discussions](../../discussions)
- See [CONTRIBUTING.md](./CONTRIBUTING.md) for how the codebase is organized

No telemetry, ever — nothing about your usage leaves your machine.

## License

MIT — see [LICENSE](./LICENSE).
