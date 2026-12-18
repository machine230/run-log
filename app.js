// Run Log: a static running site built from your own Strava data.
// Reads window.STRAVA_ACTIVITIES / STRAVA_META / STRAVA_BESTS / STRAVA_SHOES from
// data/activities.js, plus the optional goal files in data/. No network calls.
"use strict";

const $ = id => document.getElementById(id);
const CSV_KEY = "activity-log-csv-v1";
const UNIT_KEY = "activity-log-units";
const RUN_TYPES = new Set(["Run", "TrailRun", "VirtualRun"]);
const PACE_TYPES = new Set(["Run", "TrailRun", "VirtualRun", "Walk", "Hike"]);
const M_PER_MI = 1609.344, M_PER_KM = 1000, FT_PER_M = 3.28084, HALF_M = 20990;
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const BIB_COLORS = ["#ff6a3d", "#2f6fb5", "#2e8b57", "#b5452f", "#7a4cc2", "#c98a12"];

const META = window.STRAVA_META || null;
const BESTS = window.STRAVA_BESTS || null;
const SHOES = window.STRAVA_SHOES || null;
const SNAPSHOT = (window.STRAVA_ACTIVITIES || []).map(a => ({ ...a, source: "connector" }));
let csvRows = loadCsv();
let all = [];
let units = localStorage.getItem(UNIT_KEY) || "mi";
let histLimit = 50;
const YEAR = new Date().getFullYear();

// ---------- helpers ----------
const parseLocal = s => new Date(s); // "YYYY-MM-DDTHH:MM:SS" reads as local time
const unitM = () => (units === "mi" ? M_PER_MI : M_PER_KM);
const distNum = m => m / unitM();
function dist(m, digits = 1) {
  return `${distNum(m).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${units}`;
}
function whole(m) { return Math.round(distNum(m)).toLocaleString(); }
function elev(m) {
  if (m == null) return null;
  return units === "mi" ? `${Math.round(m * FT_PER_M).toLocaleString()} ft` : `${Math.round(m).toLocaleString()} m`;
}
function hms(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m ${String(sec % 60).padStart(2, "0")}s`;
}
function clock(sec) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
const hours = sec => Math.round(sec / 3600).toLocaleString();
function paceStr(secPerUnit, withUnit = true) {
  if (!isFinite(secPerUnit) || secPerUnit <= 0) return null;
  const s = Math.round(secPerUnit);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}${withUnit ? ` /${units}` : ""}`;
}
// A pace is trustworthy when there is real distance and the speed is plausible.
function validPace(a) {
  if (!PACE_TYPES.has(a.type) || a.distance_m < 400 || a.moving_s <= 0) return false;
  const speed = a.distance_m / a.moving_s;
  return RUN_TYPES.has(a.type) ? speed >= 1.6 && speed <= 7 : speed >= 0.5 && speed <= 3;
}
const actPace = a => (validPace(a) ? a.moving_s / distNum(a.distance_m) : NaN);
function speedStr(a) {
  if (!a.distance_m || !a.moving_s) return null;
  return `${(distNum(a.distance_m) / (a.moving_s / 3600)).toFixed(1)} ${units === "mi" ? "mph" : "km/h"}`;
}
const fmtDate = (d, o = { month: "short", day: "numeric", year: "numeric" }) => d.toLocaleDateString(undefined, o);
const niceType = t => t.replace(/([a-z])([A-Z])/g, "$1 $2");
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v; else if (k === "style") e.style.cssText = v; else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
const sum = (rows, f) => rows.reduce((s, r) => s + (f(r) || 0), 0);
function startOfWeek(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function relDay(d) {
  const days = Math.round((new Date(isoDay(new Date())) - new Date(isoDay(d))) / 864e5);
  return days === 0 ? "today" : days === 1 ? "yesterday" : days < 7 ? `${days} days ago` : fmtDate(d, { month: "short", day: "numeric" });
}
function stat(label, value, note) { return el("div", { class: "stat" }, el("span", {}, label), el("strong", {}, value), note ? el("small", {}, note) : null); }
const isGeneric = n => /^((morning|afternoon|evening|lunch|night) )?(run|ride|walk)$/i.test(n.trim());

// ---------- data ----------
function merge() {
  const byId = new Map();
  for (const a of csvRows) byId.set(a.id, a);
  for (const a of SNAPSHOT) byId.set(a.id, a); // connector data wins over CSV
  all = [...byId.values()].map(a => ({ ...a, d: parseLocal(a.date) })).sort((x, y) => y.d - x.d);
}
const last365 = rows => rows.filter(a => a.d >= new Date(Date.now() - 365 * 864e5));
const runsOf = rows => rows.filter(a => RUN_TYPES.has(a.type));

// ---------- hero ----------
function renderHero() {
  const yr = last365(all), runs = runsOf(yr);
  const halves = runs.filter(a => a.distance_m >= HALF_M);
  const since = META?.strava_since ? `On Strava since ${META.strava_since}. ` : "";
  const copy = $("hero-copy");
  copy.replaceChildren(since,
    el("b", {}, `${runs.length} runs and ${whole(sum(runs, a => a.distance_m))} ${units === "mi" ? "miles" : "km"}`),
    " in the last 12 months, plus rides and walks.");
  $("hero-stats").replaceChildren(
    stat("runs", runs.length.toLocaleString(), "12 months"),
    stat(units === "mi" ? "miles" : "km", whole(sum(runs, a => a.distance_m)), "running"),
    stat("halves", halves.length, "13.1 mi or more"),
    stat("hours", hours(sum(yr, a => a.moving_s)), "all sports"));

  const lr = runsOf(all)[0];
  $("latest").replaceChildren(lr ? `Latest run: ${lr.name}, ${dist(lr.distance_m)}, ${relDay(lr.d)}` : "No runs loaded yet.");

  const box = $("fresh");
  box.classList.remove("stale");
  if (META) {
    const f = parseLocal(META.fetched_at || META.built_at), age = (Date.now() - f) / 864e5;
    box.classList.toggle("stale", age > 7);
    box.textContent = `Strava data as of ${fmtDate(f)}, ${f.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` +
      (age > 7 ? `. ${Math.floor(age)} days old, time to refresh.` : ". Covers the last 12 months.") +
      (csvRows.length ? ` Plus ${csvRows.length.toLocaleString()} from CSV.` : "");
  } else box.textContent = "No Strava snapshot loaded.";

  const ytd = runsOf(all).filter(a => a.d.getFullYear() === YEAR);
  $("hero-bib").replaceChildren(
    el("div", { class: "bib-top", style: "--c:#ff6a3d" }, `${YEAR} in ${units === "mi" ? "miles" : "km"}`),
    el("div", { class: "bib-num" }, whole(sum(ytd, a => a.distance_m))),
    el("div", { class: "bib-sub" }, `${units === "mi" ? "miles" : "km"} run this year`),
    el("div", { class: "bib-meta" }, `${ytd.length} runs`, el("small", {}, `${new Set(ytd.map(a => isoDay(a.d))).size} days on my feet`)),
    el("div", { class: "dots-bottom" }));
}

// ---------- charts ----------
function barChart(target, items, { fmt, cls = "", hotMax = false, emptyLabel = "" } = {}) {
  const vals = items.map(i => i.value || 0), max = Math.max(1e-9, ...vals);
  const top = hotMax ? vals.indexOf(Math.max(...vals)) : -1;
  target.replaceChildren(...items.map((i, n) => {
    const has = i.value != null && i.value > 0, hot = n === top && has;
    return el("div", { class: "col", title: i.title || "" },
      el("div", { class: `v${hot ? " hot" : ""}` }, has ? fmt(i.value) : emptyLabel),
      el("div", { class: `b ${hot ? "hot" : has ? cls : "empty"}`, style: `height:${has ? Math.max(2, (i.value / max) * 78) : 2}%` }),
      el("div", { class: "l" }, i.label));
  }));
}
function lastMonths(n) {
  const now = new Date(), out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: MONTHS[d.getMonth()], d });
  }
  return out;
}

// ---------- year so far ----------
function longestStreak(runs) {
  const days = [...new Set(runs.map(a => isoDay(a.d)))].sort();
  let best = { n: 0, end: null }, cur = 0, prev = null;
  for (const k of days) {
    const d = new Date(k + "T12:00:00");
    cur = prev && Math.round((d - prev) / 864e5) === 1 ? cur + 1 : 1;
    if (cur > best.n) best = { n: cur, end: d };
    prev = d;
  }
  return best;
}
// Compare this year with last year up to the same date, once the data covers all of last year.
function yearCompare(miles, unitWord) {
  const cover = META?.coverage_start ? parseLocal(META.coverage_start) : null;
  if (!cover || cover > new Date(YEAR - 1, 0, 1)) return [];
  const now = new Date(), same = new Date(YEAR - 1, now.getMonth(), now.getDate(), 23, 59, 59);
  const prev = sum(runsOf(all).filter(a => a.d.getFullYear() === YEAR - 1 && a.d <= same), a => a.distance_m);
  const diff = miles - prev;
  return [" ", el("span", { class: diff >= 0 ? "up" : "down" },
    `${whole(Math.abs(diff))} ${unitWord} ${diff >= 0 ? "ahead of" : "behind"} ${YEAR - 1}`), ` at this point (${whole(prev)} ${unitWord} by ${fmtDate(same, { month: "short", day: "numeric" })} last year).`];
}

function renderYear() {
  $("nav-year").textContent = YEAR; $("year-title").textContent = `${YEAR} so far`;
  const ytdAll = all.filter(a => a.d.getFullYear() === YEAR), runs = runsOf(ytdAll);
  const miles = sum(runs, a => a.distance_m);
  const weeks = Math.max(1, (Date.now() - new Date(YEAR, 0, 1)) / (7 * 864e5));
  const unitWord = units === "mi" ? "miles" : "km";
  $("year-copy").replaceChildren(el("b", {}, `${whole(miles)} ${unitWord} in ${runs.length} runs`),
    ` so far this year. That is about `, el("span", { class: "up" }, `${(distNum(miles) / weeks).toFixed(1)} ${unitWord} a week`), ".",
    ...yearCompare(miles, unitWord));
  const gps = runs.filter(a => a.elev_m != null);
  $("year-stats").replaceChildren(
    stat(unitWord, whole(miles)), stat("runs", runs.length), stat("hours running", hours(sum(runs, a => a.moving_s))),
    stat("elevation", elev(sum(gps, a => a.elev_m)).replace(/ (ft|m)$/, ""), `${units === "mi" ? "feet" : "meters"}, GPS runs only`),
    stat("run days", new Set(runs.map(a => isoDay(a.d))).size));

  const mm = Array.from({ length: 12 }, () => 0);
  for (const a of runs) mm[a.d.getMonth()] += a.distance_m;
  barChart($("year-months"), mm.map((m, i) => ({ label: MONTHS[i], value: distNum(m) || null, title: dist(m) })), { fmt: v => v.toFixed(0), hotMax: true });

  // highlights
  const bigM = mm.indexOf(Math.max(...mm));
  const longest = runs.reduce((m, a) => (a.distance_m > (m?.distance_m || 0) ? a : m), null);
  const fast = runs.filter(a => validPace(a) && !a.manual && a.distance_m >= 4828).sort((a, b) => actPace(a) - actPace(b))[0];
  const streak = longestStreak(runs);
  const halves = runs.filter(a => a.distance_m >= HALF_M);
  const rows = [
    ["Biggest month", el("b", {}, `${MONTHS[bigM]}`), `${dist(mm[bigM])}`],
    longest && ["Longest run", el("b", {}, isGeneric(longest.name) ? fmtDate(longest.d, { weekday: "long", month: "short", day: "numeric" }) : longest.name), `${dist(longest.distance_m, 2)} on ${fmtDate(longest.d, { month: "short", day: "numeric" })}`],
    fast && [`Fastest run, 3 ${units === "mi" ? "mi" : "mi (4.8 km)"}+`, el("b", {}, isGeneric(fast.name) ? fmtDate(fast.d, { weekday: "long", month: "short", day: "numeric" }) : fast.name), `${paceStr(actPace(fast))} over ${dist(fast.distance_m)}`],
    ["Longest streak", el("b", {}, `${streak.n} days in a row`), streak.end ? `ending ${fmtDate(streak.end, { month: "short", day: "numeric" })}` : ""],
    ["Half marathons", el("b", {}, `${halves.length} runs of 13.1 mi or more`), [...halves].reverse().map(h => fmtDate(h.d, { month: "short", day: "numeric" })).join(", ")],
  ].filter(Boolean);
  const ty = BESTS?.this_year || [];
  const pick = t => ty.find(b => b.type === t);
  if (ty.length) rows.push(["Best efforts this year", el("span", {},
    pick("Fastest5k") ? ["5K", el("span", { class: "pr" }, clock(pick("Fastest5k").seconds)), "  "] : null,
    pick("FastestHalfMarathon") ? ["Half", el("span", { class: "pr" }, clock(pick("FastestHalfMarathon").seconds))] : null), ""]);
  $("highlights").replaceChildren(...rows.flatMap(([k, b, s]) => [el("dt", {}, k), el("dd", {}, b, s ? el("small", {}, s) : null)]));
}

// ---------- 50 states ----------
const TILES = { AK:[0,0], ME:[0,10], VT:[1,9], NH:[1,10], WA:[2,0], ID:[2,1], MT:[2,2], ND:[2,3], MN:[2,4], IL:[2,5], WI:[2,6], MI:[2,7], NY:[2,8], RI:[2,9], MA:[2,10],
  OR:[3,0], NV:[3,1], WY:[3,2], SD:[3,3], IA:[3,4], IN:[3,5], OH:[3,6], PA:[3,7], NJ:[3,8], CT:[3,9], CA:[4,0], UT:[4,1], CO:[4,2], NE:[4,3], MO:[4,4], KY:[4,5], WV:[4,6], VA:[4,7], MD:[4,8], DE:[4,9],
  AZ:[5,1], NM:[5,2], KS:[5,3], AR:[5,4], TN:[5,5], NC:[5,6], SC:[5,7], DC:[5,8], OK:[6,3], LA:[6,4], MS:[6,5], AL:[6,6], GA:[6,7], HI:[7,0], TX:[7,3], FL:[7,8] };
const STATE_NAMES = { AK:"Alaska", AL:"Alabama", AR:"Arkansas", AZ:"Arizona", CA:"California", CO:"Colorado", CT:"Connecticut", DC:"Washington DC", DE:"Delaware", FL:"Florida", GA:"Georgia", HI:"Hawaii", IA:"Iowa", ID:"Idaho", IL:"Illinois", IN:"Indiana", KS:"Kansas", KY:"Kentucky", LA:"Louisiana", MA:"Massachusetts", MD:"Maryland", ME:"Maine", MI:"Michigan", MN:"Minnesota", MO:"Missouri", MS:"Mississippi", MT:"Montana", NC:"North Carolina", ND:"North Dakota", NE:"Nebraska", NH:"New Hampshire", NJ:"New Jersey", NM:"New Mexico", NV:"Nevada", NY:"New York", OH:"Ohio", OK:"Oklahoma", OR:"Oregon", PA:"Pennsylvania", RI:"Rhode Island", SC:"South Carolina", SD:"South Dakota", TN:"Tennessee", TX:"Texas", UT:"Utah", VA:"Virginia", VT:"Vermont", WA:"Washington", WI:"Wisconsin", WV:"West Virginia", WY:"Wyoming" };
// Half races by state: the hand list in data/states.js, plus any 13.1+ mi run that
// Strava places in a state the list doesn't have yet.
function stateRaces() {
  const list = (window.HALF_STATES || []).slice();
  const have = new Set(list.map(r => r.state));
  for (const a of runsOf(all).filter(a => a.state && a.distance_m >= HALF_M).sort((x, y) => x.d - y.d)) {
    if (have.has(a.state)) continue;
    have.add(a.state);
    list.push({ state: a.state, race: isGeneric(a.name) ? "Half marathon distance" : a.name, date: isoDay(a.d), time: clock(a.moving_s), official: false });
  }
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

function renderStates() {
  const races = stateRaces();
  if (!races.length) { $("states").hidden = true; return; }
  const by = new Map();
  for (const r of races) { if (!by.has(r.state)) by.set(r.state, []); by.get(r.state).push(r); }
  const GOAL = 51, n = by.size; // 50 states plus Washington DC
  $("states-n").textContent = n;
  $("states-bar").style.width = `${(n / GOAL) * 100}%`;
  const firstYear = races[0].date.slice(0, 4);
  $("states-copy").replaceChildren("The goal: a half marathon in all 50 states plus Washington DC. ", el("b", {}, `${n} done, ${GOAL - n} to go.`), ` ${races.length} race halves since ${firstYear}.`);
  const newest = races.filter(r => !races.some(o => o.state === r.state && o.date < r.date)).pop();
  $("states-sub").textContent = newest ? `Newest state: ${STATE_NAMES[newest.state]}, ${fmtDate(parseLocal(newest.date + "T12:00:00"), { month: "short", year: "numeric" })}` : "";
  const M = window.US_MAP;
  if (M) {
    const svg = s("svg", { viewBox: M.viewBox, class: "us" });
    const label = st => { const d = by.get(st); return d ? `${STATE_NAMES[st]}: ${d.map(x => `${x.race}, ${x.date.slice(0, 4)}, ${x.time}`).join(" · ")}` : `${STATE_NAMES[st]}: not yet`; };
    const show = st => { $("map-tip").textContent = label(st); $("map-tip").classList.toggle("on", by.has(st)); };
    const reset = () => { $("map-tip").textContent = "Hover or tap a state."; $("map-tip").classList.remove("on"); };
    const glow = s("defs", {}, s("filter", { id: "glow", x: "-50%", y: "-50%", width: "200%", height: "200%" },
      s("feGaussianBlur", { stdDeviation: "6", result: "b" }), s("feMerge", {}, s("feMergeNode", { in: "b" }), s("feMergeNode", { in: "SourceGraphic" }))));
    svg.append(glow);
    const done = [];
    for (const [st, d] of Object.entries(M.states)) {
      if (st === "DC") continue;
      const p = s("path", { d, class: by.has(st) ? "st done" : "st", tabindex: "0" });
      p.append(s("title", {}, label(st)));
      p.addEventListener("mouseenter", () => show(st)); p.addEventListener("focus", () => show(st)); p.addEventListener("click", () => show(st));
      p.addEventListener("mouseleave", reset);
      if (by.has(st)) done.push(p); else svg.append(p);
    }
    for (const p of done) svg.append(p); // draw done states last so their glow sits on top
    if (M.separator) svg.append(s("path", { d: M.separator, class: "sep" }));
    const dc = s("circle", { cx: M.dc.cx, cy: M.dc.cy, r: 9, class: by.has("DC") ? "st dc done" : "st dc", tabindex: "0" });
    dc.append(s("title", {}, label("DC"))); dc.addEventListener("mouseenter", () => show("DC")); dc.addEventListener("click", () => show("DC")); dc.addEventListener("mouseleave", reset);
    svg.append(dc);
    $("tilemap").replaceChildren(svg);
    // state codes on the done states
    requestAnimationFrame(() => { for (const p of done) { const b = p.getBBox(); svg.append(s("text", { x: b.x + b.width / 2, y: b.y + b.height / 2 + 5, class: "stl" }, [...by.keys()].find(k => M.states[k] === p.getAttribute("d")))); } });
  }
  $("race-log").replaceChildren(...races.slice().reverse().map(r => {
    const first = !races.some(o => o.state === r.state && o.date < r.date);
    return el("li", {}, el("span", { class: `st${first ? " first" : ""}` }, r.state),
      el("div", {}, el("b", {}, r.race), el("small", {}, `${fmtDate(parseLocal(r.date + "T12:00:00"))}${first ? " · new state" : ""}`)),
      el("em", {}, r.time, el("small", {}, r.official ? "chip time" : "moving time")));
  }));
}

// ---------- half marathon bibs ----------
function renderHalves() {
  const recent = new Set(runsOf(last365(all)).filter(a => a.distance_m >= HALF_M));
  const extra = runsOf(all).filter(a => a.half && !recent.has(a));
  const halves = [...recent, ...extra].sort((a, b) => a.d - b.d);
  const shown = halves.filter(a => !a.notitle), hidden = halves.length - shown.length;
  const yrHalves = shown.filter(a => a.d.getFullYear() === YEAR).length;
  $("halves-copy").replaceChildren(el("b", {}, `Ran ${yrHalves} half${yrHalves === 1 ? "" : "s"} in ${YEAR}.`));
  const hs = $("halves-stats");
  if (hs) {
    hs.hidden = !halves.length;
    if (halves.length) {
      const tot = sum(halves, a => a.moving_s), totD = sum(halves, a => a.distance_m);
      const fastest = halves.reduce((b, a) => (a.moving_s < b.moving_s ? a : b));
      const secPerM = tot / totD; // average pace over all the miles actually run
      hs.replaceChildren(
        stat("average half time", clock(secPerM * 21097.5), `13.1 mi at average pace, ${halves.length} halves`),
        stat("average pace", paceStr(secPerM * unitM(), false), `per ${units}, over ${dist(totD, 1)}`),
        stat("fastest", clock(fastest.moving_s), fmtDate(fastest.d, { month: "short", day: "numeric" })));
    }
  }
  $("bibs").replaceChildren(...shown.map((a, i) => el("div", { class: "bib" },
    el("div", { class: "bib-top", style: `--c:${BIB_COLORS[i % BIB_COLORS.length]}` }, a.notitle ? "\u00a0" : isGeneric(a.name) ? "Half marathon distance" : a.name),
    el("div", { class: "bib-num" }, clock(a.moving_s)),
    el("div", { class: "bib-sub" }, "moving time"),
    el("div", { class: "bib-meta" }, `${dist(a.distance_m, 2)}, ${fmtDate(a.d, { weekday: "short", month: "short", day: "numeric" })}`,
      el("small", {}, `${paceStr(actPace(a)) || ""} pace`)),
    el("div", { class: "dots-bottom" }))));
}

// ---------- records ----------
function renderRecords() {
  $("yr-head").textContent = `${BESTS?.year || YEAR} best`;
  const labels = [["FastestMile", "Mile"], ["Fastest5k", "5K"], ["Fastest10k", "10K"], ["FastestHalfMarathon", "Half marathon"]];
  if (!BESTS) { $("records").hidden = true; if ($("nav-records")) $("nav-records").hidden = true; return; }
  const find = (list, t) => (list || []).find(b => b.type === t);
  const nameOf = id => all.find(a => a.id === id)?.name;
  $("pb").replaceChildren(...labels.map(([t, label]) => {
    const at = find(BESTS.all_time, t), ty = find(BESTS.this_year, t);
    const atDate = at ? fmtDate(parseLocal(at.date + "T12:00:00")) : "";
    const tyDate = ty ? fmtDate(parseLocal(ty.date + "T12:00:00"), { month: "short", day: "numeric" }) : "";
    return el("tr", {}, el("td", {}, label),
      el("td", { class: "t" }, at ? clock(at.seconds) : "–"), el("td", { class: "d" }, atDate),
      el("td", { class: "t y" }, ty ? clock(ty.seconds) : "–"),
      el("td", { class: "d" }, tyDate, ty && nameOf(ty.activity_id) ? ` · ${nameOf(ty.activity_id)}` : ""));
  }));
}

// ---------- training (inline SVG charts, no libraries) ----------
let range = "months";
const narrow = () => window.innerWidth < 640;
const NS = "http://www.w3.org/2000/svg";
function s(tag, attrs = {}, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
function ticks(max, n = 4) { return Array.from({ length: n + 1 }, (_, i) => (max / n) * i); }
function compact(v) { return v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${Math.round(v)}`; }
// Smooth line through points (Catmull-Rom to Bezier).
function smooth(pts) {
  if (pts.length < 2) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  return d;
}
function frame(W, H) { return s("svg", { viewBox: `0 0 ${W} ${H}`, class: "svgc", role: "img" }); }
function tip(node, text) { node.append(s("title", {}, text)); return node; }

function volumeChart() {
  const runs = runsOf(all), W = narrow() ? 400 : 760, H = narrow() ? 260 : 300, L = 40, R = 44, T = 14, B = 34;
  let buckets;
  if (range === "months") {
    buckets = lastMonths(12).map(m => ({ label: `${m.label} ${String(m.d.getFullYear()).slice(2)}`, test: a => a.d.getFullYear() === m.d.getFullYear() && a.d.getMonth() === m.d.getMonth(), name: fmtDate(m.d, { month: "long", year: "numeric" }) }));
  } else {
    const wk = startOfWeek(new Date());
    buckets = Array.from({ length: 16 }, (_, i) => { const d0 = new Date(wk); d0.setDate(d0.getDate() - (15 - i) * 7); const d1 = new Date(d0); d1.setDate(d1.getDate() + 7);
      return { label: `${MONTHS[d0.getMonth()]} ${d0.getDate()}`, test: a => a.d >= d0 && a.d < d1, name: `Week of ${fmtDate(d0)}` }; });
  }
  const em = units === "mi" ? FT_PER_M : 1;
  for (const b of buckets) { const rs = runs.filter(b.test); b.dist = distNum(sum(rs, a => a.distance_m)); b.elev = sum(rs.filter(a => a.elev_m != null), a => a.elev_m) * em; b.n = rs.length; }
  const dMax = niceMax(Math.max(...buckets.map(b => b.dist))), eMax = niceMax(Math.max(...buckets.map(b => b.elev)));
  const iw = W - L - R, ih = H - T - B, bw = iw / buckets.length;
  const svg = frame(W, H);
  for (const t of ticks(dMax)) {
    const y = T + ih - (t / dMax) * ih;
    svg.append(s("line", { x1: L, x2: W - R, y1: y, y2: y, class: "grid" }), s("text", { x: L - 8, y: y + 4, class: "ax", "text-anchor": "end" }, compact(t)),
      s("text", { x: W - R + 8, y: y + 4, class: "ax" }, compact((t / dMax) * eMax)));
  }
  svg.append(s("text", { x: 12, y: T + ih / 2, class: "ax", transform: `rotate(-90 12 ${T + ih / 2})`, "text-anchor": "middle" }, units === "mi" ? "miles" : "km"),
    s("text", { x: W - 10, y: T + ih / 2, class: "ax", transform: `rotate(90 ${W - 10} ${T + ih / 2})`, "text-anchor": "middle" }, units === "mi" ? "feet" : "meters"));
  const pts = [];
  buckets.forEach((b, i) => {
    const h = (b.dist / dMax) * ih, x = L + i * bw;
    svg.append(tip(s("rect", { x: x + bw * 0.18, y: T + ih - h, width: bw * 0.64, height: Math.max(h, 1), rx: 2, class: "bar" }),
      `${b.name}: ${b.dist.toFixed(1)} ${units}, ${b.n} runs, ${Math.round(b.elev).toLocaleString()} ${units === "mi" ? "ft" : "m"} climbed`));
    if (narrow() ? i % 3 === 0 : (range === "months" || i % 2 === 0)) svg.append(s("text", { x: x + bw / 2, y: H - 12, class: "ax", "text-anchor": "middle" }, narrow() && range === "months" ? b.label.slice(0, 3) : b.label));
    pts.push([x + bw / 2, T + ih - (b.elev / eMax) * ih]);
  });
  svg.append(s("path", { d: smooth(pts), class: "eline" }), ...pts.map(p => s("circle", { cx: p[0], cy: p[1], r: 3, class: "edot" })));
  $("vol-title").textContent = `${units === "mi" ? "Miles" : "Kilometers"} per ${range === "months" ? "month, last 12 months" : "week, last 16 weeks"}`;
  $("vol-unit").textContent = units === "mi" ? "Miles" : "Kilometers";
  $("vol-chart").replaceChildren(svg);
}

function cumulativeChart() {
  const runs = runsOf(all).filter(a => a.d.getFullYear() === YEAR).sort((a, b) => a.d - b.d);
  const W = narrow() ? 400 : 760, H = narrow() ? 250 : 300, L = 40, R = narrow() ? 78 : 100, T = 14, B = 30, iw = W - L - R, ih = H - T - B;
  const start = new Date(YEAR, 0, 1), end = new Date(YEAR + 1, 0, 1), span = end - start;
  let tot = 0; const pts = [[L, T + ih]];
  const total = distNum(sum(runs, a => a.distance_m));
  // past years: weekly totals saved from Strava, plus any runs the site has for that year
  const meta = window.STRAVA_META || {}, from = meta.coverage_start ? new Date(meta.coverage_start) : new Date(0);
  const weeks = JSON.parse(JSON.stringify(meta.past_weeks || {}));
  for (const a of runsOf(all)) {
    const y = a.d.getFullYear(); if (y >= YEAR || a.d < from) continue;
    const w = Math.min(52, Math.floor((a.d - new Date(y, 0, 1)) / (7 * 864e5)));
    (weeks[y] = weeks[y] || Array(53).fill(0))[w] += a.distance_m;
  }
  const past = Object.entries(weeks).filter(([y]) => +y < YEAR).map(([y, w]) => { let c = 0; return { y, cum: w.map(v => (c += distNum(v))) }; });
  const best = Math.max(0, ...past.map(p => p.cum[52])), top = Math.max(total, best) * 1.05, yMax = top > 500 ? Math.ceil(top / 200) * 200 : niceMax(top);
  const close = p => p.cum[52] >= 0.9 * Math.max(total, best);
  for (const a of runs) { tot += distNum(a.distance_m); pts.push([L + ((a.d - start) / span) * iw, T + ih - (tot / yMax) * ih]); }
  const svg = frame(W, H);
  svg.append(s("defs", {}, s("linearGradient", { id: "cumfill", x1: 0, x2: 0, y1: 0, y2: 1 }, s("stop", { offset: "0", "stop-color": "#ff6a3d", "stop-opacity": "0.18" }), s("stop", { offset: "1", "stop-color": "#ff6a3d", "stop-opacity": "0" }))));
  for (const t of ticks(yMax)) { const y = T + ih - (t / yMax) * ih; svg.append(s("line", { x1: L, x2: W - R, y1: y, y2: y, class: "grid" }), s("text", { x: L - 8, y: y + 4, class: "ax", "text-anchor": "end" }, compact(t))); }
  MONTHS.forEach((m, i) => { if (narrow() && i % 2) return; const x = L + ((new Date(YEAR, i, 1) - start) / span) * iw; svg.append(s("text", { x: x + 4, y: H - 10, class: "ax" }, m)); });
  // even-pace line: what the same total would look like spread evenly over the year so far
  const nowX = L + ((Math.min(Date.now(), end) - start) / span) * iw, last = pts[pts.length - 1];
  svg.append(s("line", { x1: L, y1: T + ih, x2: nowX, y2: last[1], class: "even" }));
  const labels = [];
  for (const p of past.sort((x, y) => x.cum[52] - y.cum[52])) {
    const xy = p.cum.map((v, k) => [L + (Math.min(365, (k + 1) * 7) / 365) * iw, T + ih - (v / yMax) * ih]);
    svg.append(tip(s("path", { d: `M${L},${T + ih} ` + xy.map(q => `L${q[0]},${q[1]}`).join(" "), class: close(p) ? "pyear near" : "pyear" }), `${p.y}: ${Math.round(p.cum[52]).toLocaleString()} ${units}`));
    labels.push({ y: xy[52][1], t: `${p.y} · ${compact(Math.round(p.cum[52]))}`, near: close(p) });
  }
  labels.push({ y: pts[pts.length - 1][1], t: `${YEAR} · ${Math.round(total).toLocaleString()} ${units}`, cur: true });
  labels.sort((p, q) => p.y - q.y).forEach((l, i, arr) => { if (i && l.y - arr[i - 1].y < 13) l.y = arr[i - 1].y + 13; });
  labels.forEach(l => svg.append(s("text", { x: W - R + 8, y: l.y + 4, class: l.cur ? "plabel cur" : l.near ? "plabel near" : "plabel" }, l.t)));
  const path = pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ");
  svg.append(s("path", { d: `${path} L${last[0]},${T + ih} Z`, fill: "url(#cumfill)" }), s("path", { d: path, class: "cline" }),
    s("circle", { cx: last[0], cy: last[1], r: 5, class: "cdot" }));
  $("cum-title").textContent = `Running total, ${YEAR}`;
  $("cum-copy").textContent = `${units === "mi" ? "Miles" : "Kilometers"} added up through the year, with every year since ${past.length ? Math.min(...past.map(p => +p.y)) : YEAR} in grey. Lighter grey years came close to this one. The dashed line is ${YEAR} at an even pace.`;
  $("cum-chart").replaceChildren(svg);
}

function paceChart() {
  const runs = last365(runsOf(all)).filter(a => validPace(a) && a.distance_m >= M_PER_MI).sort((a, b) => a.d - b.d);
  const W = narrow() ? 400 : 520, H = 280, L = 50, R = 12, T = 12, B = 30, iw = W - L - R, ih = H - T - B;
  const svg = frame(W, H);
  if (!runs.length) { $("pace-chart").replaceChildren(svg); return; }
  const paces = runs.map(actPace), lo = Math.min(...paces), hi = Math.max(...paces);
  const pad = 20, yMin = Math.floor((lo - pad) / 30) * 30, yMax = Math.ceil((hi + pad) / 30) * 30;
  const t0 = runs[0].d, t1 = new Date(), sp = t1 - t0;
  const X = d => L + ((d - t0) / sp) * iw, Y = p => T + ((p - yMin) / (yMax - yMin)) * ih; // faster (smaller) is higher
  const step = Math.max(30, Math.ceil((yMax - yMin) / 4 / 30) * 30);
  for (let p = yMin; p <= yMax; p += step) svg.append(s("line", { x1: L, x2: W - R, y1: Y(p), y2: Y(p), class: "grid" }), s("text", { x: L - 6, y: Y(p) + 4, class: "ax", "text-anchor": "end" }, paceStr(p, false)));
  for (let i = 0; i < 12; i += 2) { const d = new Date(t1.getFullYear(), t1.getMonth() - 11 + i, 1); if (d >= t0) svg.append(s("text", { x: X(d), y: H - 10, class: "ax", "text-anchor": "middle" }, MONTHS[d.getMonth()])); }
  runs.forEach((a, i) => svg.append(tip(s("circle", { cx: X(a.d), cy: Y(paces[i]), r: 3, class: "pdot" }), `${fmtDate(a.d)}: ${paceStr(paces[i])} over ${dist(a.distance_m)}`)));
  const avg = runs.map((a, i) => { const w = runs.slice(Math.max(0, i - 9), i + 1); return [X(a.d), Y(sum(w, r => r.moving_s) / sum(w, r => distNum(r.distance_m)))]; });
  svg.append(s("path", { d: smooth(avg), class: "pline" }));
  $("pace-copy").textContent = `Every run over a mile, with a 10-run average. Faster is higher. Moving time, ${runs.length} runs.`;
  $("pace-chart").replaceChildren(svg);
}

function dowChart() {
  const runs = last365(runsOf(all)), names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const c = names.map(() => ({ n: 0, m: 0 }));
  for (const a of runs) { const g = c[(a.d.getDay() + 6) % 7]; g.n++; g.m += a.distance_m; }
  const W = narrow() ? 400 : 520, H = 280, L = 44, R = 90, T = 8, rowH = (H - T * 2) / 7, max = niceMax(Math.max(...c.map(g => g.n))), top = Math.max(...c.map(g => g.n));
  const svg = frame(W, H);
  c.forEach((g, i) => {
    const y = T + i * rowH, w = (g.n / max) * (W - L - R);
    svg.append(s("text", { x: L - 8, y: y + rowH / 2 + 4, class: "ax", "text-anchor": "end" }, names[i]),
      tip(s("rect", { x: L, y: y + rowH * 0.2, width: Math.max(w, 1), height: rowH * 0.6, rx: 3, class: g.n === top ? "bar hot" : "bar cool" }), `${names[i]}: ${g.n} runs, ${dist(g.m)}`),
      s("text", { x: L + w + 8, y: y + rowH / 2 + 4, class: "ax strong" }, `${g.n} · ${whole(g.m)} ${units}`));
  });
  $("dow-chart").replaceChildren(svg);
}

function distHistogram() {
  const runs = last365(runsOf(all)).filter(a => a.distance_m > 0);
  const edges = units === "mi" ? [0, 3, 5, 7, 10, 13.1] : [0, 5, 8, 12, 16, 21.1];
  const bins = edges.map((e, i) => ({ lo: e, hi: edges[i + 1] ?? Infinity, n: 0 }));
  for (const a of runs) { const v = distNum(a.distance_m); bins.find(b => v >= b.lo && v < b.hi).n++; }
  const W = narrow() ? 400 : 760, H = 240, L = 34, R = 6, T = 22, B = 30, iw = W - L - R, ih = H - T - B, bw = iw / bins.length, max = niceMax(Math.max(...bins.map(b => b.n)));
  const svg = frame(W, H);
  for (const t of ticks(max)) { const y = T + ih - (t / max) * ih; svg.append(s("line", { x1: L, x2: W - R, y1: y, y2: y, class: "grid" }), s("text", { x: L - 8, y: y + 4, class: "ax", "text-anchor": "end" }, Math.round(t))); }
  const top = Math.max(...bins.map(b => b.n));
  bins.forEach((b, i) => {
    const h = (b.n / max) * ih, x = L + i * bw, label = b.hi === Infinity ? `${b.lo}+ ${units}` : narrow() ? `${b.lo}-${b.hi}` : `${b.lo} to ${b.hi} ${units}`;
    svg.append(tip(s("rect", { x: x + bw * 0.12, y: T + ih - h, width: bw * 0.76, height: Math.max(h, 1), rx: 3, class: b.n === top ? "bar hot" : "bar" }), `${label}: ${b.n} runs`),
      s("text", { x: x + bw / 2, y: T + ih - h - 6, class: "ax strong", "text-anchor": "middle" }, b.n),
      s("text", { x: x + bw / 2, y: H - 10, class: "ax", "text-anchor": "middle" }, label));
  });
  $("hist-chart").replaceChildren(svg);
}

function renderFun() {
  // All time: fixed totals for runs before the site's data starts, plus every run since.
  const meta = window.STRAVA_META || {}, pre = meta.pre_totals || { distance_m: 0, moving_s: 0, elev_m: 0 };
  const from = meta.coverage_start ? new Date(meta.coverage_start) : new Date(0);
  const runs = runsOf(all).filter(a => a.d >= from);
  const m = pre.distance_m + sum(runs, a => a.distance_m), mi = m / M_PER_MI;
  const ft = (pre.elev_m + sum(runs.filter(a => a.elev_m != null), a => a.elev_m)) * FT_PER_M;
  const items = [
    [Math.round(mi / 26.2).toLocaleString(), "marathons' worth of running, counting every mile ever logged"],
    [(mi / 2853).toFixed(1), el("span", {}, "trips from Seattle to New York, at ", el("b", {}, "2,853 miles"), " each")],
    [(ft / 29032).toFixed(1), "climbs of Everest, measured in total elevation gain"],
    [((pre.moving_s + sum(runs, a => a.moving_s)) / 86400).toFixed(1), "days spent actually moving, start to stop"],
  ];
  $("fun").replaceChildren(...items.map(([n, t]) => el("div", { class: "fun-item" }, el("strong", {}, n), el("p", {}, t))));
}

function renderTraining() {
  document.querySelectorAll("[data-range]").forEach(b => b.classList.toggle("on", b.dataset.range === range));
  volumeChart(); cumulativeChart(); paceChart(); dowChart(); distHistogram(); renderFun();
  const yr = last365(runsOf(all));
  $("train-note").textContent = `Runs only. ${yr.filter(a => a.elev_m == null).length} treadmill or manual runs count toward distance but have no elevation. Hover a bar or dot for details.`;
  const by = new Map();
  for (const a of last365(all)) { const g = by.get(a.type) || { n: 0, s: 0, m: 0 }; g.n++; g.s += a.moving_s; g.m += a.distance_m; by.set(a.type, g); }
  $("by-sport").replaceChildren(el("span", { class: "label", style: "margin:0;align-self:center" }, "12 months by sport"),
    ...[...by].sort((x, y) => y[1].s - x[1].s).map(([t, g]) => el("span", { class: "chip" }, el("b", {}, niceType(t)), ` ${g.n} · ${hours(g.s)} h · ${whole(g.m)} ${units}`)));
}
document.querySelectorAll("[data-range]").forEach(b => b.addEventListener("click", () => { range = b.dataset.range; renderTraining(); }));
let wasNarrow = narrow(), rt;
window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); renderTraining(); } }, 150); });

// ---------- shoes ----------
const SHOE_LIFE_MI = 500; // a common point to think about replacing a running shoe
function renderShoes() {
  const sec = $("shoes");
  if (!SHOES || !SHOES.shoes.length) { sec.hidden = true; return; }
  const list = SHOES.shoes, active = list.filter(x => !x.retired).sort((a, b) => b.distance_m - a.distance_m);
  const total = sum(list, x => x.distance_m), yr = last365(runsOf(all));
  $("shoes-copy").replaceChildren(el("b", {}, `${list.length} pairs and ${whole(total)} ${units === "mi" ? "miles" : "km"}`),
    ` logged on Strava. ${active.length} pairs are in the rotation right now.`);
  $("shoe-cards").replaceChildren(...active.map(x => {
    const used = yr.filter(a => a.gear === x.id), lastUse = used[0];
    const lifeMi = x.distance_m / M_PER_MI, pct = Math.min(100, (lifeMi / SHOE_LIFE_MI) * 100);
    const nk = (x.nickname || "").toLowerCase();
    const label = nk && nk !== x.brand.toLowerCase() && nk !== x.model.toLowerCase() ? x.nickname : "";
    return el("div", { class: "shoe" },
      el("div", { class: "shoe-brand" }, x.brand),
      el("div", { class: "shoe-model" }, x.model),
      label ? el("div", { class: "shoe-nick" }, `"${label}"`) : null,
      el("div", { class: "shoe-miles" }, whole(x.distance_m), el("span", {}, units === "mi" ? " mi" : " km")),
      el("div", { class: `wear${pct >= 90 ? " old" : ""}` }, el("div", { style: `width:${pct}%` })),
      el("div", { class: "shoe-meta" }, pct >= 100 ? `Past ${SHOE_LIFE_MI} mi. Time to think about a new pair.` : `${Math.round(pct)}% of a ${SHOE_LIFE_MI} mi life`),
      el("div", { class: "shoe-meta" }, used.length ? `${used.length} runs in 12 months · last on ${fmtDate(lastUse.d, { month: "short", day: "numeric" })}` : "No runs in the last 12 months"));
  }));
  const by = new Map();
  for (const x of list) { const g = by.get(x.brand) || { n: 0, m: 0 }; g.n++; g.m += x.distance_m; by.set(x.brand, g); }
  const rows = [...by].sort((a, b) => b[1].m - a[1].m), max = rows[0][1].m;
  $("brands").replaceChildren(...rows.map(([b, g], i) => el("div", { class: "brand-row" }, el("span", {}, b),
    el("div", { class: "track" }, el("div", { class: i === 0 ? "fill hot" : "fill", style: `width:${(g.m / max) * 100}%` })),
    el("b", {}, `${whole(g.m)} ${units} · ${g.n} ${g.n === 1 ? "pair" : "pairs"}`))));
}

// ---------- log ----------
function historyRows() {
  const sport = $("f-sport").value, from = $("f-from").value, to = $("f-to").value, q = $("f-q").value.trim().toLowerCase();
  return all.filter(a => {
    if (sport === "__run" ? !RUN_TYPES.has(a.type) : sport && a.type !== sport) return false;
    const day = isoDay(a.d);
    if (from && day < from) return false;
    if (to && day > to) return false;
    return !q || a.name.toLowerCase().includes(q);
  });
}
function renderHistory() {
  const rows = historyRows().slice(0, 50), withE = rows.filter(a => a.elev_m != null);
  $("hist-cards").replaceChildren(stat($("f-sport").value === "__run" ? "runs" : "activities", rows.length.toLocaleString()), stat("distance", dist(sum(rows, a => a.distance_m))),
    stat("moving time", hms(sum(rows, a => a.moving_s))), stat("elevation", elev(sum(withE, a => a.elev_m)) || "n/a", `${withE.length} with GPS`));
  const body = rows.slice(0, histLimit).map(a => {
    const tags = [];
    if (a.manual) tags.push(el("span", { class: "tag", title: "Entered by hand, no GPS or sensors" }, "manual"));
    else if (a.indoor) tags.push(el("span", { class: "tag", title: "No GPS, likely treadmill or indoor" }, "indoor"));
    if (a.source === "csv") tags.push(el("span", { class: "tag" }, "CSV"));
    const pace = paceStr(actPace(a)) || (!PACE_TYPES.has(a.type) ? speedStr(a) : null);
    return el("tr", {}, el("td", {}, fmtDate(a.d)), el("td", { class: "name" }, a.name, ...tags), el("td", {}, niceType(a.type)),
      el("td", { class: "num" }, a.distance_m ? dist(a.distance_m, 2) : el("span", { class: "missing" }, "none")),
      el("td", { class: "num" }, hms(a.moving_s)),
      el("td", { class: "num" }, pace || el("span", { class: "missing" }, "n/a")),
      el("td", { class: "num" }, elev(a.elev_m) || el("span", { class: "missing" }, "not recorded")));
  });
  if (!rows.length) body.push(el("tr", {}, el("td", { colspan: "7" }, "No activities match these filters.")));
  $("hist").replaceChildren(...body);

}
function fillSportFilter() {
  const sel = $("f-sport"), keep = sel.options.length ? sel.value : "__run";
  sel.replaceChildren(el("option", { value: "" }, "All sports"), el("option", { value: "__run" }, "All running"),
    ...[...new Set(all.map(a => a.type))].sort().map(t => el("option", { value: t }, niceType(t))));
  sel.value = [...sel.options].some(o => o.value === keep) ? keep : "__run";
}

// ---------- data ----------
function renderData() {
  const facts = [];
  if (META) {
    const f = parseLocal(META.fetched_at);
    facts.push(["Source", META.source], ["Last refresh", `${fmtDate(f)} at ${f.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`],
      ["Window", `${fmtDate(parseLocal(META.coverage_start || META.oldest))} to ${fmtDate(parseLocal(META.newest))}`],
      ["Activities", `${SNAPSHOT.length.toLocaleString()} from the connector`]);
    if (BESTS) facts.push(["Best efforts", `From Strava, fetched ${fmtDate(parseLocal(BESTS.fetched_at))}`]);
  } else facts.push(["Source", "No connector snapshot (data/activities.js is missing)."]);
  facts.push(["CSV import", csvRows.length ? `${csvRows.length.toLocaleString()} activities, in this browser` : "None"],
    ["Total shown", `${all.length.toLocaleString()} activities`],
    ["Kept out", "GPS routes, maps, start and end points, places, weather, gear, descriptions"]);
  $("data-source").replaceChildren(...facts.flatMap(([k, v]) => [el("dt", {}, k), el("dd", {}, v)]));
  const runs = runsOf(all);
  const gaps = [
    `Elevation: missing on ${all.filter(a => a.elev_m == null).length} of ${all.length} activities. Treadmill, indoor, and manual entries have none.`,
    `Manual entries: ${all.filter(a => a.manual).length}. These have no GPS, cadence, or max speed.`,
    `Indoor (no GPS, recorded by a watch or app): ${all.filter(a => a.indoor).length}.`,
    `No distance: ${all.filter(a => !a.distance_m).length}. Mostly watch recordings of Peloton classes, logged next to the class itself.`,
    `Pace left out for ${runs.filter(a => !validPace(a)).length} of ${runs.length} runs (too short, no distance, or watch left running).`,
    "Heart rate and splits are not included in this version.",
  ];
  if (csvRows.length) gaps.push("CSV rows have no indoor or manual flag, so their elevation shows only when above zero.");
  $("data-gaps").replaceChildren(...gaps.map(g => el("li", {}, g)));
  $("csv-clear").hidden = !csvRows.length;
}

// ---------- CSV import (fallback, browser only) ----------
function parseCsv(text) {
  const rows = []; let row = [], v = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (q && text[i + 1] === '"') { v += '"'; i++; } else q = !q; }
    else if (c === "," && !q) { row.push(v); v = ""; }
    else if ((c === "\n" || c === "\r") && !q) { if (c === "\r" && text[i + 1] === "\n") i++; row.push(v); rows.push(row); row = []; v = ""; }
    else v += c;
  }
  if (v || row.length) { row.push(v); rows.push(row); }
  return rows;
}
// Strava export dates look like "Apr 19, 2020, 5:49:42 PM" in UTC.
function parseStravaDate(s) {
  const m = /^(\w{3}) (\d{1,2}), (\d{4}),? (\d{1,2}):(\d{2}):(\d{2}) ?(AM|PM)?$/i.exec(s.trim());
  if (!m) { const d = new Date(s); return isNaN(d) ? null : d; }
  let h = Number(m[4]) % 12; if ((m[7] || "").toUpperCase() === "PM") h += 12;
  return new Date(Date.UTC(Number(m[3]), MONTHS.indexOf(m[1]), Number(m[2]), h, Number(m[5]), Number(m[6])));
}
const localIso = d => `${isoDay(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
function importCsv(text) {
  const [head, ...rows] = parseCsv(text.replace(/^﻿/, ""));
  const h = (head || []).map(x => x.trim().toLowerCase());
  const idx = n => h.indexOf(n);
  if (["activity id", "activity date", "activity type"].some(n => idx(n) < 0)) throw new Error("This does not look like activities.csv from a Strava archive.");
  const iKm = idx("distance"), iM = h.lastIndexOf("distance"), iMov = idx("moving time"), iEl = idx("elevation gain"), iEla = idx("elapsed time");
  const out = [];
  for (const r of rows) {
    const d = parseStravaDate(r[idx("activity date")] || "");
    if (!d || !r[idx("activity id")]) continue;
    let m = iM !== iKm ? Number(r[iM]) : NaN;
    if (!isFinite(m) || m <= 0) m = (Number(r[iKm]) || 0) * 1000;
    const e = iEl >= 0 ? Number(r[iEl]) : NaN;
    out.push({ id: String(r[idx("activity id")]), date: localIso(d), type: (r[idx("activity type")] || "Other").replace(/\s+/g, ""),
      name: r[idx("activity name")] || r[idx("activity type")], distance_m: Math.max(0, m),
      moving_s: Number(r[iMov]) || Number(r[iEla]) || 0, elapsed_s: Number(r[iEla]) || 0,
      elev_m: isFinite(e) && e > 0 ? e : null, manual: false, indoor: false, source: "csv" });
  }
  return out;
}
function loadCsv() { try { return JSON.parse(localStorage.getItem(CSV_KEY) || "[]"); } catch { return []; } }

// ---------- photos ----------
function renderPhotos() {
  const cfg = window.SITE_PHOTOS || {};
  if (cfg.hero?.src) { $("hero-photo").src = encodeURI(cfg.hero.src); $("hero-photo").alt = cfg.hero.alt || ""; }
  const list = cfg.gallery || [];
  $("photos").hidden = !list.length; $("nav-photos").hidden = !list.length;
  $("photo-grid").replaceChildren(...list.map((p, i) => el("figure", { class: i === 0 && list.length > 2 ? "tall" : "" },
    el("img", { src: encodeURI(p.src), alt: p.caption || "", loading: "lazy" }), p.caption ? el("figcaption", {}, p.caption) : null)));
}

// ---------- wiring ----------
// ---------- World Marathon Majors ----------
function renderMajors() {
  const list = window.MAJORS || [];
  if (!list.length) { $("majors").hidden = true; return; }
  const done = list.filter(m => m.done);
  $("majors-n").textContent = done.length;
  $("majors-of").textContent = `/ ${list.length}`;
  $("majors-copy").replaceChildren("The next goal: all the World Marathon Majors. ",
    el("b", {}, done.length ? `${done.length} done, ${list.length - done.length} to go.` : `${list.length} to go.`), " Six stars, plus Sydney as the seventh.");
  const ring = m => el("div", { class: m.done ? "ring done" : "ring", title: m.name || m.city },
    el("div", { class: "ring-disc" }, el("span", { class: "ring-code" }, m.code), el("span", { class: "ring-mark" }, m.done ? "✓" : "")),
    el("b", {}, m.city),
    el("small", {}, m.done ? `${m.date.slice(0, 4)}${m.time ? " · " + m.time : ""}` : m.month));
  $("major-rings").replaceChildren(...list.map(ring));
  const bucket = window.BUCKET_MARATHONS || [];
  $("bucket").hidden = !bucket.length;
  if (bucket.length) {
    const bd = bucket.filter(m => m.done).length;
    $("bucket-n").textContent = bd; $("bucket-of").textContent = "done";
    $("bucket-copy").textContent = "Big races on the list that aren't majors. The list keeps growing.";
    const more = el("div", { class: "ring more", title: "More to come" },
      el("div", { class: "ring-disc" }, el("span", { class: "ring-code" }, "…")), el("b", {}, "More"), el("small", {}, "to come"));
    $("bucket-rings").replaceChildren(...bucket.map(ring), more);
  }
}

// ---------- year goals (data/goals.js) ----------
function goalRing(pct, big, small, label, sub, done, mark = null, behind = false) {
  const r = 42, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
  const ang = mark != null ? mark * 2 * Math.PI - Math.PI / 2 : 0;
  const tick = mark != null ? s("line", { x1: 50 + 36 * Math.cos(ang), y1: 50 + 36 * Math.sin(ang), x2: 50 + 48 * Math.cos(ang), y2: 50 + 48 * Math.sin(ang), class: "goal-tick" }, s("title", {}, "where you should be today")) : null;
  return el("div", { class: `goal${done ? " done" : ""}${behind ? " behind" : ""}` },
    s("svg", { viewBox: "0 0 100 100", class: "goal-svg" },
      s("circle", { cx: 50, cy: 50, r, class: "goal-bg" }),
      p > 0 ? s("circle", { cx: 50, cy: 50, r, class: "goal-fg", "stroke-dasharray": `${c * p} ${c}`, transform: "rotate(-90 50 50)" }) : null,
      s("text", { x: 50, y: small ? 50 : 57, class: "goal-big" }, big),
      small ? s("text", { x: 50, y: 66, class: "goal-small" }, small) : null, tick),
    el("b", {}, label), el("small", {}, sub));
}
function renderGoals() {
  const G = window.YEAR_GOALS, box = $("year-goals");
  if (!box) return;
  if (!G) { box.hidden = true; return; }
  const yr = all.filter(a => a.d.getFullYear() === G.year), runs = runsOf(yr);
  const started = YEAR >= G.year, out = [];
  if (G.miles) {
    const mi = sum(runs, a => a.distance_m) / M_PER_MI;
    const s0 = new Date(G.year, 0, 1), e0 = new Date(G.year + 1, 0, 1), now = new Date();
    const frac = Math.max(0, Math.min(1, (now - s0) / (e0 - s0)));
    const perWeek = G.miles / ((e0 - s0) / (7 * 864e5)), diff = mi - G.miles * frac;
    const sub = !started ? `${perWeek.toFixed(1)} mi a week`
      : frac >= 1 ? (mi >= G.miles ? "goal reached" : `${Math.round(G.miles - mi).toLocaleString()} short`)
      : `${Math.round(Math.abs(diff)).toLocaleString()} mi ${diff >= 0 ? "ahead of" : "behind"} pace`;
    out.push(goalRing(mi / G.miles, Math.round(mi).toLocaleString(), `/ ${G.miles.toLocaleString()}`, `${G.miles.toLocaleString()} miles`, sub, mi >= G.miles, started && frac < 1 ? frac : null, started && frac < 1 && diff < 0));
  }
  if (G.marathon) {
    const m = runs.filter(a => a.distance_m >= 42000).sort((x, y) => x.d - y.d)[0];
    out.push(goalRing(m ? 1 : 0, m ? "✓" : "26.2", null, "First marathon", m ? `${clock(m.moving_s)}, ${fmtDate(m.d, { month: "short", day: "numeric" })}` : "not yet", !!m));
  }
  if (G.trail_months) {
    const months = new Set(yr.filter(a => a.type === "TrailRun").map(a => a.d.getMonth()));
    out.push(goalRing(months.size / G.trail_months, String(months.size), `/ ${G.trail_months}`, "Trail run a month", `${months.size} month${months.size === 1 ? "" : "s"} so far`, months.size >= G.trail_months));
  }
  if (G.new_states) {
    const races = stateRaces(), start = `${G.year}-01-01`;
    const before = new Set(races.filter(r => r.date < start).map(r => r.state));
    const fresh = [...new Set(races.filter(r => r.date.startsWith(String(G.year)) && !before.has(r.state)).map(r => r.state))];
    out.push(goalRing(fresh.length / G.new_states, String(fresh.length), `/ ${G.new_states}`, "Halves in new states", fresh.length ? fresh.join(", ") : "none yet", fresh.length >= G.new_states));
  }
  box.hidden = false;
  box.replaceChildren(el("h3", { class: "label" }, `${G.year} goals`), el("div", { class: "goal-row" }, ...out));
}

// ---------- 2027 plan ----------
function renderPlan() {
  const P = window.PLAN || { year: 2027, races: window.PLAN_2027 || [] };
  const list = (P.races || []).slice().sort((a, b) => a.month - b.month);
  if (!list.length) { $("plan").hidden = true; if ($("nav-plan")) $("nav-plan").hidden = true; return; }
  if ($("plan-title")) $("plan-title").textContent = `${P.year}, penciled in`;
  if ($("nav-plan")) $("nav-plan").textContent = P.year;
  const booked = list.filter(r => r.status === "booked").length;
  $("plan-copy").replaceChildren("Races I'm thinking about for next year. ",
    el("b", {}, booked ? `${booked} booked.` : "Nothing is booked yet."), " More may get added.");
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const tag = { idea: "Idea", planned: "Planned", booked: "Booked" };
  $("plan-track").replaceChildren(
    el("div", { class: "plan-months" }, ...MONTHS.map((m, i) => el("span", { class: list.some(r => r.month === i + 1) ? "on" : "" }, m))),
    el("ol", { class: "plan-list" }, ...list.map(r => el("li", { class: `plan-item ${r.status} ${r.kind === "Marathon" ? "full" : "half"}` },
      el("div", { class: "plan-when" }, MONTHS[r.month - 1]),
      el("div", { class: "plan-dot" }),
      el("div", { class: "plan-card" },
        el("span", { class: "plan-tag" }, `${r.kind} · ${tag[r.status] || "Idea"}`),
        el("b", {}, r.name),
        el("small", {}, r.note))))));
}

// ---------- site settings (data/site.js, optional) ----------
function renderSite() {
  const S = window.SITE || {};
  if (S.title) document.title = S.title;
  const ig = $("ig");
  if (ig && $("ig-handle")) {
    const h = (S.instagram || "").replace(/^@/, "").trim();
    ig.hidden = !h;
    if (h) { ig.href = `https://www.instagram.com/${encodeURIComponent(h)}/`; $("ig-handle").textContent = `@${h}`; }
  }
}

function renderAll() {
  document.querySelectorAll("[data-units]").forEach(b => b.classList.toggle("on", b.dataset.units === units));
  renderSite(); renderHero(); renderYear(); renderStates(); renderMajors(); renderPlan(); renderGoals(); renderHalves(); renderRecords(); renderTraining(); renderShoes(); fillSportFilter(); renderHistory();
}
document.querySelectorAll("[data-units]").forEach(b => b.addEventListener("click", () => { units = b.dataset.units; localStorage.setItem(UNIT_KEY, units); renderAll(); }));
for (const id of ["f-sport", "f-from", "f-to", "f-q"]) $(id).addEventListener("input", () => { histLimit = 50; renderHistory(); });
$("f-reset").addEventListener("click", () => { ["f-from", "f-to", "f-q"].forEach(id => ($(id).value = "")); $("f-sport").value = "__run"; renderHistory(); });
$("csv") && $("csv").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const rows = importCsv(await f.text());
    if (!rows.length) throw new Error("No dated activities were found in that file.");
    localStorage.setItem(CSV_KEY, JSON.stringify(rows));
    csvRows = rows; merge(); renderAll();
    const extra = rows.filter(r => !SNAPSHOT.some(s => s.id === r.id)).length;
    $("csv-status").textContent = `Read ${rows.length.toLocaleString()} activities. ${extra.toLocaleString()} are new; the rest were already in the Strava snapshot.`;
  } catch (err) { $("csv-status").textContent = err.message; }
  finally { e.target.value = ""; }
});
$("csv-clear") && $("csv-clear").addEventListener("click", () => {
  if (!confirm("Remove the imported CSV data from this browser?")) return;
  localStorage.removeItem(CSV_KEY); csvRows = []; merge(); renderAll();
  $("csv-status").textContent = "Imported CSV data removed.";
});

merge();
renderPhotos();
renderAll();
