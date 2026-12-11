/* Bike Wrapped engine: turns scraped ride-history text into the stats the page draws.
   Runs entirely in the browser (or Node for tests). No ride data leaves the device. */
(function (root) {
'use strict';
const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const M2FT = 3.28084;

/* ---------- small helpers (Python-like) ---------- */
const sum = a => a.reduce((s, x) => s + x, 0);
const mean = a => sum(a) / a.length;
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const pstdev = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const rd = (x, n = 1) => { const f = 10 ** n; return Math.round(x * f + (x >= 0 ? 1e-9 : -1e-9)) / f; };
const pad = n => String(n).padStart(2, '0');
class Counter extends Map {
  add(k, n = 1) { this.set(k, (this.get(k) || 0) + n); return this; }
  most(n) { const a = [...this.entries()].sort((x, y) => y[1] - x[1]); return n == null ? a : a.slice(0, n); }
  g(k) { return this.get(k) || 0; }
}
const count = (arr, f) => { const c = new Counter(); for (const x of arr) { const k = f(x); if (k != null) c.add(k); } return c; };
const groupBy = (arr, f) => { const m = new Map(); for (const x of arr) { const k = f(x); if (k == null) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
const maxBy = (a, f) => a.reduce((b, x) => (b === undefined || cmp(f(x), f(b)) > 0 ? x : b), undefined);
const minBy = (a, f) => a.reduce((b, x) => (b === undefined || cmp(f(x), f(b)) < 0 ? x : b), undefined);
function cmp(a, b) { if (Array.isArray(a)) { for (let i = 0; i < a.length; i++) { const c = cmp(a[i], b[i]); if (c) return c; } return 0; } return a < b ? -1 : a > b ? 1 : 0; }

/* Dates are "naive New York local time", stored as UTC fields of a JS Date. */
const D = (y, m, d, h = 0, mi = 0) => new Date(Date.UTC(y, m - 1, d, h, mi));
const Y = d => d.getUTCFullYear(), Mo = d => d.getUTCMonth() + 1, Da = d => d.getUTCDate(), H = d => d.getUTCHours(), Mi = d => d.getUTCMinutes();
const wday = d => (d.getUTCDay() + 6) % 7; // Monday = 0
const dayKey = d => `${Y(d)}-${pad(Mo(d))}-${pad(Da(d))}`;
const dayOf = d => D(Y(d), Mo(d), Da(d));
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const addMin = (d, n) => new Date(d.getTime() + n * 6e4);
const ds = d => `${MON[Mo(d) - 1].slice(0, 3)} ${Da(d)}, ${Y(d)}`;
const tm = d => `${H(d) % 12 || 12}:${pad(Mi(d))} ${H(d) < 12 ? 'am' : 'pm'}`;
function iso(d) { // [isoYear, isoWeek]
  const t = dayOf(d), wd = wday(t); const th = addDays(t, 3 - wd); const y = Y(th);
  const jan4 = D(y, 1, 4); const w1 = addDays(jan4, -wday(jan4));
  return [y, Math.round((dayOf(th) - w1) / 6048e5) + 1];
}
const isoMonday = d => addDays(dayOf(d), -wday(d));
const yday = d => Math.round((dayOf(d) - D(Y(d), 1, 1)) / 864e5) + 1;
function nyOffsetHours(utcMs) { // US Eastern DST: 2nd Sun Mar 2am .. 1st Sun Nov 2am
  const y = new Date(utcMs).getUTCFullYear();
  const sun = (m, k) => { const d = D(y, m, 1); return addDays(d, (7 - d.getUTCDay()) % 7 + 7 * (k - 1)); };
  const s = sun(3, 2).getTime() + 7 * 36e5, e = sun(11, 1).getTime() + 6 * 36e5;
  return utcMs >= s && utcMs < e ? -4 : -5;
}
function sun(day, lat = 40.73, lng = -73.99) {
  const n = yday(day), g = 2 * Math.PI / 365 * (n - 1), r = Math.PI / 180;
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(90.833 * r) / (Math.cos(lat * r) * Math.cos(decl)) - Math.tan(lat * r) * Math.tan(decl)) / r;
  return [1, -1].map(sg => { const m = 720 - 4 * (lng + sg * ha) - eq; const utc = dayOf(day).getTime() + m * 6e4; return new Date(utc + nyOffsetHours(utc) * 36e5); });
}
function holidays(y) {
  const nth = (m, wd, k) => { const d = D(y, m, 1); return addDays(d, (wd - wday(d) + 7) % 7 + 7 * (k - 1)); };
  const last = (m, wd) => { const d = addDays(D(y, m + 1, 1), -1); return addDays(d, -((wday(d) - wd + 7) % 7)); };
  const h = [[D(y, 1, 1), "New Year's Day"], [nth(1, 0, 3), 'MLK Day'], [D(y, 2, 14), "Valentine's Day"], [nth(2, 0, 3), "Presidents' Day"],
    [last(5, 0), 'Memorial Day'], [D(y, 6, 19), 'Juneteenth'], [D(y, 7, 4), 'Fourth of July'], [nth(9, 0, 1), 'Labor Day'], [D(y, 10, 31), 'Halloween'],
    [nth(11, 3, 4), 'Thanksgiving'], [D(y, 12, 24), 'Christmas Eve'], [D(y, 12, 25), 'Christmas'], [D(y, 12, 31), "New Year's Eve"]];
  return new Map(h.map(([d, n]) => [dayKey(d), n]));
}
function hav(a, b) {
  const R = 3958.8, r = Math.PI / 180, la1 = a[0] * r, la2 = b[0] * r;
  const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((b[1] - a[1]) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* ---------- station names ---------- */
const norm = s => String(s).toLowerCase().replace(/,.*$/, '').replace(/\bnorth\b/g, 'n').replace(/\bsouth\b/g, 's').replace(/\beast\b/g, 'e').replace(/\bwest\b/g, 'w')
  .replace(/\bstreet\b/g, 'st').replace(/\bavenue\b/g, 'ave').replace(/\bplace\b/g, 'pl').replace(/\bboulevard\b/g, 'blvd').replace(/\broad\b/g, 'rd')
  .replace(/\bsaint\b/g, 'st').replace(/(\d+)(st|nd|rd|th)\b/g, '$1').replace(/[^a-z0-9&]+/g, ' ').trim();

/* ---------- parsing ---------- */
const money = s => parseFloat(String(s).replace(/[$,\s]/g, '').replace('−', '-'));
const DATE_RE = /^(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})$/;
function clock(s) { const m = /(\d{1,2}):(\d{2})\s*([AP]M)/i.exec(s); if (!m) return null; let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; return [h, +m[2]]; }
function parseRide(text) {
  const L = String(text).split('\n').map(x => x.replace(/ /g, ' ').trim()).filter(Boolean);
  const di = L.findIndex(l => DATE_RE.test(l)); if (di < 0) return null;
  const dm = DATE_RE.exec(L[di]);
  const val = re => { const l = L.find(x => re.test(x)); return l ? l.split(':').slice(1).join(':').trim() : null; };
  const st = clock(val(/^Start Time:/i) || ''); if (!st) return null;
  const start = D(+dm[3], MON.indexOf(dm[1]) + 1, +dm[2], st[0], st[1]);
  const durS = val(/^Duration:/i) || '0';
  const hh = /(\d+)\s*h/i.exec(durS), mm = /(\d+)\s*m/i.exec(durS);
  const dur = (hh ? +hh[1] * 60 : 0) + (mm ? +mm[1] : (!hh ? +(/\d+/.exec(durS) || [0])[0] : 0));
  const pr = val(/^Price:/i); const price = pr ? money(pr) : 0;
  const durI = L.findIndex(l => /^Duration:/i.test(l));
  const bike = (L.slice(durI + 1).find(l => /^\d{2,4}-\d{3,5}$/.test(l)) || L[durI + 1] || '?');
  const ride = { start, dur, price, bike, s: null, e: null, end: null, unlock: 0, charge: 0, tax: 0, credit: 0, ebike: null, details: false };
  const y = L.indexOf('YOUR TRIP');
  if (y >= 0) {
    const si = L.findIndex((l, i) => i > y && /^Started at/i.test(l)), ei = L.findIndex((l, i) => i > y && /^Ended at/i.test(l));
    if (si > y + 1 && ei > si + 1) {
      ride.s = L[si - 1]; ride.e = L[ei - 1];
      const et = clock(L[ei]);
      if (et) { let end = D(Y(start), Mo(start), Da(start), et[0], et[1]); if (end < start) end = addDays(end, 1); ride.end = end; }
      const fees = L.slice(ei + 1);
      ride.details = true;
      ride.ebike = fees.some(f => /e-?bike/i.test(f));
      for (let i = 0; i < fees.length;) {
        const lab = fees[i], v0 = fees[i + 1];
        if (v0 == null || !/^[-−]?\$/.test(v0)) { i++; continue; }
        const v = money(v0.replace(/^[-−]\$/, '$-')), l = lab.toLowerCase();
        if (l === 'total') { /* skip */ } else if (l.includes('unlock')) ride.unlock += v; else if (l.includes('tax')) ride.tax += v;
        else if (v < 0 || l.includes('waived') || l.includes('used')) ride.credit += v; else ride.charge += v;
        i += 2;
      }
    }
  }
  if (!ride.end) ride.end = addMin(start, dur);
  return ride;
}

/* ---------- elevation grid ---------- */
function makeElev(E) {
  const bin = typeof atob === 'function' ? atob(E.b64) : Buffer.from(E.b64, 'base64').toString('binary');
  const g = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) g[i] = bin.charCodeAt(i);
  return (lat, lng) => {
    const i = (lat - E.lat0) / E.step, j = (lng - E.lng0) / E.step;
    if (i < 0 || j < 0 || i > E.h - 1 || j > E.w - 1) return null;
    const i0 = Math.floor(i), j0 = Math.floor(j), i1 = Math.min(E.h - 1, i0 + 1), j1 = Math.min(E.w - 1, j0 + 1);
    const c = [[i0, j0], [i0, j1], [i1, j0], [i1, j1]].map(([a, b]) => g[a * E.w + b]);
    if (c.some(v => v === 255)) { const land = c.filter(v => v !== 255); return land.length >= 3 ? mean(land) : null; }
    const fi = i - i0, fj = j - j0;
    return c[0] * (1 - fi) * (1 - fj) + c[1] * (1 - fi) * fj + c[2] * fi * (1 - fj) + c[3] * fi * fj;
  };
}
function climbLine(elev, a, b) { // metres up/down along the straight line a->b, land samples only, 3-pt smoothing
  const miles = hav(a, b), n = Math.max(2, Math.floor(miles / 0.05) + 1), z = [];
  for (let i = 0; i < n; i++) { const t = i / (n - 1), v = elev(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); if (v != null) z.push(v); }
  if (z.length < 2) return { up: 0, down: 0 };
  const sm = z.map((_, i) => { const w = z.slice(Math.max(0, i - 1), i + 2); return mean(w); });
  let up = 0, down = 0; for (let i = 1; i < sm.length; i++) { const d = sm[i] - sm[i - 1]; if (d > 0) up += d; else down -= d; }
  return { up, down };
}

/* ---------- main ---------- */
function build(raw, NYC, WX, opt = {}) {
  const ROUTE_FACTOR = opt.routeFactor || 1.15;
  const SYS = NYC.sys;
  const COORDS = new Map(), byNorm = new Map();
  for (const [k, v] of Object.entries(NYC.stations)) { COORDS.set(k, v); byNorm.set(norm(k), v); }
  const coord = name => { if (!name) return null; let v = COORDS.get(name) || byNorm.get(norm(name)); if (!v) { const parts = norm(name).split(' & '); if (parts.length === 2) v = byNorm.get(parts[1] + ' & ' + parts[0]); } if (v) COORDS.set(name, v); return v ? [v[0], v[1]] : null; };
  const whereC = new Map();
  const where = name => {
    if (!name) return [null, null];
    if (whereC.has(name)) return whereC.get(name);
    coord(name); const v = COORDS.get(name); const r = v ? [NYC.hoods[v[2]], NYC.boros[v[3]]] : [null, null];
    whereC.set(name, r); return r;
  };
  const elev = NYC.elev ? makeElev(NYC.elev) : null;
  const WXI = new Map(); if (WX) WX.time.forEach((t, i) => WXI.set(t, i));

  let rides = (Array.isArray(raw) ? raw : raw.rides || []).map(r => parseRide(typeof r === 'string' ? r : r.text)).filter(Boolean);
  // drop exact duplicates (same start, bike)
  const seenR = new Set(); rides = rides.filter(r => { const k = r.start.getTime() + '|' + r.bike + '|' + r.dur; if (seenR.has(k)) return false; seenR.add(k); return true; });
  if (!rides.length) throw new Error('No rides found in that file.');
  rides.sort((a, b) => a.start - b.start);
  rides.forEach((r, i) => r.n = i + 1);
  for (const r of rides) {
    const a = coord(r.s), b = coord(r.e);
    r.dist = a && b && r.s !== r.e ? hav(a, b) * ROUTE_FACTOR : null;
    r.sb = r.s ? where(r.s)[1] : null; r.eb = r.e ? where(r.e)[1] : null;
  }
  const known = rides.filter(r => r.dist && r.dur >= 2).map(r => r.dist / (r.dur / 60));
  const MED_SPEED = known.length ? median(known) : 7;
  for (const r of rides) {
    r.est = r.dist == null;
    if (r.dist == null) r.dist = MED_SPEED * r.dur / 60;
    r.speed = r.dur ? r.dist / (r.dur / 60) : 0;
    // weather
    r.wx = null;
    if (WX) {
      const hrs = [];
      for (let h = 0; h < Math.max(1, Math.floor((r.dur + Mi(r.start)) / 60) + 1); h++) {
        const t = addMin(r.start, h * 60); const k = `${dayKey(t)}T${pad(H(t))}:00`; if (WXI.has(k)) hrs.push(WXI.get(k));
      }
      if (hrs.length && WX.temperature_2m[hrs[0]] != null) {
        const g = k => Math.max(...hrs.map(h => WX[k][h] || 0));
        r.wx = { t: WX.temperature_2m[hrs[0]], feel: WX.apparent_temperature[hrs[0]], p: g('precipitation'), snow: g('snowfall'), wind: g('wind_speed_10m'), gust: g('wind_gusts_10m'), code: WX.weather_code[hrs[0]] };
      }
    }
    // climb
    const a = coord(r.s), b = coord(r.e);
    const c = elev && a && b && r.s !== r.e ? climbLine(elev, a, b) : null;
    r.up = c ? c.up * M2FT : 0; r.down = c ? c.down * M2FT : 0;
    const [rise, sset] = sun(r.start), t = r.start.getTime();
    r.light = t < rise - 18e5 || t > sset.getTime() + 18e5 ? 'night' : Math.abs(t - rise) <= 18e5 ? 'sunrise' : Math.abs(t - sset) <= 18e5 ? 'sunset' : 'day';
  }

  const rsum = r => ({ wx: r.wx || null, up: Math.round(r.up || 0), n: r.n, date: ds(r.start), time: tm(r.start), s: r.s, e: r.e, dur: r.dur, price: r.price, dist: rd(r.dist, 2), speed: rd(r.speed), est: r.est, bike: r.bike, ebike: r.ebike });
  const route = r => r.s ? `${r.s} → ${r.e}` : null;
  const ym = r => `${Y(r.start)}-${pad(Mo(r.start))}`;
  function streak(units, step) {
    let best = 1, run = 1, bs = units[0], be = units[0], cs = units[0];
    for (let i = 1; i < units.length; i++) {
      if (step(units[i - 1]).getTime() === units[i].getTime()) run++; else { run = 1; cs = units[i]; }
      if (run > best) { best = run; bs = cs; be = units[i]; }
    }
    return [best, bs, be];
  }
  let centers = new Map();
  const cluster_of = name => {
    const c = coord(name); if (!c) return name;
    for (const [k, v] of centers) if (hav(c, v) < 0.4) return k;
    centers.set(name, c); return name;
  };

  function compute(R, label, prior) {
    const o = { label }, n = R.length; o.rides = n;
    const dayMap = new Map(); for (const r of R) dayMap.set(dayKey(r.start), dayOf(r.start));
    const days = [...dayMap.values()].sort((a, b) => a - b);
    const mins = sum(R.map(r => r.dur)), dist = sum(R.map(r => r.dist));
    o.days_active = days.length;
    o.by_year = [...count(R, r => Y(r.start)).entries()].sort((a, b) => a[0] - b[0]);
    const mc = count(R, ym);
    o.by_month = [...mc.entries()].sort((a, b) => cmp(a[0], b[0]));
    const wk = count(R, r => iso(r.start).join('-'));
    o.by_week_avg = rd(n / Math.max(1, wk.size), 1);
    o.time = { minutes: mins, hours: rd(mins / 60), days: rd(mins / 1440, 2), workdays: rd(mins / 480) };
    o.distance = { miles: rd(dist), estimated_share: rd(sum(R.map(r => r.est ? 1 : 0)) / n * 100, 0), chicago: rd(dist / 790, 2), park_loops: rd(dist / 6.1), manhattans: rd(dist / 13.4), brooklyn_bridges: Math.round(dist / 1.1) };
    const durs = R.map(r => r.dur), dists = R.map(r => r.dist), prices = R.map(r => r.price);
    let sp = R.filter(r => r.dur >= 3 && !r.est).map(r => r.speed); if (!sp.length) sp = R.map(r => r.speed);
    o.avg = { dur: rd(mean(durs)), dur_med: median(durs), dist: rd(mean(dists), 2), dist_med: rd(median(dists), 2), cost: rd(mean(prices), 2), cost_med: rd(median(prices), 2), speed: rd(mean(sp)), speed_med: rd(median(sp)) };
    const rc = count(R.filter(r => r.s), route);
    const hc = count(R, r => H(r.start)), wc = count(R, r => wday(r.start));
    o.typical = { route: rc.size ? rc.most(1)[0][0] : null, hour: hc.most(1)[0][0], weekday: WD[wc.most(1)[0][0]], dur: median(durs) };
    let real = R.filter(r => !r.est); if (!real.length) real = R;
    let fast = real.filter(r => r.dur >= 3); if (!fast.length) fast = real;
    o.records = { longest_time: rsum(maxBy(R, r => r.dur)), shortest_time: rsum(minBy(R, r => [r.dur, -r.n])), longest_dist: rsum(maxBy(real, r => r.dist)), shortest_dist: rsum(minBy(real, r => r.dist)),
      fastest: rsum(maxBy(fast, r => r.speed)), slowest: rsum(minBy(fast, r => r.speed)), priciest: rsum(maxBy(R, r => r.price)), cheapest: rsum(minBy(R, r => [r.price, r.n])) };
    o.first = rsum(R[0]); o.latest = rsum(R[n - 1]);
    o.milestones = {}; for (const k of [1, 10, 50, 100, 200, 250, 300, 400, 500, 750, 1000]) if (k <= n) o.milestones[k] = rsum(R[k - 1]);
    const dc = count(R, r => dayKey(r.start)); const bd = dc.most(1)[0]; const bdD = dayMap.get(bd[0]);
    o.biggest_day = { date: ds(bdD), weekday: WD[wday(bdD)], rides: bd[1], list: R.filter(r => dayKey(r.start) === bd[0]).map(rsum) };
    const bw = wk.most(1)[0]; const bwR = R.find(r => iso(r.start).join('-') === bw[0]);
    o.biggest_week = { start: ds(isoMonday(bwR.start)), rides: bw[1] };
    const bm = mc.most(1)[0]; const [bmy, bmm] = bm[0].split('-').map(Number);
    o.biggest_month = { month: `${MON[bmm - 1]} ${bmy}`, rides: bm[1] };
    const by = count(R, r => Y(r.start)).most(1)[0]; o.biggest_year = { year: by[0], rides: by[1] };
    let [b, s_, e_] = streak(days, d => addDays(d, 1)); o.day_streak = { days: b, start: ds(s_), end: ds(e_) };
    const wkM = new Map(); for (const r of R) { const m = isoMonday(r.start); wkM.set(m.getTime(), m); }
    const weeks = [...wkM.values()].sort((a, b) => a - b);
    [b, s_, e_] = streak(weeks, d => addDays(d, 7)); o.week_streak = { weeks: b, start: ds(s_), end: ds(addDays(e_, 6)) };
    const gaps = []; for (let i = 1; i < n; i++) gaps.push([R[i].start - R[i - 1].end, i]);
    o.longest_break = { days: 0, after: rsum(R[0]), ended_by: rsum(R[0]) }; o.avg_gap_hours = 0; o.median_gap_hours = 0;
    if (gaps.length) {
      const [g, i] = maxBy(gaps, x => x); o.longest_break = { days: Math.floor(g / 864e5), after: rsum(R[i - 1]), ended_by: rsum(R[i]) };
      o.avg_gap_hours = rd(mean(gaps.map(x => x[0])) / 36e5); o.median_gap_hours = rd(median(gaps.map(x => x[0])) / 36e5);
      const tt = gaps.filter(([g, i]) => R[i - 1].details && g >= 0 && g < 3 * 36e5);
      if (tt.length) { const [g2, i2] = minBy(tt, x => x); o.turnaround = { minutes: Math.floor(g2 / 6e4), docked: rsum(R[i2 - 1]), next: rsum(R[i2]) }; }
    }
    // stations
    const starts = count(R, r => r.s), ends = count(R, r => r.e);
    const comb = new Counter(); for (const [k, v] of starts) comb.add(k, v); for (const [k, v] of ends) comb.add(k, v);
    o.stations = { starts: starts.most(5), ends: ends.most(5), combined: comb.most(10), unique: comb.size, system: SYS.stations, pct_system: rd(comb.size / SYS.stations * 100),
      one_hit: [...comb].filter(([, v]) => v === 1).map(([k]) => k).sort(), one_hit_count: [...comb.values()].filter(v => v === 1).length };
    const bookends = new Counter();
    for (const d of days) { const dr = R.filter(r => dayKey(r.start) === dayKey(d) && r.s); if (dr.length) { bookends.add(dr[0].s); bookends.add(dr[dr.length - 1].e); } }
    const home = (bookends.size ? bookends : comb).size ? (bookends.size ? bookends : comb).most(1)[0][0] : null;
    const anchor = home ? (comb.most().map(x => x[0]).find(k => k !== home && coord(k) && coord(home) && hav(coord(k), coord(home)) > 0.5) || null) : null;
    o.home = { station: home, uses: comb.g(home), hood: where(home)[0], anchor, anchor_uses: anchor ? comb.g(anchor) : 0, anchor_hood: anchor ? where(anchor)[0] : null };
    // routes
    const by_route = groupBy(R.filter(r => r.s), route);
    const tops = rc.most(10);
    o.routes = tops.map(([k, v]) => { const g = by_route.get(k).map(x => x.dur); return { route: k, count: v, fastest: Math.min(...g), slowest: Math.max(...g), median: median(g), nov_public: null }; });
    o.prs = [...by_route].filter(([, v]) => v.length >= 2).map(([k, v]) => ({ route: k, rides: v.length, pr: Math.min(...v.map(x => x.dur)), pr_date: ds(minBy(v, x => x.dur).start), median: median(v.map(x => x.dur)) }))
      .sort((a, b) => b.rides - a.rides);
    const second = tops.length > 1 ? tops[1][1] : 0;
    o.signature = tops.length ? { route: tops[0][0], count: tops[0][1], ratio: rd(tops[0][1] / Math.max(1, second)), runner_up: tops.length > 1 ? tops[1][0] : null, runner_up_count: second } : null;
    const pairs = [], seen = new Set();
    for (const [k, v] of rc.most()) {
      const [a, b] = k.split(' → '); const key = [a, b].sort().join('\u0000');
      if (a === b || seen.has(key)) continue; seen.add(key);
      pairs.push({ a, b, ab: v, ba: rc.g(`${b} → ${a}`) });
    }
    o.direction = pairs.slice(0, 8);
    o.one_way = pairs.filter(p => p.ab >= 4 && p.ba * 3 <= p.ab).slice(0, 6);
    const rt = R.filter(r => r.s && r.s === r.e); o.round_trips = { count: rt.length, list: rt.map(rsum).slice(0, 10) };
    // discovery
    const seenSt = new Set(prior), newm = new Counter(); let visits = 0, nv = 0;
    for (const r of R) for (const k of [r.s, r.e]) { if (!k) continue; visits++; if (!seenSt.has(k)) { seenSt.add(k); nv++; newm.add(ym(r)); } }
    o.new_stations = [...newm.entries()].sort((a, b) => cmp(a[0], b[0])); o.explorer_score = rd(nv / Math.max(1, visits) * 100);
    // places
    const hoods = new Counter(), boros = new Counter();
    for (const r of R) for (const k of [r.s, r.e]) if (k) { const [h, b] = where(k); if (h) { hoods.add(`${h}, ${b}`); boros.add(b); } }
    o.hoods = hoods.most(8); o.boroughs = boros.most(); o.hood_count = hoods.size;
    const cross = R.filter(r => r.sb && r.eb && r.sb !== r.eb);
    const br = cross.filter(r => (r.sb === 'Manhattan' || r.eb === 'Manhattan') && ['Brooklyn', 'Queens', 'Bronx'].some(x => x === r.sb || x === r.eb));
    o.crossings = { count: cross.length, bridge_likely: br.length, pairs: count(cross, r => `${r.sb} → ${r.eb}`).most(6) };
    const pts = new Map(); for (const k of comb.keys()) { const c = coord(k); if (c) pts.set(k, c); }
    const hc_ = coord(home);
    if (hc_ && pts.size) { const far = maxBy([...pts.keys()], k => hav(pts.get(k), hc_)); o.farthest = { station: far, miles: rd(hav(pts.get(far), hc_), 2) }; }
    if (pts.size) {
      const K = [...pts.keys()];
      o.extremes = { north: maxBy(K, k => pts.get(k)[0]), south: minBy(K, k => pts.get(k)[0]), east: maxBy(K, k => pts.get(k)[1]), west: minBy(K, k => pts.get(k)[1]) };
      const lat0 = Math.cos(40.73 * Math.PI / 180);
      o.territory_sq_mi = rd(hullArea([...pts.values()].map(([la, lo]) => [lo * 69.17 * lat0, la * 69.0])), 1);
      let wsum = 0, la = 0, lo = 0; for (const [k, c] of comb) { const p = pts.get(k); if (p) { wsum += c; la += p[0] * c; lo += p[1] * c; } }
      o.center = [rd(la / wsum, 5), rd(lo / wsum, 5)];
      const near = minBy([...COORDS.entries()].filter(([, v]) => Array.isArray(v)), ([, v]) => hav([v[0], v[1]], o.center));
      o.center_hood = near && hav([near[1][0], near[1][1]], o.center) < 0.5 ? `${NYC.hoods[near[1][2]]}, ${NYC.boros[near[1][3]]}` : null;
    }
    // time
    o.hours = Array.from({ length: 24 }, (_, h) => hc.g(h));
    o.weekdays = Array.from({ length: 7 }, (_, d) => wc.g(d));
    o.heat = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => R.filter(r => wday(r.start) === d && H(r.start) === h).length));
    o.months = Array.from({ length: 12 }, (_, m) => R.filter(r => Mo(r.start) === m + 1).length);
    const persona = sub => {
      if (!sub.length) return null;
      const c = new Counter(); for (const r of sub) { if (r.s) c.add(r.s); } for (const r of sub) { if (r.e) c.add(r.e); }
      return { rides: sub.length, share: rd(sub.length / n * 100, 0), avg_dur: rd(mean(sub.map(r => r.dur))), peak_hour: count(sub, r => H(r.start)).most(1)[0][0], top_station: c.size ? c.most(1)[0][0] : null, avg_speed: rd(mean(sub.map(r => r.speed))) };
    };
    o.weekday_persona = persona(R.filter(r => wday(r.start) < 5)); o.weekend_persona = persona(R.filter(r => wday(r.start) >= 5));
    const early = R.filter(r => H(r.start) >= 4 && H(r.start) < 9).length, late = R.filter(r => H(r.start) >= 21 || H(r.start) < 4).length;
    o.owl = { early, late, score: Math.round((late - early) / n * 100) };
    const clk = r => ((H(r.start) - 4 + 24) % 24) * 60 + Mi(r.start);
    o.earliest = rsum(minBy(R, clk)); o.latest_clock = rsum(maxBy(R, clk));
    const mid = R.filter(r => H(r.start) < 4);
    o.after_midnight = { count: mid.length, to: count(mid, r => r.e).most(3), list: mid.map(rsum).slice(-5) };
    // commutes
    centers = new Map();
    for (const k of comb.keys()) cluster_of(k);
    const cand = new Map();
    for (const r of R) {
      if (r.s && wday(r.start) < 5 && ((H(r.start) >= 6 && H(r.start) < 11) || (H(r.start) >= 16 && H(r.start) < 21)) && cluster_of(r.s) !== cluster_of(r.e)) {
        const k = [cluster_of(r.s), cluster_of(r.e), H(r.start) < 12 ? 'am' : 'pm'].join('\u0000');
        if (!cand.has(k)) cand.set(k, []); cand.get(k).push(r);
      }
    }
    const com = [];
    for (const [k, v] of [...cand].sort((a, b) => b[1].length - a[1].length)) {
      if (v.length < 4) continue; const [a, b, p] = k.split('\u0000');
      const ms = v.map(x => H(x.start) * 60 + Mi(x.start)), md = Math.floor(median(ms));
      com.push({ frm: where(a)[0] || a, to: where(b)[0] || b, frm_station: a, to_station: b, part: p, rides: v.length, minutes: sum(v.map(x => x.dur)),
        depart: `${Math.floor(md / 60) % 12 || 12}:${pad(md % 60)} ${median(ms) < 720 ? 'am' : 'pm'}`, depart_sd: Math.round(pstdev(ms)), dur_med: median(v.map(x => x.dur)), dur_sd: rd(pstdev(v.map(x => x.dur))) });
    }
    o.commutes = com.slice(0, 4);
    o.commute_total = { rides: sum(com.map(c => c.rides)), minutes: sum(com.map(c => c.minutes)) };
    const season = m => [12, 1, 2].includes(m) ? 'Winter' : m < 6 ? 'Spring' : m < 9 ? 'Summer' : 'Fall';
    const sc = count(R, r => season(Mo(r.start))); o.seasons = ['Winter', 'Spring', 'Summer', 'Fall'].map(s => [s, sc.g(s)]);
    const summer = [...mc].filter(([k]) => [6, 7, 8].includes(+k.slice(5))).map(x => x[1]), winter = [...mc].filter(([k]) => [12, 1, 2].includes(+k.slice(5))).map(x => x[1]);
    if (summer.length && winter.length) o.dropoff_pct = Math.round((1 - mean(winter) / mean(summer)) * 100);
    o.holidays = []; for (const r of R) { const h = holidays(Y(r.start)).get(dayKey(r.start)); if (h) o.holidays.push({ holiday: h, ...rsum(r) }); }
    o.light = Object.fromEntries(count(R, r => r.light));
    // money
    const tot = sum(prices);
    o.money = { total: rd(tot, 2), unlock: rd(sum(R.map(r => r.unlock)), 2), charge: rd(sum(R.map(r => r.charge)), 2), tax: rd(sum(R.map(r => r.tax)), 2), credit: rd(sum(R.map(r => r.credit)), 2),
      per_ride: rd(tot / n, 2), per_min: rd(tot / Math.max(1, mins), 3), per_mile: rd(tot / Math.max(0.1, dist), 2), free: prices.filter(p => p === 0).length };
    const bm_ = new Map(), by_ = new Map(); for (const r of R) { bm_.set(ym(r), (bm_.get(ym(r)) || 0) + r.price); by_.set(Y(r.start), (by_.get(Y(r.start)) || 0) + r.price); }
    o.money.by_month = [...bm_].sort((a, b) => cmp(a[0], b[0])).map(([k, v]) => [k, rd(v, 2)]); o.money.by_year = [...by_].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k, rd(v, 2)]);
    let bb = 0, run = 0; for (const p of prices) { run = p === 0 ? run + 1 : 0; bb = Math.max(bb, run); } o.money.free_run = bb;
    const agg = key => maxBy([...groupBy(R, key)].map(([k, g]) => [k, sum(g.map(x => x.price)), g.length]), t => t[1]);
    o.money.top_route = agg(route) || null; o.money.top_station = agg(r => r.s) || null;
    const tw = agg(r => wday(r.start)); o.money.top_weekday = [WD[tw[0]], tw[1], tw[2]];
    const tmn = agg(ym); o.money.top_month = [`${MON[+tmn[0].slice(5) - 1]} ${tmn[0].slice(0, 4)}`, tmn[1], tmn[2]];
    o.money.payg_rides = R.filter(r => r.unlock > 0).length;
    o.money.tax_bagels = Math.round(o.money.tax / 2.0);
    const pg = rides.filter(r => r.unlock > 0 && r.charge > 0);
    if (pg.length) {
      const lp = pg[pg.length - 1], U = lp.unlock, M = rd(lp.charge / lp.dur, 2);
      const nm = sum(R.filter(r => r.unlock === 0).map(r => (U + M * r.dur) * 1.08875)), mem = sum(R.filter(r => r.unlock === 0).map(r => r.price));
      o.money.nonmember = { unlock: U, per_min: M, from_ride: ds(lp.start), would_pay: rd(nm, 2), paid: rd(mem, 2), saved: rd(nm - mem, 2) };
    }
    // bikes
    const kb = R.filter(r => r.ebike != null);
    o.bikes = { ebike: kb.filter(r => r.ebike).length, classic: kb.filter(r => !r.ebike).length, unknown: n - kb.length };
    const q = new Map(); for (const r of kb) { const k = `${Y(r.start)} Q${Math.floor((Mo(r.start) - 1) / 3) + 1}`; if (!q.has(k)) q.set(k, [0, 0]); q.get(k)[r.ebike ? 0 : 1]++; }
    o.bikes.by_quarter = [...q].sort((a, b) => cmp(a[0], b[0])).map(([k, v]) => [k, v[0], v[1]]);
    o.bikes.advantage = [];
    for (const [k, v] of by_route) { const e = v.filter(x => x.ebike).map(x => x.dur), c = v.filter(x => x.ebike === false).map(x => x.dur); if (e.length && c.length) o.bikes.advantage.push({ route: k, ebike: median(e), classic: median(c), ebike_rides: e.length, classic_rides: c.length }); }
    const bc = count(R, r => r.bike); o.bikes.unique = bc.size;
    const reu = [];
    for (const [k, c] of bc) if (c > 1) { const g = R.filter(r => r.bike === k); reu.push({ bike: k, times: c, first: ds(g[0].start), last: ds(g[g.length - 1].start), gap_days: Math.floor((g[g.length - 1].start - g[0].start) / 864e5), rides: g.map(rsum) }); }
    o.bikes.reunions = reu.sort((a, b) => b.times - a.times || b.gap_days - a.gap_days);
    const dig = k => k.replace(/\D/g, ''); const nums = [...bc.keys()].filter(k => dig(k));
    if (nums.length) {
      o.bikes.highest = maxBy(nums, k => +dig(k)); o.bikes.lowest = minBy(nums, k => +dig(k));
      o.bikes.palindromes = nums.filter(k => dig(k) === [...dig(k)].reverse().join(''));
      o.bikes.repeats = nums.filter(k => /(\d)\1\1/.test(dig(k))).sort();
      o.bikes.lucky = nums.filter(k => dig(k).includes('777') || dig(k).endsWith('7777') || new Set(dig(k)).size <= 2).sort();
      o.bikes.sevens = [...nums].sort((a, b) => (dig(b).split('7').length) - (dig(a).split('7').length)).slice(0, 1);
    }
    // comparisons
    const sub_min = sum(R.map(r => 10 + r.dist / 14 * 60)), taxi = sum(R.map(r => 3 + 3.5 * r.dist + 0.35 * r.dur * 0.5 + 2.5)) * 1.18;
    const taxi_min = sum(R.map(r => 4 + r.dist / 11 * 60)), walk_min = sum(R.map(r => r.dist / 3 * 60));
    o.compare = { subway_fares: rd(n * 2.9, 2), subway_minutes: Math.round(sub_min), taxi_cost: Math.round(taxi), taxi_minutes: Math.round(taxi_min), walk_minutes: Math.round(walk_min), walk_hours_saved: rd((walk_min - mins) / 60), gas: rd(dist / 25 * 3.4, 2), co2_lbs: Math.round(dist * 0.89) };
    const score = r => (10 + r.dist / 14 * 60) - r.dur; const bdc = maxBy(real, score);
    o.best_decision = { ride: rsum(bdc), saved: Math.round(score(bdc)) };
    const walky = r => r.dist / 3 * 60 - r.dur; const wdc = minBy(real, walky);
    o.worst_decision = { ride: rsum(wdc), walk_min: Math.round(wdc.dist / 3 * 60) };
    const kcal = sum(R.map(r => r.dur * (r.ebike !== false ? 5 : 8))); o.calories = { kcal: Math.round(kcal), pizza: Math.round(kcal / 285) };
    // outlier
    const F = R.map(r => [r.dur, r.price, r.dist, Math.min(Math.abs(H(r.start) - 14), 24 - Math.abs(H(r.start) - 14))]);
    const mu = [0, 1, 2, 3].map(j => mean(F.map(f => f[j]))), sd = [0, 1, 2, 3].map(j => pstdev(F.map(f => f[j])));
    let zi = 0, zb = -1; F.forEach((f, i) => { const z = sum(f.map((v, j) => Math.abs((v - mu[j]) / (sd[j] + 1e-9)))); if (z > zb) { zb = z; zi = i; } });
    o.unusual = rsum(R[zi]);
    const me = kb.filter(r => r.ebike).length;
    o.vs_others = { month: SYS.month, sys_median: SYS.median_dur, my_median: median(durs), sys_ebike: rd(SYS.ebike_share * 100, 0), my_ebike: rd(me / Math.max(1, kb.length) * 100, 0) };
    // eras
    const qtop = [];
    for (const [k, g] of [...groupBy(R, r => `${Y(r.start)}-${Math.floor((Mo(r.start) - 1) / 3)}`)].sort((a, b) => cmp(a[0], b[0]))) {
      const c = new Counter(); for (const r of g) for (const x of [r.s, r.e]) if (x) c.add(cluster_of(x));
      if (c.size && g.length >= 5) qtop.push([k.split('-').map(Number), c.most(1)[0][0], g.length]);
    }
    const eras = [];
    for (const [k, c, cnt] of qtop) { const l = eras[eras.length - 1]; if (l && l.station === c) { l.end = k; l.rides += cnt; } else eras.push({ station: c, start: k, end: k, rides: cnt }); }
    const SN = ['Winter', 'Spring', 'Summer', 'Fall'];
    for (const e of eras) { e.hood = where(e.station)[0]; e.label = cmp(e.start, e.end) ? `${SN[e.start[1]]} ${e.start[0]} to ${SN[e.end[1]]} ${e.end[0]}` : `${SN[e.start[1]]} ${e.start[0]}`; }
    o.eras = eras;
    const endt = R[n - 1].start, lastuse = new Map(); for (const r of R) for (const k of [r.s, r.e]) if (k) lastuse.set(k, r.start);
    o.forgotten = [...comb.keys()].filter(k => comb.g(k) >= 8 && (endt - lastuse.get(k)) / 864e5 > 90).map(k => ({ station: k, uses: comb.g(k), last: ds(lastuse.get(k)), days: Math.floor((endt - lastuse.get(k)) / 864e5) })).sort((a, b) => b.uses - a.uses).slice(0, 6);
    o.forgotten_routes = [...by_route].filter(([, v]) => v.length >= 5 && (endt - v[v.length - 1].start) / 864e5 > 90).map(([k, v]) => ({ route: k, uses: v.length, last: ds(v[v.length - 1].start), days: Math.floor((endt - v[v.length - 1].start) / 864e5) })).sort((a, b) => b.uses - a.uses).slice(0, 5);
    // weather
    const W = R.filter(r => r.wx);
    if (W.length) {
      const wet = W.filter(r => r.wx.p >= 0.01 && r.wx.snow === 0), snow = W.filter(r => r.wx.snow > 0), cold = W.filter(r => r.wx.t < 35), hot = W.filter(r => r.wx.t >= 85), windy = W.filter(r => r.wx.wind >= 18 || r.wx.gust >= 30);
      const bad = new Set([...wet, ...snow, ...cold, ...hot, ...windy]);
      const bins = [[-99, 32, 'Below 32°F'], [32, 45, '32–44°F'], [45, 60, '45–59°F'], [60, 75, '60–74°F'], [75, 85, '75–84°F'], [85, 199, '85°F and up']];
      o.weather = { coldest: rsum(minBy(W, r => r.wx.feel)), hottest: rsum(maxBy(W, r => r.wx.feel)), wettest: rsum(maxBy(W, r => [r.wx.p, r.wx.snow])), windiest: rsum(maxBy(W, r => [r.wx.gust, r.wx.wind])),
        rain: wet.length, snow: snow.length, cold: cold.length, hot: hot.length, windy: windy.length, tough: bad.size, tough_pct: Math.round(bad.size / W.length * 100),
        median_t: Math.round(median(W.map(r => r.wx.t))), bins: bins.map(([a, b, l]) => [l, W.filter(r => r.wx.t >= a && r.wx.t < b).length]), rain_list: wet.map(rsum).slice(-6) };
    }
    // climb
    const up = sum(R.map(r => r.up));
    o.climb = { up_ft: Math.round(up), down_ft: Math.round(sum(R.map(r => r.down))), esb: rd(up / 1250, 1), statue: Math.round(up / 305), biggest: rsum(maxBy(R, r => r.up)), per_ride: Math.round(up / n) };
    o.climb.hilliest = [...by_route].filter(([, v]) => v[0].up || v[0].down).map(([k, v]) => ({ route: k, rides: v.length, up: Math.round(v[0].up), down: Math.round(v[0].down) })).sort((a, b) => b.up - a.up).slice(0, 5);
    // badges
    const rain = (o.weather || {}).rain || 0, top0 = tops.length ? tops[0][1] : 0;
    o.badges = [
      { name: 'Bridge Boss', got: o.crossings.bridge_likely >= 10, why: `${o.crossings.bridge_likely} likely bridge rides (10 needed)` },
      { name: 'Night Rider', got: mid.length >= 10, why: `${mid.length} rides after midnight (10 needed)` },
      { name: 'Rain Warrior', got: rain >= 5, why: `${rain} rides in the rain (5 needed)` },
      { name: 'Hill Climber', got: o.climb.esb >= 1, why: `${o.climb.esb} Empire State Buildings climbed (1 needed)` },
      { name: 'Creature of Habit', got: top0 / n >= 0.05, why: `Top route is ${Math.round(top0 / n * 100)}% of rides (5% needed)` },
      { name: 'Station Collector', got: comb.size >= 100, why: `${comb.size} stations (100 needed)` },
      { name: 'Streaker', got: o.day_streak.days >= 7, why: `${o.day_streak.days}-day streak (7 needed)` },
      { name: 'Borough Hopper', got: boros.size >= 3, why: `${boros.size} boroughs (3 needed)` }];
    const ph = o.typical.hour, hh = `${ph % 12 || 12} ${ph < 12 ? 'am' : 'pm'}`;
    o.personality = com.length && o.commute_total.rides / n >= 0.2 ? `The ${com[0].depart} Commuter` : mid.length / n >= 0.06 ? 'The Midnight Explorer' : o.explorer_score >= 25 ? 'The Station Collector' : top0 / n >= 0.08 ? 'The Creature of Habit' : `The ${hh} Wanderer`;
    return o;
  }

  const years = [...new Set(rides.map(r => Y(r.start)))].sort((a, b) => b - a);
  const out = { scopes: {}, order: [] };
  for (const y of years.slice(0, 2)) {
    const sub = rides.filter(r => Y(r.start) === y); if (!sub.length) continue;
    const prior = new Set(); for (const r of rides) if (Y(r.start) < y) for (const x of [r.s, r.e]) if (x) prior.add(x);
    out.scopes[String(y)] = compute(sub, String(y), prior); out.order.push(String(y));
  }
  if (years.length > 1) { out.scopes.all = compute(rides, 'all', new Set()); out.order.push('all'); }
  out.years = [...years].reverse().map(y => {
    const R = rides.filter(r => Y(r.start) === y), real = R.filter(r => !r.est && r.dur >= 3);
    return { year: y, rides: R.length, minutes: sum(R.map(r => r.dur)), spent: rd(sum(R.map(r => r.price)), 2), speed: real.length ? rd(mean(real.map(r => r.speed))) : null, miles: rd(sum(R.map(r => r.dist))), stations: new Set(R.flatMap(r => [r.s, r.e]).filter(Boolean)).size };
  });
  const last = rides[rides.length - 1].start, ago = addDays(last, -365);
  const L12 = rides.filter(r => r.start > ago);
  const ms = [100, 250, 500, 750, 1000, 1500, 2000, 3000, 5000].find(m => m > rides.length) || (Math.ceil((rides.length + 1) / 1000) * 1000);
  const need = ms - rides.length, rate = L12.length / 365;
  out.forecast = { rides: L12.length, spend: Math.round(sum(L12.map(r => r.price))), next_milestone: ms, to_go: need, eta: rate ? ds(addDays(dayOf(last), Math.floor(need / rate))) : null, basis: 'your last 12 months' };
  out.meta = { total: rides.length, first: ds(rides[0].start), last: ds(last), med_speed: rd(MED_SPEED), route_factor: ROUTE_FACTOR, sys: SYS, routed: 0,
    located: rides.filter(r => r.s && coord(r.s) && coord(r.e)).length, with_details: rides.filter(r => r.details).length,
    payg: rides.filter(r => r.unlock > 0).map(r => ({ unlock: r.unlock, charge: r.charge, dur: r.dur, date: ds(r.start) })) };
  const names = [...new Set(rides.flatMap(r => [r.s, r.e]).filter(Boolean))].sort();
  const idx = new Map(names.map((k, i) => [k, i]));
  out.map = {
    stations: names.map(k => { const c = coord(k); const [h, b] = where(k); return c ? [k, c[0], c[1], h, b] : [k, null, null, null, null]; }),
    rides: rides.map(r => [`${dayKey(r.start)}T${pad(H(r.start))}:${pad(Mi(r.start))}`, idx.has(r.s) ? idx.get(r.s) : -1, idx.has(r.e) ? idx.get(r.e) : -1]),
    paths: {}, boroughs: NYC.boroughs };
  return out;
}

function hullArea(P) {
  if (P.length < 3) return 0;
  const p = [...P].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  const h = lo.slice(0, -1).concat(up.slice(0, -1));
  let a = 0; for (let i = 0; i < h.length; i++) { const [x1, y1] = h[i], [x2, y2] = h[(i + 1) % h.length]; a += x1 * y2 - x2 * y1; }
  return Math.abs(a) / 2;
}

/* Date range the weather request needs, as YYYY-MM-DD. */
function dateRange(raw) {
  const rs = (Array.isArray(raw) ? raw : raw.rides || []).map(r => parseRide(typeof r === 'string' ? r : r.text)).filter(Boolean);
  if (!rs.length) return null;
  const t = rs.map(r => r.start.getTime());
  return [dayKey(new Date(Math.min(...t))), dayKey(addDays(new Date(Math.max(...t)), 1))];
}

const api = { build, parseRide, dateRange, norm };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BikeWrapped = api;
})(typeof window !== 'undefined' ? window : globalThis);
