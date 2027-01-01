// Escapes text for HTML, including inside quoted attributes. Every value that
// comes from the workspace (names, notes, tags, file names, cycles, errors) goes
// through this before it is put into innerHTML — notes are plain files that
// anyone can write, so their text must never be treated as markup.
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

// The dashboard's words for --as values. The command line and the files keep their own.
const RELATIONSHIPS = { report: "Team member", self: "Self", mentee: "Mentee", "cross-team": "Cross-team", peer: "Peer" };
const NO_SKILL = "No skill yet";

// One problem with a file: "⚠ sarah-chen/x.md has an unknown tag …" and its suggestion.
function problemHtml(p) {
  const where = p.file ? `<code>${esc(p.file)}</code> ` : "";
  const hint = p.suggestion ? `<span class="problem-hint">${esc(p.suggestion)}</span>` : "";
  return `<div class="problem">⚠ ${where}${esc(p.message)} ${hint}</div>`;
}

// Workspace warnings (0.1.x leftovers, broken person.yaml or ladder, bad notes),
// shown in a banner under the top bar. Nothing here stops the dashboard working.
function renderWarnings(warnings) {
  const box = document.getElementById("warnings");
  if (!warnings || warnings.length === 0) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = `<div class="warnings"><strong>${esc(warnings.length)} thing${warnings.length === 1 ? "" : "s"} to check</strong>${warnings.map(problemHtml).join("")}</div>`;
}

document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(btn.dataset.tab + "-panel").classList.add("active");
    if (btn.dataset.tab === "grid") loadTeamGrid();
    if (btn.dataset.tab === "notes") loadNotes();
    if (btn.dataset.tab === "insights") loadInsights();
    if (btn.dataset.tab === "docs") loadDocs();
  });
});

async function loadPeople() {
  const res = await fetch("/api/people");
  const { people, warnings, ladderHint } = await res.json();
  renderWarnings(warnings);
  const list = document.getElementById("person-list");
  const main = document.getElementById("main");

  if (people.length === 0) {
    list.innerHTML = '<p class="subtitle">No one tracked yet.</p>';
    main.innerHTML = `
      <div class="empty-state-wrap">
        <div class="empty-state">
            No one tracked yet.<br/><br/>
            Run this in your terminal to get started:<br/>
            <code class="command">ladderline track "Name" --ladder ${esc(ladderHint.value)} --as report</code>
            ${ladderHint.tip ? `<br/><br/>${esc(ladderHint.tip)}` : ""}
        </div>
      </div>`;
    return;
  }

  list.innerHTML = people.map(p =>
    `<button type="button" class="person-item" data-id="${esc(p.id)}">
       <span class="person-name">${esc(p.name)}</span>
       ${p.detail ? `<span class="person-detail">${esc(p.detail)}</span>` : ""}
       <span class="person-relationship">${esc(RELATIONSHIPS[p.as] ?? p.as)}${p.problem ? " · ⚠ ladder problem" : ""}</span>
     </button>`
  ).join("");

  list.querySelectorAll(".person-item").forEach(el => {
    el.addEventListener("click", () => selectPerson(el.dataset.id));
  });

  selectPerson(people[0].id);
}

// Marks the open person or docs page in its sidebar, for the eye and for screen readers.
function markCurrent(el, isCurrent, kind) {
  el.classList.toggle("active", isCurrent);
  if (isCurrent) el.setAttribute("aria-current", kind);
  else el.removeAttribute("aria-current");
}

let latestPersonRequest = null;

// id is the person's ID (their folder name), never rebuilt from their name.
async function selectPerson(id) {
  latestPersonRequest = id;

  document.querySelectorAll("#person-list .person-item").forEach(el => markCurrent(el, el.dataset.id === id, "true"));

  const res = await fetch(`/api/people/${encodeURIComponent(id)}/overview`);
  const data = await res.json();

  if (latestPersonRequest !== id) return;

  const main = document.getElementById("main");

  if (data.error) {
    main.innerHTML = `<div class="empty-state">${esc(data.error)}</div>`;
    return;
  }

  const rows = data.sections.map(s => {
    const isEmpty = s.noteCount === 0;
    return `
      <div class="section-row ${isEmpty ? "empty" : ""}">
        <div>
          <p class="tag-name">${esc(s.tagName)}</p>
          <p class="tag-snippet">${isEmpty ? "No evidence logged yet." : esc(s.latestSnippet)}</p>
        </div>
        <span class="count-badge ${isEmpty ? "zero" : ""}">${esc(s.noteCount)} note${s.noteCount === 1 ? "" : "s"}</span>
        <span class="last-date">${esc(s.lastDate ?? "—")}</span>
      </div>`;
  }).join("");

  main.innerHTML = `
    <div class="main-header">
      <h2>${esc(data.label ?? data.personName)}</h2>
      <span class="ladder-name">${esc(data.ladderName)}</span>
    </div>
    <p class="subtitle">${esc(data.totalNotes)} note${data.totalNotes === 1 ? "" : "s"} logged, all time</p>
    ${(data.problems ?? []).length ? `<div class="person-problems">${data.problems.map(problemHtml).join("")}</div>` : ""}
    ${rows}
  `;
}

async function loadTeamGrid() {
  const res = await fetch("/api/team-grid");
  const data = await res.json();
  const panel = document.getElementById("grid-panel");

  if (data.rows.length === 0) {
    panel.innerHTML = '<div class="empty-state-wrap"><div class="empty-state">No one tracked yet.</div></div>';
    return;
  }

  const header = `<tr><th>Person</th>${data.tags.map(t => `<th>${esc(t.name)}</th>`).join("")}</tr>`;
  const rows = data.rows.map(row => {
    if (row.problem) {
      return `<tr><td>${esc(row.label)}</td><td class="cell-problem" colspan="${esc(Math.max(1, data.tags.length))}">⚠ ${esc(row.problem)}</td></tr>`;
    }
    const cells = data.tags.map(t => {
      const cell = row.cells[t.id];
      if (cell === null) return `<td class="cell-na">—</td>`;
      const zero = cell.noteCount === 0;
      return `<td><span class="cell-count ${zero ? "zero" : ""}">${zero ? "None" : esc(cell.noteCount)}</span>${cell.lastDate ? ` <span class="last-date">(${esc(cell.lastDate)})</span>` : ""}</td>`;
    }).join("");
    return `<tr><td>${esc(row.label)}</td>${cells}</tr>`;
  }).join("");

  panel.innerHTML = `<table class="grid">${header}${rows}</table>`;
}

let notesPeopleCache = null;
let notesTotalCount = null;

async function loadNotes(filters = {}) {
  if (!notesPeopleCache) {
    notesPeopleCache = (await (await fetch("/api/people")).json()).people;
  }
  if (notesTotalCount === null) {
    const allNotes = await (await fetch("/api/notes")).json();
    notesTotalCount = allNotes.length;
  }

  const params = new URLSearchParams(filters);
  const res = await fetch(`/api/notes?${params}`);
  const notes = await res.json();
  const panel = document.getElementById("notes-panel");

  let rows;
  if (notes.length === 0 && notesTotalCount === 0) {
    rows = '<div class="empty-state-wrap"><div class="empty-state">No notes yet — track someone and log a note to get started.</div></div>';
  } else if (notes.length === 0) {
    rows = '<div class="empty-state-wrap"><div class="empty-state">No notes match this filter.</div></div>';
  } else {
    rows = notes.map((n, i) => n.problem ? `
        <div class="note-row problem expanded" data-idx="${i}">
          <button type="button" class="note-row-summary" aria-expanded="true" aria-controls="note-${i}">
            <span><strong>⚠ ${esc(n.file)}</strong> — ${esc(n.personLabel)} — ${esc(n.problem.message)}</span>
            <span class="note-row-chevron" aria-hidden="true">▾</span>
          </button>
          <div class="note-row-raw" id="note-${i}">
            <div class="meta-grid">
              <div class="meta-item"><span class="meta-label">File</span><span class="meta-value">${esc(n.file)}</span></div>
              <div class="meta-item"><span class="meta-label">Problem</span><span class="meta-value">${esc(n.problem.message)}</span></div>
              ${n.problem.suggestion ? `<div class="meta-item"><span class="meta-label">Fix</span><span class="meta-value">${esc(n.problem.suggestion)}</span></div>` : ""}
            </div>
            <p class="problem-hint">Left out of cases and counts until it's fixed.</p>
            <div class="note-body">${esc(n.body)}</div>
          </div>
        </div>` : `
        <div class="note-row" data-idx="${i}">
          <button type="button" class="note-row-summary" aria-expanded="false" aria-controls="note-${i}">
            <span><strong>${esc(n.date)}</strong> — ${esc(n.personLabel)} — ${esc(n.tagName ?? n.tag ?? NO_SKILL)}</span>
            <span class="note-row-chevron" aria-hidden="true">▾</span>
          </button>
          <div class="note-row-raw" id="note-${i}">
            <div class="meta-grid">
              <div class="meta-item"><span class="meta-label">Person</span><span class="meta-value">${esc(n.personLabel)}</span></div>
              <div class="meta-item"><span class="meta-label">Filename</span><span class="meta-value">${esc(n.filename)}</span></div>
              <div class="meta-item"><span class="meta-label">Skill</span><span class="meta-value">${esc(n.tagName ?? n.tag ?? NO_SKILL)}</span></div>
              <div class="meta-item"><span class="meta-label">Review period</span><span class="meta-value">${esc(n.cycle ?? "None")}</span></div>
            </div>
            <div class="note-body">${esc(n.body)}</div>
          </div>
        </div>`).join("");
  }

  const personOptions = notesPeopleCache.map(p =>
    `<option value="${esc(p.id)}" ${filters.person === p.id ? "selected" : ""}>${esc(p.label)}</option>`
  ).join("");

  const noNotesAtAll = notesTotalCount === 0 ? "disabled" : "";

  panel.innerHTML = `
    <div class="filters">
      <select id="filter-person" ${noNotesAtAll}>
        <option value="">All people</option>
        ${personOptions}
      </select>
      <label><input type="checkbox" id="filter-notag" ${noNotesAtAll} ${filters.notagOnly === "true" ? "checked" : ""} /> ${NO_SKILL}</label>
      <button class="clear-btn" id="clear-filters" ${noNotesAtAll}>Clear filters</button>
    </div>
    ${rows}
  `;

  panel.querySelectorAll(".note-row").forEach(el => {
    // A click anywhere on the row works, and so does Enter on its button.
    el.addEventListener("click", () => {
      el.querySelector(".note-row-summary").setAttribute("aria-expanded", String(el.classList.toggle("expanded")));
    });
  });

  document.getElementById("filter-person").addEventListener("change", (e) => {
    loadNotes({ ...filters, person: e.target.value });
  });
  document.getElementById("filter-notag").addEventListener("change", (e) => {
    loadNotes({ ...filters, notagOnly: e.target.checked ? "true" : "" });
  });
  document.getElementById("clear-filters").addEventListener("click", () => {
    loadNotes({});
  });
}

async function loadInsights() {
  const res = await fetch("/api/insights");
  const data = await res.json();
  const panel = document.getElementById("insights-panel");

  if (data.coverage.total === 0) {
    panel.innerHTML = '<div class="empty-state-wrap"><div class="empty-state">Track someone and log a note to see insights here.</div></div>';
    return;
  }

  const staleRows = data.goingStale.length === 0
    ? '<p class="subtitle">Nothing is stale — nice.</p>'
    : data.goingStale.slice(0, 10).map(s => `
        <div class="stale-row">
          <span>${esc(s.personLabel ?? s.personName)} — ${esc(s.tagName)}</span>
          <span class="warn">${s.daysSinceLastNote === null ? "no notes yet" : `no notes in ${esc(s.daysSinceLastNote)} days`}</span>
        </div>`).join("");

  const maxCount = Math.max(1, ...data.cadence.map(c => c.count));
  const chartBars = data.cadence.map(c => `
    <div class="chart-bar" data-height="${esc((c.count / maxCount) * 100)}">
      <span class="bar-label">${esc(c.count)}</span>
    </div>`).join("");

  const readinessRows = data.cycleReadiness.length === 0
    ? '<p class="subtitle">No review periods defined yet.</p>'
    : data.cycleReadiness.map(c => `
        <div class="stale-row">
          <span>${esc(c.cycleName)}</span>
          <span>${esc(c.readyCount)} of ${esc(c.totalPeople)} fully covered</span>
        </div>`).join("");

  panel.innerHTML = `
    <div class="insight-cards">
      <div class="insight-card">
        <p class="big">${esc(data.coverage.percent)}%</p>
        <p class="label">Coverage (${esc(data.coverage.withEvidence)} of ${esc(data.coverage.total)} skills have evidence)</p>
      </div>
      <div class="insight-card">
        <p class="big">${esc(data.goingStale.length)}</p>
        <p class="label">Going stale (no notes in 30+ days, or ever)</p>
      </div>
    </div>

    <p class="insight-section-title">Going stale</p>
    ${staleRows}

    <p class="insight-section-title">Logging cadence (notes per week)</p>
    <div class="chart">${chartBars || '<p class="subtitle">No notes logged yet.</p>'}</div>

    <p class="insight-section-title">Review period readiness</p>
    ${readinessRows}
  `;
  // Set here because a style attribute in the HTML would be refused (see the server's Content-Security-Policy).
  panel.querySelectorAll(".chart-bar").forEach(bar => { bar.style.height = `${bar.dataset.height}px`; });
}

async function loadStaleBanner() {
  const res = await fetch("/api/insights");
  const data = await res.json();
  const banner = document.getElementById("stale-banner");

  if (data.goingStale.length === 0) {
    banner.hidden = true;
    return;
  }
  banner.hidden = false;
  banner.innerHTML = `⚠ ${esc(data.goingStale.length)}`;
  banner.title = `${data.goingStale.length} stale — click to view`;
  banner.onclick = () => document.querySelector('.tab-btn[data-tab="insights"]').click();
}

const DOC_PAGES = [
  { file: "Home", label: "Home" },
  { file: "Terminology", label: "Terminology" },
  { file: "CLI-Reference", label: "CLI Reference" },
  { file: "File-and-Folder-Conventions", label: "File & Folder Conventions" },
];

let docsLoaded = false;

function loadDocs() {
  if (docsLoaded) return;
  docsLoaded = true;

  const list = document.getElementById("docs-list");
  list.innerHTML = DOC_PAGES.map(p =>
    `<a href="#docs/${p.file}" class="person-item" data-doc="${p.file}"><span class="person-name">${p.label}</span></a>`
  ).join("");

  list.querySelectorAll("[data-doc]").forEach(el => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      selectDoc(el.dataset.doc);
    });
  });

  const content = document.getElementById("docs-content");
  content.addEventListener("click", async (e) => {
    const link = e.target.closest("a");
    if (link && link.getAttribute("href")?.startsWith("#docs/")) {
      e.preventDefault();
      await selectDoc(link.getAttribute("href").replace("#docs/", ""));
      // The link is gone with its page, so continue from the top of the new one.
      content.focus();
    }
  });

  selectDoc("Home");
}

async function selectDoc(pageName) {
  document.querySelectorAll("#docs-list [data-doc]").forEach(el => markCurrent(el, el.dataset.doc === pageName, "page"));

  const res = await fetch(`/docs/${pageName}.html`);
  const content = document.getElementById("docs-content");

  if (!res.ok) {
    content.innerHTML = `<div class="empty-state-wrap"><div class="empty-state">Couldn't load "${esc(pageName)}".</div></div>`;
    return;
  }

  const body = await res.text();
  const backLink = pageName === "Home"
    ? ""
    : `<a href="#docs/Home" class="docs-back">← Home</a>`;
  content.innerHTML = backLink + body;
}

loadPeople();
loadStaleBanner();