# Dashboard Tour

`ladderline dashboard` starts a local web server (default `http://127.0.0.1:4200`, reachable only on your own machine) with five views. All the screenshots below use the same small example team — John Doe and Erika Mustermann — so you can see how the views relate to each other. They use the starter ladder for any role, `any-role-ladder.yaml`, which has five skills; every view works the same with any other ladder.

You can use it without a mouse: Tab moves to each person, note and docs link, with an outline around the one you're on, and Enter opens it.

## Person

One person at a time, their ladder's competencies as rows, each showing how much evidence exists and how fresh it is.

![Person tab showing John Doe's evidence, with notes for four skills and an honest empty Helping others grow row](dashboard-person.png)

John has evidence for four of the five competencies — but Helping others grow is still empty, and the dashboard shows that plainly rather than hiding it. That's deliberate: the whole point of Ladderline is refusing to smooth over gaps, even in its own UI.

When two people share a name, their About line (or else their email) is shown under the name in the list, and after it in the other views, for example `Priya (Designer, Pune)`. Only if they have neither is the ID shown. Add one with `ladderline edit`.

## Team grid

Everyone at a glance, competencies as columns — built for spotting gaps across a team before calibration season, not just one person at a time.

![Team grid comparing John Doe and Erika Mustermann across all five competencies, with None in red for John under Helping others grow](dashboard-team-grid.png)

A red `None` stands out immediately. The small stale-count badge in the top bar (here showing `4`) counts it too, along with every competency that has had no new note in 30 days or more.

## Notes

Every logged note, filterable by person or to the ones with no skill yet, expandable to see the raw file underneath — including its exact filename and frontmatter, not just a formatted summary.

![Notes tab with the newest entry expanded, showing its person, filename, skill, review period, and full text](dashboard-notes.png)

Nothing here is reformatted or reworded — this is the literal content of the file on disk, the same file you could open directly in any text editor.

A note Ladderline can't use (broken frontmatter, a bad date, a tag not on the ladder) still appears here, marked with its problem and file name, so you can always see that it exists. Those problems, and any broken `person.yaml` or ladder, also show in a warning banner at the top of the page. Warnings use the dashboard's words, such as "unknown skill", and name the real field to fix in the file, such as `tag:`.

## Insights

Coverage percentage, what's going stale, your own logging cadence, and review period readiness — all descriptive, never a score or a ranking.

![Insights tab showing 90% coverage, four stale entries, a logging cadence chart, and review period readiness](dashboard-insights.png)

The cadence chart is really a mirror held up to the manager, not the reports — a big spike right before a deadline is a sign of your own recency bias, not anyone else's performance.

## Docs

The same reference material as this wiki, rendered locally — works fully offline, no GitHub access needed.

![Docs tab showing the CLI Reference page with its sidebar navigation](dashboard-docs.png)

This is generated from the same markdown source as the wiki itself, and always matches the version you have installed.

---

[[Home]] · [[Terminology]] · [[CLI-Reference]] · [[File-and-Folder-Conventions]]