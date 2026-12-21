// ฟังก์ชันวันที่ล้วน ๆ (ไม่แตะหน้าจอ) — มีชุดทดสอบใน tests/dates.test.mjs
export const pad = (n) => String(n).padStart(2, "0");
export const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => isoOf(new Date());
export const parseIso = (iso) => new Date(iso + "T00:00:00");
export function addDays(iso, n) { const d = parseIso(iso); d.setDate(d.getDate() + n); return isoOf(d); }

// วันที่เข้างานจริง: ปกติทุกวันตั้งแต่วันไปถึงวันกลับ · งานที่เข้าเป็นช่วง ๆ เก็บเฉพาะวันไว้ใน workDates
export function rangeDates(s, e) {
  const out = [];
  if (s) for (let d = s; d <= (e || s) && out.length < 366; d = addDays(d, 1)) out.push(d);
  return out;
}
export const jobDates = (j) => (j.workDates?.length ? j.workDates.filter((d) => d >= j.startDate && d <= (j.endDate || j.startDate)) : rangeDates(j.startDate, j.endDate));
// รวมวันติดกันเป็นช่วง [[เริ่ม, จบ], ...]
export const dateBlocks = (dates) => dates.reduce((out, d) => { const last = out[out.length - 1]; if (last && addDays(last[1], 1) === d) last[1] = d; else out.push([d, d]); return out; }, []);
// รูปแบบการเดินทางของงานหลายวัน: ค้างคืน (ค่าเริ่มต้น) หรือ ไปกลับทุกวัน (ไม่ค้างคืน) · งานวันเดียวถือว่าไปกลับอยู่แล้ว
export function tripInfo(j) {
  const dates = jobDates(j), n = dates.length, nights = n - dateBlocks(dates).length;
  if (!(n > 1)) return { kind: "single", nights: 0, label: "ไปกลับ (วันเดียว)", short: "" };
  if (j.tripMode === "daytrip" || !nights) return { kind: "day", nights: 0, label: "ไปกลับทุกวัน (ไม่ค้างคืน)", short: "ไปกลับ" };
  return { kind: "night", nights, label: `ค้างคืน ${nights} คืน`, short: `ค้าง ${nights} คืน` };
}
// เทียบงานใหม่ (a) กับงานเดิม (b): null = ไม่ชนกัน, "chain" = ต่อเนื่อง, "conflict" = ซ้อนกัน
export function clashKind(a, b) {
  const da = jobDates(a), db = jobDates(b), set = new Set(db), common = da.filter((d) => set.has(d));
  if (!common.length) return null;
  if (common.length > 1) return "conflict";
  const edge = (list) => common[0] === list[0] || common[0] === list[list.length - 1];
  return edge(da) && edge(db) ? "chain" : "conflict";
}
// ช่วงวันที่ที่พนักงานแต่ละคนอยู่ในงานนี้: ปกติ = ช่วงของงาน แต่ถ้าถูกโอนระหว่างงานจะมี empRanges[eid] = { from?, to? } (null = ไม่ได้ร่วมงานเลย)
export function empSpan(j, eid) {
  const js = j.startDate, je = j.endDate || j.startDate, r = j.empRanges && j.empRanges[eid];
  const s = r && r.from && r.from > js ? r.from : js, e = r && r.to && r.to < je ? r.to : je;
  return s <= e ? { startDate: s, endDate: e } : null;
}
// จำนวนวัน/คืนของงานเฉพาะที่อยู่ในช่วงรายงาน (งานข้ามเดือน/ปีนับแยกตามช่วง ไม่นับซ้ำ) · คืนหนึ่งนับเป็นของวันที่เริ่มคืนนั้น
export function countInRange(j, { from, to } = {}) {
  const all = jobDates(j), set = new Set(all), tr = tripInfo(j), days = from ? all.filter((d) => d >= from && d <= to) : all;
  const nights = tr.kind === "night" ? days.filter((d) => set.has(addDays(d, 1))).length : 0, part = days.length < all.length;
  return { days: days.length, nights, note: part ? ` (นับในช่วงนี้ ${days.length} จาก ${all.length} วัน)` : "", trip: part && tr.kind === "night" ? `ค้างคืน ${nights} คืน (ในช่วงนี้)` : tr.label };
}
// จำนวนวันที่พนักงานออกงานในเดือน "YYYY-MM"
export function empDaysInMonth(j, eid, month) {
  const sp = empSpan(j, eid);
  return sp ? jobDates(j).filter((d) => d.startsWith(month) && d >= sp.startDate && d <= sp.endDate).length : 0;
}

// เทียบค่าแบบไม่สนลำดับคีย์ และถือว่าว่าง ("" / null / [] / {}) เท่ากัน — ใช้หาเฉพาะช่องที่ถูกแก้จริง
function canon(v) {
  if (v == null || v === "") return null;
  if (Array.isArray(v)) return v.length ? v.map(canon) : null;
  if (typeof v === "object") { const k = Object.keys(v).sort(); return k.length ? k.map((x) => [x, canon(v[x])]) : null; }
  return v;
}
export const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
export const changedKeys = (before, now) => Object.keys(now).filter((k) => !same(before[k], now[k]));
