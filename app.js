"use strict";
// Alles liegt nur in diesem Browser (localStorage). Kein Server, keine Konten.
const KEY = "planer-v1";
const EMPTY = { name: "", farbe: "orange", start: false, lerntage: [1, 2, 3, 4, 5], faecher: [], gewohnheiten: [], events: [], todos: [], erledigt: {}, verschoben: {}, beginn: {}, noten: [], ectsZiel: 180 };
const WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
let S = load(), view = "heute", page = 0;
const undoStack = [];

function load() {
  try { return Object.assign(structuredClone(EMPTY), JSON.parse(localStorage.getItem(KEY) || "{}")); }
  catch { return structuredClone(EMPTY); }
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch { alert("Speichern hat nicht geklappt: Der Browser-Speicher ist voll oder gesperrt."); }
}
// Jede Änderung läuft hier durch, damit "Rückgängig" funktioniert.
function change(fn) {
  undoStack.push(JSON.stringify(S));
  if (undoStack.length > 30) undoStack.shift();
  const vorher = zeiten(), laufend = begonnen();
  fn();
  if (vorher !== zeiten()) S.beginn = { d: iso(new Date()), min: jetzt(), fix: laufend }; // heute geändert: Rest ab jetzt neu planen
  persist(); render();
}
function zeiten() { const d = iso(new Date()); return JSON.stringify([fixedOn(d).map(x => [x.von, x.bis]), allDay(d).some(e => e.frei), S.faecher.map(f => f.id)]); }
function begonnen() { return studyOn(iso(new Date())).filter(x => mm(x.von) < jetzt()).map(x => ({ key: x.key, von: x.von, bis: x.bis })); }
function undo() {
  if (!undoStack.length) return;
  S = JSON.parse(undoStack.pop()); persist(); render();
}

const pad = n => String(n).padStart(2, "0");
const iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const dayPlus = n => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); };
const dt = s => new Date(s + "T00:00:00");
const mm = s => +s.slice(0, 2) * 60 + +s.slice(3, 5);
const hm = m => pad(Math.floor(m / 60)) + ":" + pad(m % 60);
const short = s => dt(s).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---- Tagesplan ----
const eventsOn = d => S.events.filter(e => e.weekly ? d >= e.datum && dt(d).getDay() === dt(e.datum).getDay() : e.datum === d);
const allDay = d => eventsOn(d).filter(e => !e.von);
function fixedOn(d) {
  const ev = eventsOn(d).filter(e => e.von).map(e => ({ von: e.von, bis: e.bis || hm(Math.min(mm(e.von) + 30, 1439)), titel: e.titel, kind: "event", ref: e, open: !e.bis }));
  const td = S.todos.filter(t => t.datum === d && t.von).map(t => ({ von: t.von, bis: hm(Math.min(mm(t.von) + (t.dauer || 30), 1439)), titel: t.titel, kind: "todo", ref: t, done: t.fertig }));
  return ev.concat(td);
}
const jetzt = () => { const n = new Date(); return Math.ceil((n.getHours() * 60 + n.getMinutes()) / 15) * 15; };
// Heute wird ab dem ersten Öffnen geplant; so rutscht nichts in die Vergangenheit und nichts wandert im Lauf des Tages.
function dayStart() {
  const n = new Date(), d = iso(n);
  if (S.beginn.d !== d) {
    if (document.hidden || n.getHours() < 8) return jetzt();
    S.beginn = { d, min: jetzt() }; persist();
  }
  return S.beginn.min;
}
// Wochenminuten gleichmäßig auf Lerntage verteilen, mindestens 30 Minuten je Tag.
function minutesFor(f, d) {
  const days = S.lerntage.slice().sort((a, b) => (a + 6) % 7 - (b + 6) % 7), total = f.stunden * 60;
  const n = Math.min(days.length, Math.max(1, Math.floor(total / 30)));
  for (let i = 0; i < n; i++) if (days[Math.floor(i * days.length / n)] === dt(d).getDay()) { const q = Math.round(total / 15); return (Math.floor((i + 1) * q / n) - Math.floor(i * q / n)) * 15; }
  return 0;
}
// Nachholen: geplante, aber nicht abgehakte Zeit vergangener Tage kommt auf die nächsten Lerntage, höchstens 60 Minuten extra pro Tag.
// shortcut: Vergangenes wird mit den heutigen Wochenstunden und Lerntagen gerechnet; reicht, bis jemand die oft ändert.
const EXTRA = 60;
const free = d => allDay(d).some(e => e.frei);
const nextIso = d => { const x = dt(d); x.setDate(x.getDate() + 1); return iso(x); };
const mine = (f, key) => key.split("|")[1] === f.id;
function backlog(f) {
  const today = iso(new Date());
  let min = 0;
  for (let d = f.seit; d && d < today && !(f.pruefung && d >= f.pruefung); d = nextIso(d))
    if (!(d === f.seit && f.seitMin > 18 * 60) && !free(d)) min += minutesFor(f, d);
  Object.entries(S.erledigt).forEach(([k, v]) => { if (v.von && mine(f, k) && k < today) min -= mm(v.bis) - mm(v.von); });
  // von Hand auf heute oder später verschobene Blöcke stehen schon im Plan
  Object.entries(S.verschoben).forEach(([k, v]) => { if (mine(f, k) && k < today && v.datum >= today && !S.erledigt[k]) min -= mm(v.bis) - mm(v.von); });
  return Math.max(0, min);
}
function catchUp(f, day) {
  let rest = backlog(f);
  for (let d = iso(new Date()); rest > 0 && d <= day; d = nextIso(d)) {
    if (!S.lerntage.includes(dt(d).getDay()) || free(d)) continue;
    if (d === day) return Math.min(EXTRA, rest);
    rest -= EXTRA;
  }
  return 0;
}
function notCatchable(f) {
  let rest = backlog(f);
  for (let d = iso(new Date()); rest > 0 && d < f.pruefung; d = nextIso(d))
    if (S.lerntage.includes(dt(d).getDay()) && !free(d)) rest -= EXTRA;
  return Math.max(0, rest);
}
// Lernblöcke in freie Lücken (08–22 Uhr), höchstens 90 Minuten am Stück, nahe Prüfungen zuerst.
function studyOn(d) {
  const out = [];
  out.missing = [];
  const today = iso(new Date());
  const busy = fixedOn(d);
  const add = (f, a, b, key) => { const x = { von: hm(a), bis: hm(b), titel: f.name, kind: "study", ref: f, key, done: !!S.erledigt[key] }; out.push(x); busy.push(x); };
  const place = (key, v) => { const f = S.faecher.find(x => x.id === key.split("|")[1]); if (f) add(f, mm(v.von), mm(v.bis), key); };
  Object.entries(S.verschoben).forEach(([key, v]) => { if (v.datum === d) place(key, v); });
  Object.entries(S.erledigt).forEach(([key, v]) => { if (v.von && key.startsWith(d + "|") && !S.verschoben[key]) place(key, v); });
  if (d === today && S.beginn.d === d) (S.beginn.fix || []).forEach(v => { if (!S.verschoben[v.key] && !S.erledigt[v.key]) place(v.key, v); });
  if (d < today || free(d)) return out;
  const start = d === today ? Math.max(8 * 60, dayStart()) : 8 * 60;
  S.faecher.slice().sort((a, b) => (a.pruefung || "9999").localeCompare(b.pruefung || "9999")).forEach(f => {
    if (!(f.stunden > 0) || (f.pruefung && d >= f.pruefung)) return;
    let rest = minutesFor(f, d) + catchUp(f, d), lost = 0;
    const fest = {};
    if (d === today && S.beginn.d === d) (S.beginn.fix || []).forEach(v => { fest[v.key] = v; });
    Object.assign(fest, S.erledigt, S.verschoben);
    Object.entries(fest).forEach(([k, v]) => { if (v.von && k.startsWith(d + "|" + f.id + "|")) rest -= mm(v.bis) - mm(v.von); });
    for (let part = 0; rest > 0; part++) {
      const len = Math.ceil(rest / 15 / Math.ceil(rest / 90)) * 15, key = d + "|" + f.id + "|" + part;
      if (fest[key]) continue;
      let cur = start;
      const gaps = [], gap = end => { end = Math.min(end, 22 * 60); if (end - cur >= 30) gaps.push([cur, end]); };
      busy.slice().sort((a, b) => mm(a.von) - mm(b.von)).forEach(x => { gap(mm(x.von) - 15); cur = Math.max(cur, mm(x.bis) + 15); });
      gap(22 * 60);
      const g = gaps.find(g => g[1] - g[0] >= len) || gaps.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
      const got = g ? Math.min(len, g[1] - g[0]) : 0;
      if (!got) { lost = rest; break; }
      add(f, g[0], g[0] + got, key);
      rest -= got;
    }
    if (lost) out.missing.push({ name: f.name, min: lost, d });
  });
  return out;
}
const planOn = d => fixedOn(d).concat(studyOn(d)).sort((a, b) => a.von.localeCompare(b.von));
const timeText = x => x.open ? "ab " + x.von : x.von + "–" + x.bis;

// ---- DOM ----
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.entries(props || {}).forEach(([k, v]) => { if (v == null || v === false) return; if (k.startsWith("on")) e[k] = v; else if (k in e && k !== "list") e[k] = v; else e.setAttribute(k, v); });
  kids.flat().forEach(c => { if (c != null && c !== false) e.append(c); });
  return e;
}
const card = (title, ...kids) => h("section", { className: "card" }, h("h2", {}, title), ...kids);
const empty = text => h("div", { className: "row" }, h("span", { className: "t" }, h("small", {}, text)));
function row(title, sub, { check, onCheck, onDelete, done } = {}) {
  return h("div", { className: "row" + (done ? " done" : "") },
    onCheck && h("input", { type: "checkbox", checked: !!check, "aria-label": title + " erledigt", onchange: onCheck }),
    h("span", { className: "t" }, title, sub && h("small", {}, sub)),
    onDelete && h("button", { type: "button", "aria-label": title + " löschen", onclick: onDelete }, "×"));
}
function form(fields, label, submit) {
  const f = h("form", { autocomplete: "off" }, ...fields, h("button", { type: "submit", className: "main" }, label));
  f.onsubmit = ev => { ev.preventDefault(); submit(Object.fromEntries(new FormData(f)), f); };
  return f;
}
const input = (name, type, extra) => h("input", { name, type, ...extra });
const remove = (list, id) => change(() => { S[list] = S[list].filter(x => x.id !== id); });
const toggleHabit = (key, on) => change(() => { if (on) S.erledigt[key] = 1; else delete S.erledigt[key]; });
// Erledigte Blöcke behalten ihre Uhrzeit.
const toggleStudy = (x, on) => change(() => { if (on) S.erledigt[x.key] = { von: x.von, bis: x.bis }; else delete S.erledigt[x.key]; });
const hours = min => Math.floor(min / 60) + ":" + pad(min % 60) + " h";
function missingCard(days) {
  const rows = days.flatMap(d => studyOn(d).missing).map(m => row(m.name + ": " + hours(m.min) + " fehlen", short(m.d)));
  S.faecher.forEach(f => {
    const offen = [];
    for (let i = 0; i < 14 && iso(dayPlus(i)) < f.pruefung; i++) offen.push(dayPlus(i).getDay());
    if (f.pruefung > iso(new Date()) && offen.length < 14 && !offen.some(w => S.lerntage.includes(w)))
      rows.push(row(f.name + ": kein Lerntag mehr bis zur Prüfung", "Unter „Mehr“ weitere Lerntage anhaken, z. B. das Wochenende."));
  });
  S.faecher.forEach(f => {
    const zuviel = f.pruefung > iso(new Date()) ? notCatchable(f) : 0;
    if (zuviel) rows.push(row(f.name + ": " + hours(zuviel) + " nicht mehr nachzuholen", "Bis zur Prüfung sind nicht genug Lerntage übrig."));
  });
  return rows.length ? card("Passt nicht in den Plan", rows) : null;
}

const planRow = (d, x) => row(x.titel, timeText(x) + (x.kind === "study" ? " · Lernen" : ""), {
  done: x.done,
  check: x.done,
  onCheck: x.kind === "study" ? ev => toggleStudy(x, ev.target.checked) : x.kind === "todo" ? ev => change(() => { x.ref.fertig = ev.target.checked; }) : null,
});

// ---- Noten ----
const num = v => +String(v).replace(",", ".");
const de = (n, stellen) => n.toLocaleString("de-DE", { minimumFractionDigits: stellen, maximumFractionDigits: 2 });
// Schnitt: Note × ECTS × Gewichtung. Nicht bestandene und unbenotete Module zählen nicht in den Schnitt.
function gradeStats(list) {
  let summe = 0, gewicht = 0, ects = 0;
  list.forEach(n => {
    if (n.note > 4) return;
    ects += n.ects;
    if (n.note) { summe += n.note * n.ects * n.gewicht; gewicht += n.ects * n.gewicht; }
  });
  return { schnitt: gewicht ? summe / gewicht : null, ects };
}
// Notenblätter liegen als Datei in IndexedDB, dafür ist localStorage zu klein.
let blaetter = [], entwurf = null;
// Angefangene Eingaben bleiben, wenn die Seite neu gezeichnet wird.
function keepDraft(f) {
  Object.entries(entwurf || {}).forEach(([k, v]) => { f.elements[k].value = v; });
  f.oninput = () => { entwurf = Object.fromEntries(new FormData(f)); };
  return f;
}
function fileStore(mode, run) {
  return new Promise((ok, fail) => {
    const open = indexedDB.open("planer-dateien", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("blaetter", { keyPath: "id" });
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction("blaetter", mode), req = run(tx.objectStore("blaetter"));
      tx.oncomplete = () => { db.close(); ok(req.result); };
      tx.onabort = () => { db.close(); fail(tx.error); };
    };
  });
}
async function loadSheets() {
  try { blaetter = await fileStore("readonly", st => st.getAll()); } catch { blaetter = []; }
  if (view === "noten") render();
}
async function addSheet(file) {
  if (!file) return;
  if (!["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(file.type)) return alert("Bitte ein PDF oder ein Foto (PNG, JPG, WebP) wählen.");
  if (file.size > 10e6) return alert("Die Datei ist größer als 10 MB.");
  try { await fileStore("readwrite", st => st.put({ id: newId(), name: file.name, datum: iso(new Date()), blob: file })); }
  catch { return alert("Die Datei ließ sich nicht speichern."); }
  loadSheets();
}
async function removeSheet(b) {
  if (!confirm("„" + b.name + "“ löschen?")) return;
  await fileStore("readwrite", st => st.delete(b.id));
  loadSheets();
}
function openSheet(b) {
  const url = URL.createObjectURL(b.blob);
  h("a", { href: url, target: "_blank", rel: "noopener" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---- Kalender-Import (.ics) ----
// Wiederholungen werden in einzelne Termine für die nächsten 6 Monate aufgelöst, so wirken Enddatum und Ausnahmen.
function parseIcs(text) {
  const blocks = [];
  let cur = null, tief = 0;
  text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/).forEach(line => {
    if (line === "BEGIN:VEVENT") { cur = { EXDATE: [] }; tief = 0; return; }
    if (!cur) return;
    if (line === "END:VEVENT") { blocks.push(cur); cur = null; return; }
    if (line.startsWith("BEGIN:")) { tief++; return; } // Erinnerungen (VALARM) überspringen
    if (line.startsWith("END:")) { tief--; return; }
    const m = !tief && line.match(/^([A-Z-]+)(?:;(?:"[^"]*"|[^":])*)?:(.*)$/);
    if (!m) return;
    if (m[1] === "EXDATE") cur.EXDATE.push(...m[2].split(",")); else cur[m[1]] = m[2];
  });
  return blocks;
}
// Zeiten mit "Z" sind UTC, alle anderen gelten als Ortszeit.
function icsDate(v) {
  const m = String(v || "").match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  const date = z ? new Date(Date.UTC(+y, mo - 1, +d, +h, +mi)) : new Date(+y, mo - 1, +d, +(h || 0), +(mi || 0));
  return { date, ganztag: h === undefined };
}
const icsText = v => String(v || "Termin").replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim().slice(0, 100) || "Termin";
const tagNr = d => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
const ICS_WD = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
function occurrences(start, rule, bisNr) {
  if (!rule) return [start];
  const r = Object.fromEntries(rule.split(";").map(x => x.split("="))), schritt = +r.INTERVAL || 1;
  if (!["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(r.FREQ)) return [start];
  const until = r.UNTIL && icsDate(r.UNTIL), tage = r.BYDAY ? r.BYDAY.split(",") : null;
  const montag = n => n - (n + 3) % 7, s0 = tagNr(start), out = [];
  let anzahl = 0;
  for (let n = s0; n <= bisNr && n - s0 < 20000; n++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (n - s0), start.getHours(), start.getMinutes());
    if (until && tagNr(d) > tagNr(until.date)) break;
    const wd = ICS_WD[d.getDay()], monate = (d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth();
    let passt;
    if (r.FREQ === "DAILY") passt = (n - s0) % schritt === 0 && (!tage || tage.includes(wd));
    else if (r.FREQ === "WEEKLY") passt = (montag(n) - montag(s0)) / 7 % schritt === 0 && (tage ? tage.includes(wd) : d.getDay() === start.getDay());
    else if (r.FREQ === "MONTHLY") passt = monate % schritt === 0 && (tage ? tage.some(t => {
      const nr = parseInt(t, 10), letzter = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      return t.slice(-2) === wd && (!nr || (nr > 0 ? Math.ceil(d.getDate() / 7) === nr : -Math.ceil((letzter - d.getDate() + 1) / 7) === nr));
    }) : d.getDate() === start.getDate());
    else passt = monate % (12 * schritt) === 0 && d.getDate() === start.getDate();
    if (!passt) continue;
    out.push(d);
    if (r.COUNT && ++anzahl >= +r.COUNT) break;
  }
  return out;
}
function icsEvents(text) {
  const heute = tagNr(new Date()), ende = heute + 183, out = [], blocks = parseIcs(text);
  const ersetzt = new Set(blocks.filter(b => b["RECURRENCE-ID"]).map(b => b.UID + "|" + icsDate(b["RECURRENCE-ID"])?.date.getTime()));
  blocks.forEach(b => {
    const a = icsDate(b.DTSTART);
    if (!a || b.STATUS === "CANCELLED" || (b.TRANSP === "TRANSPARENT" && !a.ganztag)) return;
    const z = icsDate(b.DTEND), dauer = String(b.DURATION || "").match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/);
    const laenge = z ? z.date - a.date : dauer && b.DURATION ? (((+dauer[1] || 0) * 7 + (+dauer[2] || 0)) * 1440 + (+dauer[3] || 0) * 60 + (+dauer[4] || 0)) * 60000 : a.ganztag ? 864e5 : 0;
    const aus = new Set(b.EXDATE.map(x => icsDate(x)?.date.getTime()));
    occurrences(a.date, b.RRULE, ende).forEach(start => {
      if (aus.has(start.getTime()) || (b.RRULE && ersetzt.has(b.UID + "|" + start.getTime()))) return;
      const stop = new Date(start.getTime() + Math.max(0, laenge)), titel = icsText(b.SUMMARY);
      // Mehrtägige Termine auf die einzelnen Tage aufteilen
      for (let i = 0; i < 62; i++) {
        const tag = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), folgt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i + 1);
        if (i && tag >= stop) break;
        const nr = tagNr(tag);
        if (nr < heute || nr > ende) continue;
        const von = a.ganztag ? "" : i ? "00:00" : hm(start.getHours() * 60 + start.getMinutes());
        const bis = a.ganztag || stop <= start ? "" : stop >= folgt ? "23:59" : hm(stop.getHours() * 60 + stop.getMinutes());
        out.push({ titel, datum: iso(tag), von, bis });
      }
    });
  });
  return out;
}
async function importIcs(file) {
  if (!file) return;
  let neu;
  try {
    if (file.size > 5e6) throw new Error("groß");
    const text = await file.text();
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("Format");
    neu = icsEvents(text);
  } catch { return alert("Das ist keine lesbare Kalenderdatei (.ics, höchstens 5 MB). Ein ZIP von Google bitte vorher entpacken."); }
  const key = e => [e.titel, e.datum, e.von, e.bis].join("|"), da = new Set(S.events.map(key));
  neu = neu.filter(e => !da.has(key(e)) && da.add(key(e)));
  if (!neu.length) return alert("Keine neuen Termine in den nächsten 6 Monaten gefunden.");
  if (neu.length > 3000) return alert("Das sind über 3000 Termine. Bitte nur den Kalender mit deinen festen Terminen exportieren.");
  if (!confirm(neu.length + " Termine für die nächsten 6 Monate übernehmen?")) return;
  change(() => { S.events.push(...neu.map(e => ({ ...e, id: newId(), weekly: false, frei: false, ics: true }))); });
  say(neu.length + " Termine übernommen. Ganztägige kannst du unten als lernfrei anhaken. „↶“ macht den Import rückgängig.");
}
// Ein Haken gilt für alle Tage mit demselben Titel, so ist ein Urlaub mit einem Klick erledigt.
function freiCard() {
  const gruppen = new Map(), today = iso(new Date());
  S.events.filter(e => e.ics && !e.von && e.datum >= today).sort((a, b) => a.datum.localeCompare(b.datum))
    .forEach(e => gruppen.set(e.titel, (gruppen.get(e.titel) || []).concat(e)));
  if (!gruppen.size) return null;
  return card("Importiert, ganztägig: lernfrei?", [...gruppen].map(([titel, list]) => h("label", { className: "row" },
    h("input", { type: "checkbox", checked: list.every(e => e.frei), onchange: ev => change(() => { list.forEach(e => { e.frei = ev.target.checked; }); }) }),
    h("span", { className: "t" }, titel, h("small", {}, short(list[0].datum) + (list.length > 1 ? " bis " + short(list[list.length - 1].datum) + " · " + list.length + " Tage" : ""))))));
}
function removeImported() {
  if (confirm("Alle importierten Termine entfernen? Selbst eingetragene bleiben.")) change(() => { S.events = S.events.filter(e => !e.ics); });
}

const VIEWS = {
  heute() {
    const now = new Date(), d = iso(now), nm = now.getHours() * 60 + now.getMinutes(), plan = planOn(d);
    const open = S.todos.filter(t => !t.fertig), due = S.todos.filter(t => t.datum === d || (!t.fertig && t.datum && t.datum < d));
    const exams = S.faecher.filter(f => f.pruefung && f.pruefung >= d).sort((a, b) => a.pruefung.localeCompare(b.pruefung));
    const study = plan.filter(x => x.kind === "study");
    const done = study.filter(x => x.done).length + due.filter(t => t.fertig).length + S.gewohnheiten.filter(g => S.erledigt[d + "|g" + g.id]).length;
    const all = study.length + due.length + S.gewohnheiten.length, pct = all ? Math.round(done / all * 100) : 0;
    const ring = h("div", { className: "ring", role: "img", "aria-label": all ? pct + " Prozent von heute erledigt" : "Heute nichts zu erledigen" }, h("span", {}, h("b", {}, all ? pct + " %" : "–"), "heute"));
    ring.style.setProperty("--p", pct + "%");
    const next = plan.find(x => mm(x.von) >= nm && !x.done);
    const gruss = now.getHours() < 11 ? "Guten Morgen" : now.getHours() < 18 ? "Guten Tag" : "Guten Abend";
    const hero = h("section", { className: "card hero" },
      h("div", { className: "top" }, h("div", {}, h("div", { className: "wd" }, now.toLocaleDateString("de-DE", { weekday: "long" })),
        h("div", { className: "date" }, now.toLocaleDateString("de-DE", { month: "short" }).replace(".", "") + " ", h("b", {}, String(now.getDate())))), ring),
      h("p", { className: "hallo" }, gruss + (S.name ? ", " + S.name : "") + "."),
      h("p", { className: "sub" }, next ? "Als Nächstes: " + next.titel + " um " + next.von + "." : "Kein Eintrag mehr mit Uhrzeit."),
      !S.name && form([input("name", "text", { className: "n", placeholder: "Wie heißt du?", "aria-label": "Dein Vorname", required: true, maxLength: 40 })], "Speichern", v => change(() => { S.name = v.name.trim(); })));
    const line = (z, titel, sub, x = {}) => h("div", { className: "row" + (x.done ? " done" : x.past ? " past" : "") }, h("span", { className: "z" }, z), h("span", { className: "t" }, titel, sub && h("small", {}, sub)),
      x.onCheck && h("input", { type: "checkbox", checked: !!x.done, "aria-label": titel + " erledigt", onchange: x.onCheck }));
    const tagesplan = card("Tagesplan",
      allDay(d).map(e => line("ganz", e.titel, "ganztägig")),
      plan.map(x => line(x.von, x.titel, timeText(x) + (x.kind === "study" ? " · Lernen" : ""), { done: x.done, past: mm(x.bis) < nm, onCheck: x.kind === "study" ? ev => toggleStudy(x, ev.target.checked) : x.kind === "todo" ? ev => change(() => { x.ref.fertig = ev.target.checked; }) : null })),
      !plan.length && !allDay(d).length && empty("Heute steht nichts mit Uhrzeit an."));
    tagesplan.classList.add("tall");
    const rank = { hoch: 0, mittel: 1, niedrig: 2 };
    const top = open.slice().sort((a, b) => rank[a.prio] - rank[b.prio] || (a.datum || "9").localeCompare(b.datum || "9"));
    const pruef = card("Prüfungen", exams.map(f => h("div", { className: "count" }, h("b", {}, String(Math.round((dt(f.pruefung) - dt(d)) / 864e5))), h("span", {}, "Tage · " + f.name, h("small", {}, short(f.pruefung))))), !exams.length && empty("Keine Prüfung eingetragen."));
    pruef.classList.add("accent");
    const week = Array.from({ length: 7 }, (_, i) => iso(dayPlus(i - ((now.getDay() + 6) % 7))));
    const fortschritt = card("Diese Woche gelernt", S.faecher.map(f => {
      const min = Object.entries(S.erledigt).reduce((s, [k, v]) => { const [day, id] = k.split("|"); return v.von && id === f.id && week.includes(day) ? s + mm(v.bis) - mm(v.von) : s; }, 0);
      const bar = h("i"); bar.style.width = Math.min(100, min / (f.stunden * 60) * 100) + "%";
      return h("div", { className: "prog" }, h("div", {}, h("span", {}, f.name), h("small", {}, hours(min) + " von " + String(f.stunden).replace(".", ",") + " h")), h("div", { className: "bahn" }, bar));
    }), !S.faecher.length && empty("Lege unter „Lernen“ dein erstes Fach an."));
    return [h("div", { className: "home" },
      hero,
      card("To-dos nach Priorität", top.map(t => row(t.titel, ["Priorität " + t.prio, t.datum && "fällig " + short(t.datum)].filter(Boolean).join(" · "), { onCheck: ev => change(() => { t.fertig = ev.target.checked; }) })), !top.length && empty("Keine offenen Aufgaben.")),
      pruef,
      tagesplan,
      missingCard([d]),
      card("Tägliche Aufgaben", S.gewohnheiten.map(g => { const key = d + "|g" + g.id; return row(g.name, null, { done: !!S.erledigt[key], check: !!S.erledigt[key], onCheck: ev => toggleHabit(key, ev.target.checked) }); }), !S.gewohnheiten.length && empty("Unter „Mehr“ anlegen.")),
      fortschritt)];
  },

  kalender() {
    const narrow = window.innerWidth < 700, n = narrow ? 3 : 7, today = iso(new Date());
    const offset = narrow ? 3 * page : 7 * page - ((new Date().getDay() + 6) % 7);
    const days = Array.from({ length: n }, (_, i) => iso(dayPlus(offset + i)));
    const data = days.map(d => ({ d, ev: planOn(d), all: allDay(d) }));
    let from = 7 * 60, to = 21 * 60;
    data.forEach(x => x.ev.forEach(e => { from = Math.min(from, Math.floor(mm(e.von) / 60) * 60); to = Math.max(to, Math.ceil(mm(e.bis) / 60) * 60); }));
    const PX = 40 / 60, y = m => (m - from) * PX, height = (to - from) * PX;
    const grid = h("div", { className: "cal" });
    grid.style.gridTemplateColumns = "30px repeat(" + n + ",minmax(0,1fr))";
    grid.append(h("div"), ...data.map(x => h("div", { className: "dh" + (x.d === today ? " today" : "") }, WD[dt(x.d).getDay()], h("b", {}, String(dt(x.d).getDate())))));
    grid.append(h("div"), ...data.map(x => h("div", { className: "ad" }, x.all.map(e => h("div", { className: "chip", title: "Löschen", onclick: () => askDelete(e) }, e.titel)))));
    const ax = h("div", { className: "ax" });
    ax.style.height = height + "px";
    for (let m = from; m <= to; m += 60) { const s = h("span", {}, pad(m / 60)); s.style.top = y(m) + "px"; ax.append(s); }
    grid.append(ax);
    data.forEach(x => {
      const col = h("div", { className: "col" });
      col.style.height = height + "px";
      col.dataset.d = x.d;
      const put = (el, a, b, left, width) => { Object.assign(el.style, { top: y(a) + "px", height: Math.max(18, y(b) - y(a) - 2) + "px", left: left + "%", width: width + "%" }); col.append(el); };
      const off = x.all.filter(e => e.frei);
      if (off.length) put(h("div", { className: "ev block" }, off.map(e => e.titel).join(", ")), from, to, 0, 100);
      // Überschneidende Einträge nebeneinander
      let group = [], end = -1;
      const flush = () => {
        const lanes = [];
        group.forEach(e => { let i = lanes.findIndex(v => v <= mm(e.von)); if (i < 0) i = lanes.length; lanes[i] = mm(e.bis); e.lane = i; });
        group.forEach(e => { const el = h("div", { className: "ev " + e.kind + (e.done ? " done" : "") }, e.titel, h("br"), timeText(e)); put(el, mm(e.von), mm(e.bis), e.lane * 100 / lanes.length, 100 / lanes.length); drag(el, e, x.d, from, PX); });
        group = [];
      };
      x.ev.forEach(e => { if (group.length && mm(e.von) >= end) flush(); group.push(e); end = Math.max(end, mm(e.bis)); });
      flush();
      grid.append(col);
    });
    return [h("div", { className: "bar" }, h("h1", {}, short(days[0]) + " – " + short(days[n - 1])), h("span", { className: "sp" }),
      h("button", { "aria-label": "Zurück", onclick: () => { page--; render(); } }, "‹"), h("button", { onclick: () => { page = 0; render(); } }, "Heute"), h("button", { "aria-label": "Weiter", onclick: () => { page++; render(); } }, "›")),
      card("Neuer Termin", form([
        input("titel", "text", { className: "n", placeholder: "Titel", required: true, maxLength: 100 }),
        input("datum", "date", { required: true, value: today, "aria-label": "Datum" }),
        h("label", {}, "von", input("von", "time")), h("label", {}, "bis", input("bis", "time")),
        h("label", {}, input("weekly", "checkbox"), "wöchentlich"), h("label", {}, input("frei", "checkbox"), "lernfrei")], "Eintragen", v => {
          if (v.bis && (!v.von || v.bis <= v.von)) return say("Nicht eingetragen: Das Ende muss nach dem Beginn liegen.");
          change(() => S.events.push({ id: newId(), titel: v.titel.trim(), datum: v.datum, von: v.von, bis: v.bis, weekly: !!v.weekly, frei: !v.von && !!v.frei }));
        }), h("div", { id: "msg", role: "status" }, "Ohne Uhrzeit ist der Termin ganztägig. Mit „lernfrei“ gibt es an dem Tag keine Lernblöcke. Ziehen verschiebt, Antippen löscht oder hakt ab.")),
      h("section", { className: "card" }, grid),
      freiCard(),
      card("Kalender importieren",
        h("p", {}, "Lade eine .ics-Datei aus Google Kalender, Outlook oder dem Hochschulportal hoch. Die Termine werden einmal übernommen, spätere Änderungen nicht automatisch."),
        h("input", { type: "file", accept: ".ics,text/calendar", "aria-label": "Kalenderdatei wählen", onchange: ev => { importIcs(ev.target.files[0]); ev.target.value = ""; } }),
        S.events.some(e => e.ics) && h("button", { type: "button", onclick: removeImported }, "Importierte Termine entfernen"))];
  },

  todos() {
    const sorted = S.todos.slice().sort((a, b) => (a.fertig - b.fertig) || (a.datum || "9").localeCompare(b.datum || "9"));
    return [h("h1", {}, "To-dos"), card("Neu", form([
      input("titel", "text", { className: "n", placeholder: "Was ist zu tun?", required: true, maxLength: 100 }),
      h("select", { name: "prio", required: true, "aria-label": "Priorität" }, h("option", { value: "" }, "Priorität"), ["hoch", "mittel", "niedrig"].map(p => h("option", { value: p }, p))),
      h("label", {}, "am", input("datum", "date")), h("label", {}, "um", input("von", "time")),
      input("dauer", "number", { min: 5, max: 600, step: 5, placeholder: "Min.", "aria-label": "Dauer in Minuten" })], "Anlegen", v => {
        change(() => S.todos.push({ id: newId(), titel: v.titel.trim(), prio: v.prio, datum: v.datum || (v.von ? iso(new Date()) : ""), von: v.von, dauer: +v.dauer || 30, fertig: false }));
      })),
      card("Liste", sorted.map(t => row(t.titel, ["Priorität " + t.prio, t.datum && short(t.datum), t.von].filter(Boolean).join(" · "), { done: t.fertig, check: t.fertig, onCheck: ev => change(() => { t.fertig = ev.target.checked; }), onDelete: () => remove("todos", t.id) })), !sorted.length && empty("Noch keine To-dos."))];
  },

  lernen() {
    const week = Array.from({ length: 7 }, (_, i) => iso(dayPlus(i - ((new Date().getDay() + 6) % 7))));
    const next = Array.from({ length: 7 }, (_, i) => iso(dayPlus(i)));
    return [h("h1", {}, "Lernen"),
      missingCard(next),
      card("Nächste Lernblöcke", next.flatMap(d => studyOn(d).map(x => row(x.titel, short(d) + " · " + timeText(x), { done: x.done, check: x.done, onCheck: ev => toggleStudy(x, ev.target.checked) })))),
      card("Fächer und Ziele", S.faecher.map(f => row(f.name, f.stunden + " h pro Woche" + (f.pruefung ? " · Prüfung " + short(f.pruefung) + (f.pruefung <= iso(new Date()) ? " · keine Lernblöcke mehr" : "") : "") + (backlog(f) && !(f.pruefung && f.pruefung <= iso(new Date())) ? " · " + hours(backlog(f)) + " nachzuholen" : "") + " · diese Woche " + Object.keys(S.erledigt).filter(k => k.split("|")[1] === f.id && week.includes(k.split("|")[0])).length + " Blöcke erledigt", { onDelete: () => remove("faecher", f.id) })), !S.faecher.length && empty("Lege dein erstes Fach oder Lernziel an."),
        form([input("name", "text", { className: "n", placeholder: "Fach oder Lernziel", required: true, maxLength: 60 }),
          input("stunden", "number", { required: true, min: 0.5, max: 60, step: 0.5, placeholder: "Std./Woche", "aria-label": "Stunden pro Woche" }),
          h("label", {}, "Prüfung am", input("pruefung", "date", { min: iso(dayPlus(1)) }))], "Hinzufügen", v => change(() => addSubject(v.name, v.stunden, v.pruefung))))];
  },

  noten() {
    const all = gradeStats(S.noten), ziel = S.ectsZiel;
    const semester = [...new Set(S.noten.map(n => n.semester))].sort((a, b) => (a || 99) - (b || 99));
    const info = n => [n.note ? (n.note > 4 ? "nicht bestanden (" + de(n.note, 1) + ")" : "Note " + de(n.note, 1)) : "bestanden, unbenotet", de(n.ects, 0) + " ECTS", n.note && n.gewicht !== 1 && "Gewichtung × " + de(n.gewicht, 0)].filter(Boolean).join(" · ");
    return [h("h1", {}, "Noten"),
      card("Übersicht",
        row(all.schnitt ? "Schnitt " + de(Math.floor(all.schnitt * 100 + 1e-6) / 100, 2) : "Noch kein Schnitt", "gewichtet nach ECTS und Gewichtung"),
        row(de(all.ects, 0) + " von " + de(ziel, 0) + " ECTS", Math.min(100, Math.round(all.ects / ziel * 100)) + " % geschafft"),
        h("label", {}, "ECTS-Ziel", h("input", { type: "number", min: 1, max: 600, value: ziel, onchange: ev => { const v = +ev.target.value; if (v > 0) change(() => { S.ectsZiel = v; }); } }))),
      card("Note eintragen", keepDraft(form([
        input("name", "text", { className: "n", placeholder: "Modul", required: true, maxLength: 80 }),
        input("note", "text", { inputMode: "decimal", placeholder: "Note (leer = unbenotet)", pattern: "[1-4]([.,][0-9])?|5([.,]0)?", title: "Zwischen 1,0 und 5,0" }),
        input("ects", "number", { required: true, min: 0.5, max: 60, step: 0.5, placeholder: "ECTS" }),
        h("label", {}, "Gewichtung", input("gewicht", "number", { min: 0, max: 10, step: "any", value: 1 })),
        input("semester", "number", { min: 1, max: 20, placeholder: "Sem.", "aria-label": "Semester" })], "Speichern", v => { entwurf = null; change(() => S.noten.push({ id: newId(), name: v.name.trim(), note: v.note ? num(v.note) : 0, ects: +v.ects, gewicht: v.gewicht === "" ? 1 : +v.gewicht, semester: +v.semester || 0 })); })),
        h("p", {}, "Gewichtung 1 ist normal, 2 zählt doppelt, 0 zählt nicht in den Schnitt. Wie deine Hochschule rechnet, steht in der Prüfungsordnung.")),
      ...semester.map(sem => {
        const list = S.noten.filter(n => n.semester === sem), st = gradeStats(list);
        return card((sem ? sem + ". Semester" : "Ohne Semester") + (st.schnitt ? " · Schnitt " + de(Math.floor(st.schnitt * 100 + 1e-6) / 100, 2) : "") + " · " + de(st.ects, 0) + " ECTS",
          list.map(n => row(n.name, info(n), { onDelete: () => remove("noten", n.id) })));
      }),
      card("Notenblatt",
        blaetter.map(b => h("div", { className: "row" }, h("span", { className: "t" }, b.name, h("small", {}, "abgelegt " + short(b.datum))),
          h("button", { type: "button", onclick: () => openSheet(b) }, "Öffnen"),
          h("button", { type: "button", "aria-label": b.name + " löschen", onclick: () => removeSheet(b) }, "×"))),
        h("input", { type: "file", accept: ".pdf,image/png,image/jpeg,image/webp", "aria-label": "Notenblatt einlegen", onchange: ev => addSheet(ev.target.files[0]) }),
        h("p", {}, "Die Datei bleibt auf diesem Gerät. Noten werden daraus nicht automatisch gelesen, und die Sicherung enthält die Datei nicht."))];
  },

  einstellungen() {
    if (!S.start) return [h("h1", {}, "Wofür lernst du?"), h("p", {}, "Drei Angaben, dann steht dein Plan. Alles bleibt nur auf diesem Gerät."),
      card("Erstes Fach", form([
        input("fach", "text", { className: "n", placeholder: "Fach oder Lernziel", required: true, maxLength: 60 }),
        h("label", {}, "Prüfung am", input("pruefung", "date", { min: iso(dayPlus(1)) })),
        input("stunden", "number", { required: true, min: 0.5, max: 60, step: 0.5, placeholder: "Std./Woche", "aria-label": "Stunden pro Woche" }),
        input("name", "text", { placeholder: "Dein Vorname (optional)", maxLength: 40 })], "Plan anzeigen", v => {
          view = "lernen";
          change(() => { S.name = v.name.trim(); S.start = true; addSubject(v.fach, v.stunden, v.pruefung); });
        }))];
    const file = h("input", { type: "file", accept: "application/json", "aria-label": "Sicherung laden", onchange: ev => importFile(ev.target.files[0]) });
    return [h("h1", {}, "Einstellungen"),
      card("Du", form([input("name", "text", { className: "n", placeholder: "Dein Vorname", value: S.name, maxLength: 40 }),
        h("select", { name: "farbe", "aria-label": "Farbe" }, ["orange", "rot", "blau", "weiss"].map(c => h("option", { value: c, selected: S.farbe === c }, c === "weiss" ? "weiß" : c))),
        h("label", {}, "Lerntage:"), [1, 2, 3, 4, 5, 6, 0].map(w => h("label", {}, input("tag" + w, "checkbox", { checked: S.lerntage.includes(w) }), WD[w]))], "Speichern", v => {
          change(() => { S.name = v.name.trim(); S.farbe = v.farbe; S.lerntage = [0, 1, 2, 3, 4, 5, 6].filter(w => v["tag" + w]); });
        })),
      card("Tägliche Aufgaben", S.gewohnheiten.map(g => row(g.name, null, { onDelete: () => remove("gewohnheiten", g.id) })),
        form([input("name", "text", { className: "n", placeholder: "z. B. 2 Liter trinken", required: true, maxLength: 60 })], "Hinzufügen", v => change(() => S.gewohnheiten.push({ id: newId(), name: v.name.trim() })))),
      card("Sicherung", h("p", {}, "Deine Daten liegen nur in diesem Browser. Lade ab und zu eine Sicherung herunter."),
        h("div", { className: "bar" }, h("button", { onclick: exportFile }, "Sicherung herunterladen"), h("label", {}, "Sicherung laden", file)))];
  },
};

function addSubject(name, stunden, pruefung) {
  const n = new Date();
  S.faecher.push({ id: newId(), name: name.trim(), stunden: +stunden, pruefung, seit: iso(n), seitMin: n.getHours() * 60 + n.getMinutes() });
}
function askDelete(e) {
  if (confirm("„" + e.titel + "“ löschen?" + (e.weekly ? " Das entfernt alle Wochen." : ""))) remove("events", e.id);
}
function say(text) { const m = document.getElementById("msg"); if (m) m.textContent = text; }

// Ziehen verschiebt in 15-Minuten-Schritten, Antippen löscht (Termin) oder hakt ab.
function drag(el, e, day, from, PX) {
  el.onpointerdown = ev => {
    if (ev.button) return;
    ev.preventDefault();
    const x0 = ev.clientX, y0 = ev.clientY, grab = ev.clientY - el.getBoundingClientRect().top;
    let moved = false;
    el.setPointerCapture(ev.pointerId);
    const stop = () => { el.onpointermove = el.onpointerup = el.onpointercancel = null; el.style.transform = ""; el.classList.remove("drag"); };
    el.onpointercancel = stop;
    el.onpointermove = m => {
      if (!moved && Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return;
      moved = true;
      el.classList.add("drag");
      el.style.transform = "translate(" + (m.clientX - x0) + "px," + (m.clientY - y0) + "px)";
    };
    el.onpointerup = u => {
      stop();
      if (!moved) {
        if (e.kind === "event") askDelete(e.ref);
        else if (e.kind === "study") toggleStudy(e, !e.done);
        else change(() => { e.ref.fertig = !e.ref.fertig; });
        return;
      }
      const col = [...document.querySelectorAll(".col")].find(c => { const r = c.getBoundingClientRect(); return u.clientX >= r.left && u.clientX < r.right; });
      if (!col) return;
      const len = mm(e.bis) - mm(e.von);
      let a = Math.round((from + (u.clientY - grab - col.getBoundingClientRect().top) / PX) / 15) * 15;
      a = Math.max(0, Math.min(a, 1439 - len));
      const datum = col.dataset.d;
      if (e.kind === "event" && e.ref.weekly && datum !== day) return say("Wöchentliche Termine lassen sich nur in der Uhrzeit verschieben.");
      change(() => {
        if (e.kind === "study") S.verschoben[e.key] = { datum, von: hm(a), bis: hm(a + len) };
        else {
          e.ref.von = hm(a);
          if (e.kind === "event") { if (!e.open) e.ref.bis = hm(a + len); if (!e.ref.weekly) e.ref.datum = datum; }
          else e.ref.datum = datum;
        }
      });
    };
  };
}

function exportFile() {
  const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(S, null, 2)], { type: "application/json" })), download: "planer-sicherung-" + iso(new Date()) + ".json" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function importFile(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const ok = data && typeof data === "object" && Object.entries(EMPTY).every(([k, v]) => !(k in data) || (Array.isArray(v) ? Array.isArray(data[k]) : typeof data[k] === typeof v));
    if (!ok) throw new Error("Format");
    if (confirm("Die aktuellen Daten durch die Sicherung ersetzen?")) change(() => { S = Object.assign(structuredClone(EMPTY), data); });
  } catch { alert("Diese Datei ist keine gültige Sicherung."); }
}

function render() {
  document.documentElement.dataset.theme = S.farbe;
  const v = S.start ? view : "einstellungen", y = window.scrollY;
  document.getElementById("app").replaceChildren(...[].concat(VIEWS[v]()).filter(Boolean));
  const nav = document.getElementById("nav");
  nav.hidden = !S.start;
  nav.style.display = S.start ? "" : "none";
  nav.replaceChildren(...[["heute", "Heute"], ["kalender", "Kalender"], ["todos", "To-dos"], ["lernen", "Lernen"], ["noten", "Noten"], ["einstellungen", "Mehr"]]
    .map(([k, l]) => h("button", { className: k === v ? "on" : "", onclick: () => { view = k; page = 0; render(); window.scrollTo(0, 0); } }, l)),
    h("button", { "aria-label": "Rückgängig", disabled: !undoStack.length, onclick: undo }, "↶"));
  window.scrollTo(0, y);
}

// Ältere Fächer: Nachholen zählt erst ab jetzt.
S.faecher.forEach(f => { if (!f.seit) f.seit = iso(new Date()); });
let narrowNow = window.innerWidth < 700;
window.addEventListener("resize", () => { const n = window.innerWidth < 700; if (n !== narrowNow) { narrowNow = n; page = 0; render(); } });
render();
loadSheets();
let tag = iso(new Date());
const newDay = () => { if (!document.hidden && tag !== iso(new Date())) { tag = iso(new Date()); render(); } };
// Zurück in der App: neu zeichnen, wenn heute noch nicht geplant wurde.
const back = () => { if (!document.hidden && (tag !== iso(new Date()) || S.beginn.d !== iso(new Date()))) { tag = iso(new Date()); render(); } };
document.addEventListener("visibilitychange", back);
window.addEventListener("focus", back);
setInterval(newDay, 60000);
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
