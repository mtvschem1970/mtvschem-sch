import { api, MODE } from "./data.js?v=3";
import { drawSchedule, loadFonts, pdfBlob, pngBlob } from "./schedule.js?v=3";
import { DRIVE_UPLOAD_URL, NOTIFY_URL, PUSH_VAPID_KEY } from "./config.js?v=3";
import { lockBadge, readBadge, writeBadge } from "./badge.js?v=3";
import { pad, isoOf, today, parseIso, addDays, rangeDates, jobDates, dateBlocks, tripInfo, clashKind, empSpan, countInRange, empDaysInMonth, same, changedKeys } from "./dates.js?v=3";
import { PROVINCES, JOB_TYPES, LEGACY_JOB_TYPES, typeHiddenInList, typeColor, typeEmoji, STATUSES, TEAMS, ROLES, COURSES, TRAINING_STATUS, DETAIL_SNIPPETS, LEVELS, XP_EXCLUDE_TYPES, DEFAULT_JOB_TYPES, DEFAULT_SNIPPETS, DEFAULT_STATUSES, CORE_STATUS_KEYS, statusText, applySettings, PHOTO_PHASES, MAX_PHOTOS, WASH_ITEMS, DEFAULT_WASH_ITEMS, CHEMICALS } from "./constants.js?v=3";

/* ================================================================ helpers */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "").trim()) ? String(u).trim() : "");
const view = $("#view");

const TH_M = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
function fmtDate(iso) {
  if (!iso) return "-";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${TH_M[m - 1]} ${String(y + 543).slice(2)}`;
}
function fmtDateTime(v) { if (!v) return "-"; return `${fmtDate(v)} ${v.length > 10 ? v.slice(11, 16) + " น." : ""}`; }
// เวลาที่บันทึกจากเครื่อง (ISO แบบ UTC) → แสดงเป็นเวลาท้องถิ่น
function fmtStamp(iso) { if (!iso) return "-"; const d = new Date(iso); return isNaN(d) ? "-" : `${fmtDate(isoOf(d))} ${pad(d.getHours())}:${pad(d.getMinutes())} น.`; }
const fmtRange =(s, e) => (!e || s === e ? fmtDate(s) : `${fmtDate(s)} – ${fmtDate(e)}`);
const money = (n) => (n || n === 0 ? Number(n).toLocaleString("th-TH") + " บาท" : "-");
const opt = (v, label, sel) => `<option value="${esc(v)}" ${String(v) === String(sel ?? "") ? "selected" : ""}>${esc(label)}</option>`;
const numOrNull = (v) => (v === "" || v == null ? null : Number(v));

function toast(msg, type = "") {
  const t = $("#toast");
  t.textContent = msg; t.className = "toast " + type; t.hidden = false; announce(msg);
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), type === "error" || msg.length > 45 ? 5000 : 2800);
}
// ข้อความสำหรับโปรแกรมอ่านหน้าจอ (พื้นที่ประกาศอยู่ใน index.html)
function announce(msg) { const l = $("#live"); if (l) { l.textContent = ""; setTimeout(() => (l.textContent = msg), 50); } }
let pickCal = null; // ปฏิทินในหน้าต่างเลือกวันที่
/* หน้าต่างย่อยมีกล่องเดียวทั้งแอป: เปิดใหม่ = แทนที่ของเดิม (ตัวแปรที่ชี้ไปยังเนื้อหาเดิมจะใช้ไม่ได้แล้ว)
   เปิดแล้วโฟกัสเข้าหน้าต่าง · ส่วนอื่นของหน้ากดไม่ได้ (inert) · ปิดแล้วโฟกัสกลับปุ่มเดิม */
let modalOpener = null, modalHook = null, modalDirty = false;
function runModalHook() { const f = modalHook; modalHook = null; if (f) f(); }
function openModal(html) {
  const card = $("#modalCard");
  runModalHook();
  if ($("#modal").hidden) modalOpener = document.activeElement;
  modalDirty = false;
  card.className = "modal-card"; card.removeAttribute("style"); card.tabIndex = -1;
  card.innerHTML = html; $("#modal").hidden = false;
  const h = $("h2", card);
  if (h) { h.id = "modalTitle"; card.setAttribute("aria-labelledby", "modalTitle"); } else card.removeAttribute("aria-labelledby");
  $("#app").inert = true;
  card.focus({ preventScroll: true });
  return card;
}
function closeModal() {
  if (pickCal) { pickCal.destroy(); pickCal = null; }
  if ($("#modal").hidden) return;
  $("#modal").hidden = true; $("#modalCard").innerHTML = ""; $("#app").inert = false;
  const back = modalOpener; modalOpener = null;
  if (back && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
  runModalHook();
}
// แตะนอกกรอบ/กด Esc: ปิดได้ ยกเว้นพิมพ์อะไรค้างไว้ (กันข้อมูลหายเพราะแตะพลาด)
function dismissModal() {
  if (modalDirty) return toast("มีข้อมูลที่กรอกค้างไว้ ถ้าต้องการปิดให้กด ยกเลิก", "error");
  closeModal();
}
$("#modalCard").addEventListener("input", (e) => { if (e.target.type !== "search") modalDirty = true; });
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") dismissModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal").hidden) dismissModal(); });

/* ---------- ไลบรารีภายนอก: โหลดเมื่อหน้าที่ใช้เปิดเท่านั้น + ตรวจลายเซ็นไฟล์ (integrity) */
const LIBS = {
  fc: ["https://cdn.jsdelivr.net/npm/fullcalendar@6.1.15/index.global.min.js", "sha384-B1OFx8Gy9GjPu8UbUyXbGQpzll9ubAUQ9agInFJ8NnD7nYG1u/CLR+Sqr5yifl4q"],
  fcTh: ["https://cdn.jsdelivr.net/npm/@fullcalendar/core@6.1.15/locales/th.global.min.js", "sha384-Ltyiri3QnBAT63URZEoImZq3TGrBzVmavpR8eRs0zg0iXLsX6u5panx9IAUinkuw"],
  leaflet: ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", "sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH"],
  leafletCss: ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H"],
  excel: ["https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js", "sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz"],
};
const libDone = {};
function loadLib(k) {
  return (libDone[k] ||= new Promise((ok, no) => {
    const [url, sri] = LIBS[k], css = url.endsWith(".css"), el = document.createElement(css ? "link" : "script");
    if (css) { el.rel = "stylesheet"; el.href = url; } else el.src = url;
    el.integrity = sri; el.crossOrigin = "anonymous"; el.onload = () => ok();
    el.onerror = () => { delete libDone[k]; el.remove(); no(new Error("โหลดส่วนประกอบไม่ได้ ตรวจสอบอินเทอร์เน็ต")); };
    document.head.appendChild(el);
  }));
}
let fcReady = false;
const needCalendar = () => (fcReady ? Promise.resolve() : loadLib("fc").then(() => loadLib("fcTh")).then(() => { fcReady = true; }));
const needLeaflet = () => Promise.all([loadLib("leafletCss"), loadLib("leaflet")]);

/* ---------- ร่างอัตโนมัติ: เก็บในเครื่องแยกตามผู้ใช้และงาน อายุ 7 วัน */
const DRAFT_DAYS = 7;
const draftKey = (kind, id) => `mtvschem_draft_${state.user.uid}_${kind}_${id || "new"}`;
function readDraft(key) {
  try { const d = JSON.parse(localStorage.getItem(key)); if (d && Date.now() - (d.savedAt || 0) < DRAFT_DAYS * 864e5) return d; localStorage.removeItem(key); } catch { /* ignore */ }
  return null;
}
let flushDraft = null;   // หน้าฟอร์มที่เปิดอยู่: บันทึกร่างทันที คืน true ถ้ามีอะไรให้เก็บ
// make() คืนข้อมูลร่าง หรือ null ถ้ายังไม่มีอะไรเปลี่ยน
function draftSaver(key, make) {
  let timer = null, stopped = false;
  const now = () => {
    clearTimeout(timer);
    if (stopped) return false;
    const d = make();
    try { if (d) localStorage.setItem(key, JSON.stringify({ ...d, savedAt: Date.now() })); } catch { return false; }
    return !!d;
  };
  flushDraft = now;
  return {
    later: () => { clearTimeout(timer); timer = setTimeout(now, 400); }, now,
    clear: () => { stopped = true; clearTimeout(timer); localStorage.removeItem(key); if (flushDraft === now) flushDraft = null; },
    drop: () => { clearTimeout(timer); localStorage.removeItem(key); },
  };
}
window.addEventListener("pagehide", () => flushDraft && flushDraft());
document.addEventListener("visibilitychange", () => { if (document.hidden && flushDraft) flushDraft(); });
const draftBarHtml = `<div id="draftBar" class="alert draft-bar" hidden><span></span>
      <span class="actions"><button type="button" class="btn sm primary" id="useDraft">กรอกต่อ</button><button type="button" class="btn sm" id="dropDraft">ทิ้ง</button></span></div>`;
function showDraftBar(text, use, drop) {
  const bar = $("#draftBar"); bar.hidden = false; $("span", bar).textContent = text;
  $("#useDraft").onclick = () => { bar.hidden = true; use(); };
  $("#dropDraft").onclick = () => { bar.hidden = true; drop(); };
}
const ICON = {
  copy: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>`,
  edit: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>`,
  warn: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18v.5"/></svg>`,
  sheet: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6V3z"/><path d="M14 3v5h5M9 12h7M9 15.5h7M9 19h7"/></svg>`,
  pdf: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6V3z"/><path d="M14 3v5h5M9 16h6M9 12.5h6"/></svg>`,
  share: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12v7h16v-7M12 15V4M8 8l4-4 4 4"/></svg>`,
  check: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
};
// กล่องยืนยัน — opts.danger = หน้าต่างสีแดงสำหรับการลบ (ปุ่มใหญ่ กดง่ายบนมือถือ)
function confirmBox(msg, okLabel = "ยืนยัน", opts = {}) {
  return new Promise((res) => {
    const c = opts.danger
      ? openModal(`<div class="dg-ico">${ICON.warn}</div><h2 class="dg-title">${esc(opts.title || "ยืนยันการลบ")}</h2><p class="dg-msg">${esc(msg)}</p>
          <div class="dg-warn">ลบแล้วกู้คืนไม่ได้</div>
          <div class="dg-actions"><button class="btn big" data-x>ยกเลิก</button><button class="btn big danger-solid" data-ok>${ICON.trash}${esc(okLabel)}</button></div>`)
      : openModal(`<h2>ยืนยัน</h2><p>${esc(msg)}</p>
          <div class="form-actions"><button class="btn ghost" data-x>ยกเลิก</button><button class="btn primary" data-ok>${esc(okLabel)}</button></div>`);
    if (opts.danger) c.classList.add("danger");
    modalHook = () => res(false);   // ปิดด้วยวิธีอื่น (Esc / แตะนอกกรอบ / เปลี่ยนหน้า) = ยกเลิก
    $("[data-x]", c).onclick = () => { closeModal(); res(false); };
    $("[data-ok]", c).onclick = () => { modalHook = null; closeModal(); res(true); };
  });
}
const ERR_TH = { "permission-denied": "บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้", unavailable: "เชื่อมต่ออินเทอร์เน็ตไม่ได้", "resource-exhausted": "ใช้โควตาฐานข้อมูลของวันนี้เต็มแล้ว ลองใหม่พรุ่งนี้", "not-found": "ไม่พบรายการนี้ อาจถูกลบไปแล้ว" };
const errText = (e) => ERR_TH[e.code] || e.message || e.code;
// opts.wait = ข้อความบนปุ่มระหว่างรอ (เฉพาะปุ่มหลัก) · opts.fail = คำนำหน้าเมื่อไม่สำเร็จ
async function busy(btn, fn, { wait = "กำลังบันทึก…", fail = "บันทึกไม่สำเร็จ" } = {}) {
  const label = btn.matches?.("button.primary") ? btn.innerHTML : null;
  btn.disabled = true; btn.setAttribute?.("aria-busy", "true");
  if (label != null) btn.textContent = wait;
  try { return await fn(); }
  catch (e) { console.error(e); toast(`${fail}: ${errText(e)}`, "error"); }
  finally { btn.disabled = false; btn.removeAttribute?.("aria-busy"); if (label != null) btn.innerHTML = label; }
}
// แจ้งผลการบันทึก: ถ้ายังส่งไม่ถึงเซิร์ฟเวอร์ (ไม่มีเน็ต) บอกให้ชัดว่าเก็บไว้ในเครื่องแล้ว
const savedToast = (msg) => toast(api.lastQueued() ? "เก็บไว้ในเครื่องแล้ว ระบบจะส่งให้เองเมื่อมีสัญญาณ" : msg);
window.addEventListener("mtv-write-failed", (e) => toast("รายการที่รอส่งบันทึกไม่สำเร็จ: " + errText(e.detail || {}), "error"));

/* ================================================================ state & permissions */
const state = { user: null, jobs: [], employees: [], announcements: [], settings: null, xpBase: null, privOk: false, fullJobs: false, jobsCutoff: "" };
let calendar = null, map = null, calDate = null;

const role = () => state.user?.role;
const can = {
  edit: () => ["admin", "planner"].includes(role()),
  admin: () => role() === "admin",
  report: () => can.edit(),   // ช่างดูแผนงานได้อย่างเดียว
};
const findJob = (id) => state.jobs.find((j) => j.id === id);
const findEmp = (id) => state.employees.find((e) => e.id === id);
const empName = (id) => findEmp(id)?.name || "(ไม่พบชื่อ)";
const activeEmps = () => state.employees.filter((e) => e.active !== false);

// โหลดข้อมูล + ติดตามแบบ realtime: ข้อมูลเปลี่ยนที่เครื่องไหน ทุกเครื่องที่เปิดอยู่เห็นทันทีโดยไม่ต้องรีเฟรช
let unsubs = [], refreshTimer = null, dirty = false;
/* ข้อมูลส่วนตัวพนักงาน (เบอร์โทร อีเมล ใบรับรอง) เก็บแยกใน employeePrivate และต้นทุนงานเก็บใน jobCosts — อ่านได้เฉพาะแอดมิน/หัวหน้างาน (ดู firestore.rules)
   state.privOk = Rules ชุดใหม่เผยแพร่แล้ว · ถ้ายัง ระบบใช้ที่เก็บเดิมไปก่อน ข้อมูลเดิมที่ยังไม่ย้ายก็ยังอ่านได้ */
const PRIV_FIELDS = ["phone", "email", "trainings"];
let empBase = [], empPriv = new Map();
function rebuildEmps() { state.employees = empBase.map((e) => ({ ...e, ...(empPriv.get(e.id) || {}) })); sortEmps(); }
async function saveEmp(id, data) {
  const priv = pickKeys(data, PRIV_FIELDS), base = state.privOk ? Object.fromEntries(Object.entries(data).filter(([k]) => !PRIV_FIELDS.includes(k))) : data;
  let nid = id;
  if (!id) nid = (await api.add("employees", base)).id;
  else if (Object.keys(base).length) await api.update("employees", id, base);
  if (state.privOk && Object.keys(priv).length) await api.merge("employeePrivate", nid, priv);
  return nid;
}
const costCache = new Map();
async function getCost(j) {
  if (!can.edit()) return null;
  if (!state.privOk) return j.estCost ?? null;
  if (!costCache.has(j.id)) { const d = await api.get("jobCosts", j.id); costCache.set(j.id, d ? d.estCost ?? null : j.estCost ?? null); }
  return costCache.get(j.id);
}
async function saveCost(j, value, before) {
  if (state.privOk) { await api.set("jobCosts", j.id, { estCost: value, updatedAt: new Date().toISOString(), updatedBy: state.user.name }); if ("estCost" in j) await api.dropFields("jobs", j.id, ["estCost"]); }
  else await api.update("jobs", j.id, { estCost: value });
  costCache.set(j.id, value);
  audit("report", j.id, j.title, [{ f: "estCost", a: auditVal("estCost", before), b: auditVal("estCost", value) }]);
}
const sortEmps = () => state.employees.sort((a, b) => TEAMS.indexOf(a.team) - TEAMS.indexOf(b.team) || (a.empCode || "").localeCompare(b.empCode || ""));
// ประหยัดโควตา Firestore: ตอนเปิดเว็บโหลดงานย้อนหลัง 1 ปี + งานในอนาคตก่อน (jobParts.recent)
// งานเก่ากว่านั้น (jobParts.old) โหลดเพิ่มเมื่อมีคนค้นหา / เปิดหน้าที่ต้องใช้ประวัติทั้งหมด / ดูย้อนหลัง
const jobParts = { recent: [], old: [] };
let fullPromise = null;
const mergeJobs = () => { state.jobs = jobParts.recent.concat(jobParts.old); };
function stopListening() {
  unsubs.forEach((u) => u()); unsubs = []; clearTimeout(refreshTimer);
  fullPromise = null; state.fullJobs = false; jobParts.recent = []; jobParts.old = [];
}
function ensureFullJobs() {
  if (state.fullJobs) return Promise.resolve();
  if (fullPromise) return fullPromise;
  fullPromise = new Promise((resolve, reject) => {
    let first = true;
    unsubs.push(api.subscribe("jobs", (docs) => {
      jobParts.old = docs; mergeJobs(); state.fullJobs = true;
      if (first) { first = false; resolve(); } else scheduleRefresh();
    }, (err) => { fullPromise = null; if (first) { first = false; reject(err); } else console.warn(err); }, { where: ["startDate", "<", state.jobsCutoff] }));
  });
  return fullPromise;
}
async function loadAll() {
  stopListening();
  // ค่าตั้งค่าของแอดมิน: โหลดไม่ได้ (เช่น ยังไม่ได้เผยแพร่ Rules) ก็ไม่ให้แอปล่ม ใช้ค่าตั้งต้นแทน — โหลดก่อน เพราะ xpBase กำหนดจุดตัดของงานเก่า
  await new Promise((resolve) => {
    let first = true;
    unsubs.push(api.subscribe("settings", (docs) => {
      state.settings = docs.find((d) => d.id === "lists") || null;
      state.xpBase = docs.find((d) => d.id === "xpBase") || null;
      applySettings(state.settings); applyAppIcon(state.settings);
      if (first) { first = false; resolve(); } else scheduleRefresh();
    }, (err) => { console.warn("settings", err); if (first) { first = false; resolve(); } }));
  });
  // ถ้ามียอดเลเวลสะสมของงานเก่าเก็บไว้ (xpBase) ใช้วันที่นั้นเป็นจุดตัด ไม่งั้นย้อนหลัง 1 ปี
  state.jobsCutoff = state.xpBase?.cutoff || addDays(today(), -365);
  // หัวหน้างาน/แอดมิน: ข้อมูลส่วนตัวพนักงาน (โหลดไม่ได้เพราะยังไม่เผยแพร่ Rules ใหม่ ก็ใช้ข้อมูลแบบเดิม)
  empPriv = new Map(); state.privOk = false; costCache.clear();
  const priv = !can.edit() ? null : new Promise((resolve) => {
    let first = true;
    unsubs.push(api.subscribe("employeePrivate", (docs) => {
      state.privOk = true; empPriv = new Map(docs.map(({ id, ...d }) => [id, d])); rebuildEmps();
      if (first) { first = false; resolve(); } else scheduleRefresh();
    }, (err) => { console.warn("employeePrivate", err); if (first) { first = false; resolve(); } }));
  });
  await Promise.all([priv, ...["jobs", "employees", "announcements"].map((col) => new Promise((resolve, reject) => {
    let first = true;
    unsubs.push(api.subscribe(col, (docs) => {
      if (col === "jobs") { jobParts.recent = docs; mergeJobs(); } else if (col === "employees") { empBase = docs; rebuildEmps(); } else state[col] = docs;
      if (first) { first = false; resolve(); } else scheduleRefresh();
    }, (err) => { if (first) { first = false; reject(err); } else console.warn(err); }, col === "jobs" ? { where: ["startDate", ">=", state.jobsCutoff] } : undefined));
  }))]);
}
function scheduleRefresh() { syncBadge(); clearTimeout(refreshTimer); refreshTimer = setTimeout(refreshView, 250); }
// วาดหน้าปัจจุบันใหม่เมื่อข้อมูลเปลี่ยน — แต่ไม่วาดทับตอนกำลังกรอกฟอร์ม/พิมพ์/เปิดหน้าต่างย่อย เพื่อไม่ให้ข้อมูลที่พิมพ์หาย
function refreshView() {
  if (!state.user) return;
  const h = location.hash || "#/calendar", ae = document.activeElement;
  const editing = /^#\/job\/new$|\/edit$|\/report$|\/schedule$|^#\/employee\/new$|^#\/import$|^#\/settings$|^#\/export$/.test(h);
  const typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && view.contains(ae);
  if (editing || typing || !$("#modal").hidden) { dirty = !editing; return; }
  dirty = false;
  const y = window.scrollY;
  route({ keep: true });
  window.scrollTo(0, y);
}
view.addEventListener("focusout", () => { if (dirty) scheduleRefresh(); });
/* ---------- บันทึกกิจกรรม (Audit log): เก็บว่าใครสร้าง/แก้/ลบงานอะไร — เขียนเพิ่มอย่างเดียว แอดมินเท่านั้นที่เปิดดูได้ */
const AUDIT_FIELDS = {
  title: "ชื่องาน/ลูกค้า", province: "จังหวัด", jobType: "ประเภทงาน", docNo: "เลขที่เอกสาร", status: "สถานะ", statusReason: "เหตุผล",
  startDate: "วันที่ไป", endDate: "วันที่กลับ", departTime: "เวลานัดออกเดินทาง", headcount: "จำนวนคน", detail: "รายละเอียดงาน", employeeIds: "พนักงาน",
  actualDays: "จำนวนวันจริง", actualHeadcount: "จำนวนคนจริง", workStart: "เริ่มงานจริง", workEnd: "จบงานจริง", issues: "ปัญหา/หมายเหตุ", estCost: "ค่าใช้จ่ายโดยประมาณ",
  empRanges: "ช่วงวันที่ของพนักงานแต่ละคน", transfers: "ประวัติการโอนคน", urgent: "งานด่วน/แทรก", tripMode: "รูปแบบการเดินทาง", gpsLat: "พิกัด (ละติจูด)", gpsLng: "พิกัด (ลองจิจูด)", washCounts: "อุปกรณ์ที่ล้าง", washUse: "น้ำ/เคมีที่ใช้ล้าง", photos: "รูปประกอบ", driveFolderUrl: "โฟลเดอร์รูป", leadName: "หัวหน้างานจัดทีม", dayPlan: "แผนงานรายวัน", workDates: "วันที่เข้างาน", schedule: "ตารางแผนงาน", scheduleTitle: "หัวเรื่องตารางแผนงาน", dayReport: "บันทึกงานรายวัน", dayReportSrc: "ที่มาบันทึกรายวัน",
};
const AUDIT_SKIP = new Set(["leadUid", "updatedAt", "updatedBy", "createdAt", "createdBy", "reportedAt", "reportedBy"]);
const AUDIT_ACTIONS = { create: "สร้างงาน", update: "แก้ไขแผนงาน", report: "บันทึก Report", delete: "ลบงาน", import: "นำเข้าข้อมูล", backup: "สำรองข้อมูล", restore: "กู้คืนข้อมูล", transfer: "โอนคนระหว่างงาน", password: "ตั้งรหัสผ่านใหม่" };
function auditVal(k, v) {
  if (v == null || v === "") return "-";
  if (k === "employeeIds") return (v || []).map(empName).join(", ") || "-";
  if (k === "status") return STATUSES[v]?.label || String(v);
  if (k === "tripMode") return v === "daytrip" ? "ไปกลับทุกวัน (ไม่ค้างคืน)" : "ค้างคืน";
  if (k === "schedule") return (v || []).map((r, i) => `${i + 1}. ${r.t}`).join(" / ") || "-";
  if (k === "workDates") return (v || []).map(shortDay).join(", ") || "ทุกวันในช่วง";
  if (k === "dayReportSrc") return v === "plan" ? "อ้างอิงจากแผน" : "ลงบันทึกเอง";
  if (k === "dayPlan" || k === "dayReport") return (v || []).map((t, i) => `วันที่ ${i + 1}: ${t || "-"}`).join(" / ") || "-";
  if (k === "photos") return PHOTO_PHASES.map((p) => `${p.label} ${(v[p.key] || []).length}`).join(" / ");
  if (typeof v === "object") return JSON.stringify(v);
  const t = String(v);
  return t.length > 160 ? t.slice(0, 160) + "…" : t;
}
function auditDiff(before, data) {
  const out = [];
  for (const k of Object.keys(data)) {
    if (AUDIT_SKIP.has(k)) continue;
    const a = before ? before[k] : undefined, b = data[k];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null) || ((a == null || a === "") && (b == null || b === ""))) continue;
    out.push({ f: k, a: auditVal(k, a), b: auditVal(k, b) });
  }
  return out;
}
// เขียน log แบบไม่ให้กระทบการบันทึกหลัก (ถ้าเขียนไม่ได้ก็แค่เตือนในคอนโซล)
async function audit(action, jobId, title, changes) {
  try { await api.log({ action, jobId: jobId || "", title: title || "", user: state.user.name, role: state.user.role, changes: (changes || []).slice(0, 40) }); }
  catch (e) { console.warn("audit log failed", e); }
}
// ก่อนบันทึกทับ: ช่องที่กำลังจะเขียน (keys) ถูกคนอื่นแก้ระหว่างที่เปิดฟอร์มอยู่หรือไม่ (เทียบกับข้อมูล realtime ในเครื่อง ไม่อ่านฐานข้อมูลเพิ่ม)
async function okToWrite(id, opened, data, keys) {
  const cur = findJob(id);
  if (!cur) { toast("งานนี้ถูกลบไปแล้ว จึงบันทึกไม่ได้", "error"); return false; }
  const hit = keys.filter((k) => !same(cur[k], opened[k]) && !same(cur[k], data[k]));
  if (!hit.length) return true;
  const names = [...new Set(hit.map((k) => AUDIT_FIELDS[k] || k))].join(", ");
  return confirmBox(`${cur.updatedBy || cur.reportedBy || "ผู้ใช้อื่น"} แก้ “${names}” ของงานนี้ระหว่างที่คุณกรอกอยู่ ถ้าบันทึก ค่าของคุณจะทับค่าใหม่นั้น`, "บันทึกทับ");
}
const pickKeys = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
async function saveJob(id, data) {
  let rid = id;
  if (id) {
    const j = findJob(id), before = j ? { ...j } : null;
    await api.update("jobs", id, data);
    if (j) Object.assign(j, data);
    const ch = auditDiff(before, data);
    if (ch.length) audit(data.reportedAt && !data.title ? "report" : "update", id, data.title || before?.title, ch);
  } else {
    const item = await api.add("jobs", data);
    if (!findJob(item.id)) state.jobs.push(item);
    rid = item.id;
    audit("create", rid, data.title, [{ f: "startDate", a: "-", b: `${data.startDate}${data.endDate && data.endDate !== data.startDate ? " ถึง " + data.endDate : ""}` }, { f: "employeeIds", a: "-", b: auditVal("employeeIds", data.employeeIds) }]);
  }
  // งานที่ลงวันที่เก่ากว่า 1 ปี จะไม่อยู่ในชุดที่โหลดตอนเปิดเว็บ → โหลดประวัติเก่าเพิ่มเพื่อให้ยังเห็นงานนี้
  if (!state.fullJobs && data.startDate && data.startDate < state.jobsCutoff) ensureFullJobs().catch(() => {});
  return rid;
}
/* ---------- ไอคอนเว็บ (แท็บเบราว์เซอร์ + ทางลัดหน้าจอมือถือ): แอดมินตั้งในหน้า ตั้งค่ารายการ — ไม่ตั้งใช้ไอคอนเริ่มต้นในโฟลเดอร์ icons */
let manifestUrl = null;
function applyAppIcon(cfg) {
  const icon = cfg && typeof cfg.icon === "string" && /^data:image\/(png|jpeg);base64,/.test(cfg.icon) ? cfg.icon : "";
  const name = ((cfg && cfg.appName) || "").trim() || "MTVSCHEM";
  const size = Number(cfg && cfg.iconSize) || 256;
  const setLink = (rel, href, type) => { const l = document.head.querySelector(`link[rel="${rel}"]`); if (l) { l.href = href; if (type) l.type = type; } };
  const type = icon.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png";
  setLink("icon", icon || "icons/favicon.png", type);
  setLink("apple-touch-icon", icon || "icons/apple-touch-icon.png");
  document.head.querySelectorAll('meta[name="apple-mobile-web-app-title"], meta[name="application-name"]').forEach((m) => (m.content = name));
  // manifest (Android/Chrome ใช้ตอนเพิ่มทางลัด): ถ้ามีไอคอนหรือชื่อที่ตั้งเอง สร้างขึ้นใหม่ทันที ไม่งั้นใช้ไฟล์ manifest.webmanifest เดิม
  if (manifestUrl) { URL.revokeObjectURL(manifestUrl); manifestUrl = null; }
  const abs = (f) => new URL(f, location.href).href;
  if (icon || name !== "MTVSCHEM") {
    const m = {
      name, short_name: name, start_url: location.origin + location.pathname, scope: location.origin + location.pathname, display: "standalone", lang: "th",
      background_color: "#12315c", theme_color: "#12315c",
      icons: icon ? [{ src: icon, sizes: `${size}x${size}`, type }] : [{ src: abs("icons/icon-192.png"), sizes: "192x192", type: "image/png" }, { src: abs("icons/icon-512.png"), sizes: "512x512", type: "image/png" }],
    };
    manifestUrl = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: "application/manifest+json" }));
    setLink("manifest", manifestUrl);
  } else setLink("manifest", "manifest.webmanifest");
  try { icon || name !== "MTVSCHEM" ? localStorage.setItem("mtvschem_icon", JSON.stringify({ icon, appName: name, iconSize: size })) : localStorage.removeItem("mtvschem_icon"); } catch { /* เต็ม/ปิดไว้ ก็ข้าม */ }
}
try { const cached = JSON.parse(localStorage.getItem("mtvschem_icon") || "null"); if (cached) applyAppIcon(cached); } catch { /* ignore */ }
// ย่อรูปที่เลือกเป็นสี่เหลี่ยมจัตุรัส (ตัดกลางภาพ) ขนาดเล็กพอเก็บในค่าตั้งค่า — ไม่ใช่รูปเก็บถาวรขนาดใหญ่
async function makeIcon(file, bg) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height), sx = (bmp.width - side) / 2, sy = (bmp.height - side) / 2;
  for (const n of [256, 192, 144]) {
    const cv = document.createElement("canvas"); cv.width = cv.height = n;
    const ctx = cv.getContext("2d"); ctx.fillStyle = bg || "#ffffff"; ctx.fillRect(0, 0, n, n); ctx.drawImage(bmp, sx, sy, side, side, 0, 0, n, n);
    let data = cv.toDataURL("image/png");
    if (data.length <= 150000) return { data, size: n };
    data = cv.toDataURL("image/jpeg", 0.85);
    if (data.length <= 150000) return { data, size: n };
  }
  throw new Error("รูปละเอียดเกินไป ลองใช้รูปโลโก้ที่เรียบกว่านี้");
}

/* ================================================================ auth / boot */
// ล็อกอินด้วย "ชื่อผู้ใช้ + รหัสผ่าน": Firebase ต้องการรูปแบบอีเมล จึงต่อท้ายชื่อผู้ใช้ด้วยโดเมนภายในให้อัตโนมัติ (ผู้ใช้ไม่ต้องรู้)
const LOGIN_DOMAIN = "@mtvschem.local";
const toLoginId = (v) => { v = v.trim().toLowerCase(); return v.includes("@") ? v : v + LOGIN_DOMAIN; };
const AUTH_ERR = {
  "auth/invalid-credential": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  "auth/invalid-login-credentials": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  "auth/wrong-password": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  "auth/user-not-found": "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
  "auth/invalid-email": "รูปแบบชื่อผู้ใช้ไม่ถูกต้อง (ใช้ตัวอักษรอังกฤษ/ตัวเลข ไม่เว้นวรรค)",
  "auth/too-many-requests": "ลองผิดหลายครั้งเกินไป กรุณารอสักครู่",
  "auth/network-request-failed": "เชื่อมต่ออินเทอร์เน็ตไม่ได้",
  "auth/user-disabled": "บัญชีนี้ถูกระงับ",
};
function showLoginError(msg) { const p = $("#loginError"); p.textContent = msg || ""; p.hidden = !msg; }

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, btn = $("button[type=submit]", f);
  const email = toLoginId(f.email.value), pw = f.password.value;
  if (!f.email.value.trim() || !pw) return showLoginError("กรุณากรอกชื่อผู้ใช้และรหัสผ่าน");
  showLoginError(""); btn.disabled = true; btn.textContent = "กำลังเข้าสู่ระบบ…";
  try { await api.login(email, pw); f.password.value = ""; }
  catch (ex) { showLoginError(AUTH_ERR[ex.code] || "เข้าสู่ระบบไม่สำเร็จ (" + (ex.code || ex.message) + ")"); }
  finally { btn.disabled = false; btn.textContent = "เข้าสู่ระบบ"; }
});
$("#pwBtn").addEventListener("click", openChangePassword);

/* ---------- โหมดกลางคืน: จำตามบัญชีผู้ใช้ (เก็บใน users/{uid}.theme ใช้ได้ทุกเครื่อง + จำในเครื่องไว้เปิดเร็ว) */
function applyTheme(t) {
  const dark = t === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("#themeBtn").textContent = dark ? "☀️" : "🌙";
  $("#themeBtn").title = dark ? "โหมดกลางวัน" : "โหมดกลางคืน";
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? "#0b1119" : "#12315c";
  try { localStorage.setItem("mtvschem_theme_last", dark ? "dark" : "light"); } catch { /* ignore */ }
}
const themeKey = () => "mtvschem_theme_" + state.user.uid;
$("#themeBtn").addEventListener("click", async () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  if (!state.user) return;
  try { localStorage.setItem(themeKey(), next); } catch { /* ignore */ }
  state.user.theme = next;
  try { await api.update("users", state.user.uid, { theme: next }); } catch (e) { console.warn("theme not synced", e); }
});
$("#forgotBtn").addEventListener("click", () => showLoginError("ลืมรหัสผ่าน กรุณาติดต่อผู้ดูแลระบบเพื่อตั้งรหัสผ่านใหม่"));
async function logout() {
  if (await api.hasPending() && !(await confirmBox("มีรายการที่ยังส่งไม่ถึงระบบเพราะไม่มีสัญญาณ ถ้าออกตอนนี้รายการเหล่านั้นจะหาย", "ออกจากระบบ"))) return;
  freshIds = []; await writeBadge({ team: [], fresh: [] });
  api.logout();
}
$("#logoutBtn").addEventListener("click", logout);
/* แถบสถานะการเชื่อมต่อ: แสดงเมื่อออฟไลน์ หรือมีรายการรอส่งนานเกิน 3 วินาที */
let waitingWrites = 0, netTimer = null;
function drawNet() {
  const el = $("#net"); if (!el) return;
  const off = navigator.onLine === false;
  el.hidden = !(state.user && (off || waitingWrites));
  el.textContent = off ? "ไม่มีสัญญาณอินเทอร์เน็ต · บันทึกได้ตามปกติ ระบบจะเก็บไว้ในเครื่องแล้วส่งให้เองเมื่อมีสัญญาณ" : "กำลังส่งรายการที่ค้างอยู่…";
}
window.addEventListener("online", drawNet); window.addEventListener("offline", drawNet);
let syncOn = false;
function watchSync() {
  if (syncOn) return; syncOn = true;
  api.onSync((n) => { waitingWrites = n; if (!n) sendNotifyQueue(); clearTimeout(netTimer); netTimer = setTimeout(drawNet, n ? 3000 : 0); });
}
// มือถือ: เมนูรอง + บัญชี รวมอยู่ในปุ่ม "เพิ่มเติม"
$("#navMore")?.addEventListener("click", () => {
  const items = $$("#nav a.nav-2:not([hidden])").map((a) => `<a class="btn big" href="${a.getAttribute("href")}">${$("svg", a).outerHTML}${esc($("span", a).textContent)}</a>`).join("");
  const c = openModal(`<h2>เพิ่มเติม</h2><p class="muted small">${esc($("#userName").textContent)}</p><div class="sheet-acts">${items}
    <button type="button" class="btn big" data-pw>เปลี่ยนรหัสผ่าน</button><button type="button" class="btn big" data-out>ออกจากระบบ</button><button type="button" class="btn big ghost" data-x>ปิด</button></div>`);
  $("[data-x]", c).onclick = closeModal; $("[data-pw]", c).onclick = openChangePassword; $("[data-out]", c).onclick = () => { closeModal(); logout(); };
  $$("a", c).forEach((a) => a.addEventListener("click", () => setTimeout(closeModal, 0)));   // แตะหน้าที่เปิดอยู่แล้วก็ปิดเมนู
});
$("#loginForm").addEventListener("focusin", () => needCalendar().catch(() => {}), { once: true });   // โหลดปฏิทินรอไว้ระหว่างพิมพ์รหัส

if (MODE === "demo") {
  $("#modeBadge").hidden = false;
  const hint = $("#demoHint");
  hint.hidden = false;
  hint.innerHTML = `<b>โหมดทดลอง</b> (ยังไม่เชื่อม Firebase — ข้อมูลเก็บในเบราว์เซอร์นี้)<br>
    รหัสผ่านทุกบัญชี <code>demo1234</code><br>
    ${api.demoUsers.map((u) => `<button type="button" class="btn sm" data-demo="${u.email}">${esc(ROLES[u.role])}</button>`).join(" ")}`;
  $$("[data-demo]", hint).forEach((b) => (b.onclick = () => {
    const f = $("#loginForm"); f.email.value = b.dataset.demo; f.password.value = "demo1234"; f.requestSubmit();
  }));
}

api.onAuthChange(async (user, err, retry) => {
  $("#boot").hidden = true;
  cleanup();
  if (retry) {
    stopListening(); state.user = null; drawNet();
    $("#app").hidden = true; $("#login").hidden = true;
    window.bootFail(err);
    return;
  }
  if (!user) {
    stopListening();
    state.user = null; usersCache = null; drawNet();
    applyTheme("light"); // หน้าเข้าสู่ระบบใช้โหมดกลางวันเสมอ
    $("#app").hidden = true; $("#login").hidden = false;
    if (err) showLoginError(err);
    return;
  }
  state.user = user;
  watchSync(); drawNet();
  { let t = user.theme; if (!t) { try { t = localStorage.getItem(themeKey()); } catch { /* ignore */ } } applyTheme(t || "light"); }
  $("#login").hidden = true; $("#app").hidden = false;
  $("#userName").textContent = `${user.name} · ${ROLES[user.role] || user.role}`;
  $$("[data-editor]").forEach((a) => (a.hidden = !can.edit()));
  $$("[data-admin]").forEach((a) => (a.hidden = !can.admin()));
  view.innerHTML = `<div class="empty">กำลังโหลดข้อมูล…</div>`;
  try { await loadAll(); }
  catch (e) {
    console.error(e);
    view.innerHTML = `<div class="panel empty">โหลดข้อมูลไม่สำเร็จ (${esc(e.code || e.message)})<br>ตรวจสอบ Firestore Rules และสิทธิ์ของบัญชี</div>`;
    return;
  }
  route();
  syncBadge(); keepPush(); setTimeout(() => { if (!waitingWrites) sendNotifyQueue(); }, 6000);
});

/* ================================================================ router */
const routes = [
  [/^#\/jobs$/, viewJobs, "jobs"],
  [/^#\/calendar$/, viewCalendar, "calendar"],
  [/^#\/job\/new$/, () => viewJobForm(null), "new"],
  [/^#\/job\/([^/]+)$/, viewJobDetail, "jobs", "job"],
  [/^#\/job\/([^/]+)\/edit$/, viewJobForm, "jobs", "job"],
  [/^#\/job\/([^/]+)\/report$/, viewReport, "jobs", "job"],
  [/^#\/job\/([^/]+)\/schedule$/, viewSchedule, "jobs", "job"],
  [/^#\/announcements$/, viewAnnouncements, "announcements"],
  [/^#\/employees$/, viewEmployees, "employees", "levels"],
  [/^#\/employee\/new$/, () => viewEmployeeForm(null), "employees"],
  [/^#\/employee\/([^/]+)$/, viewEmployeeDetail, "employees", "levels"],
  [/^#\/employee\/([^/]+)\/edit$/, viewEmployeeForm, "employees", "full"],
  [/^#\/trainings$/, viewTrainings, "trainings"],
  [/^#\/users$/, viewUsers, "users"],
  [/^#\/import$/, viewImport, "users", "full"],
  [/^#\/export$/, viewExport, "jobs", "full"],
  [/^#\/map$/, viewMap, "jobs"],
  [/^#\/settings$/, viewSettings, "users"],
  [/^#\/audit$/, viewAudit, "users"],
];
function cleanup() {
  if (flushDraft) { const f = flushDraft; flushDraft = null; if (state.user && f()) toast("เก็บร่างที่กรอกค้างไว้ให้แล้ว เปิดหน้าเดิมเพื่อกรอกต่อ"); }
  if (calendar) { calDate = calendar.getDate(); calendar.destroy(); calendar = null; }
  if (map) { map.remove(); map = null; }
  closeModal();
}
function route(opts) {
  if (!state.user) return;
  cleanup();
  const h = location.hash || "#/calendar";
  // ช่างเปิดได้เฉพาะหน้าแผนงาน: ปฏิทิน ข้อมูลรวม และรายละเอียดงาน
  if (!can.edit() && !(/^#\/(jobs|calendar)$/.test(h) || (/^#\/job\/[^/]+(\/schedule)?$/.test(h) && h !== "#/job/new"))) { location.hash = "#/calendar"; return; }
  for (const [re, fn, nav, need] of routes) {
    const m = h.match(re);
    if (m) {
      $$("#nav a").forEach((a) => { const on = a.dataset.nav === nav; a.classList.toggle("active", on); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
      $("#navMore")?.classList.toggle("active", ["employees", "trainings", "users"].includes(nav));
      view.classList.toggle("wide", /^#\/(calendar|trainings|map|export)$/.test(h));
      // ปุ่ม + ลอย (มือถือ) ในหน้ารายการงาน/ปฏิทิน/รายละเอียดงาน
      $("#fab").hidden = !(can.edit() && (/^#\/(jobs|calendar)$/.test(h) || /^#\/job\/[^/]+$/.test(h)) && h !== "#/job/new");
      // หน้าที่ต้องใช้ประวัติงานทั้งหมด (หรือเปิดงานเก่าที่ยังไม่ได้โหลด) → โหลดงานเก่าก่อนค่อยวาดหน้า
      if (!state.fullJobs && (need === "full" || (need === "levels" && !levelsReady()) || (need === "job" && !findJob(decodeURIComponent(m[1]))))) {
        view.innerHTML = `<div class="panel empty">กำลังโหลดประวัติงานเก่า…</div>`;
        ensureFullJobs().then(() => { maybeBuildXpBase(); if ((location.hash || "#/calendar") === h) route({ keep: true }); })
          .catch((e) => { view.innerHTML = `<div class="panel empty">โหลดประวัติงานเก่าไม่สำเร็จ (${esc(e.code || e.message)})<br><a href="#/jobs">กลับหน้าหลัก</a></div>`; });
        return;
      }
      fn(...m.slice(1).map(decodeURIComponent));
      if (!(opts && opts.keep)) { window.scrollTo(0, 0); focusHeading(); }
      return;
    }
  }
  location.hash = "#/calendar";
}
// ชื่อแท็บตามหัวข้อหน้า + ย้ายโฟกัสไปหัวข้อเมื่อเปลี่ยนหน้า (ให้โปรแกรมอ่านหน้าจอรู้ว่าเปลี่ยนหน้าแล้ว)
new MutationObserver(() => { const h = $("h1", view); if (h) document.title = `${h.textContent.trim()} · MTVSCHEM SCH`; else if (!state.user) document.title = "MTVSCHEM SCH"; }).observe(view, { childList: true });
let navigated = false;
function focusHeading() { if (!navigated) return; const h = $("h1", view); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }
window.addEventListener("hashchange", () => { navigated = true; route(); });
$("#skip")?.addEventListener("click", (e) => { e.preventDefault(); const h = $("h1", view) || view; h.tabIndex = -1; h.focus(); });
const notFound = () => (view.innerHTML = `<div class="panel empty">ไม่พบข้อมูล <br><a href="#/calendar">กลับหน้าหลัก</a></div>`);
const denied = () => (view.innerHTML = `<div class="panel empty">บัญชีของคุณไม่มีสิทธิ์ใช้หน้านี้</div>`);

/* ================================================================ shared bits */
// งานที่ยังไม่มีเลขที่เอกสาร (ไม่นับวันหยุด งานที่ยกเลิก/เลื่อน)
const datesLabel = (j) => dateBlocks(jobDates(j)).map(([s, e]) => shortRange(s, e)).join(", ");
const jobEvents = (j, ev) => dateBlocks(jobDates(j)).map(([s, e]) => ({ ...ev, start: s, end: addDays(e, 1) }));
const waitingDocNo = (j) => !(j.docNo || "").trim() && j.jobType !== "วันหยุด" && !["cancelled", "postponed"].includes(j.status);
const noStaff = (j) => !(j.employeeIds || []).length && j.jobType !== "วันหยุด" && !["cancelled", "postponed"].includes(j.status);
const docBadge = (j) => (j.urgent ? `<span class="status urgent">งานด่วน/แทรก</span>` : "") + (waitingDocNo(j) ? `<span class="status docwait">รอหมายเลข</span>` : "") + (noStaff(j) ? `<span class="status nostaff">ยังไม่มีการลิสต์รายชื่อ</span>` : "");
const statusBadge = (s) => { const st = STATUSES[s || "planned"] || (s ? { label: "(สถานะที่ลบแล้ว)", color: "#94a3b8" } : null); return st ? `<span class="status" style="--c:${st.color}">${esc(statusText(st))}</span>` : ""; };
const typeChip = (t) => (t ? `<span class="chip" style="--c:${typeColor(t)}">${typeEmoji(t) ? esc(typeEmoji(t)) + " " : ""}${esc(t)}</span>` : "");
// ชื่องานนำหน้าด้วยอีโมจิของประเภทงาน (แอดมินตั้งในหน้า ตั้งค่ารายการ — ไม่ตั้งก็ไม่แสดง)
const tTitle = (j) => (typeEmoji(j.jobType) ? typeEmoji(j.jobType) + " " : "") + j.title;
const firstGlyph = (v) => { v = String(v || "").trim(); if (!v) return ""; try { return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(v)][0].segment; } catch { return Array.from(v).slice(0, 2).join(""); } };
function showMap(el, lat, lng, label) {
  if (lat == null || lng == null) return;
  if (!window.L) return void needLeaflet().then(() => { if (el.isConnected && !map) showMap(el, lat, lng, label); }).catch(() => { el.innerHTML = `<div class="empty">โหลดแผนที่ไม่ได้ ใช้ลิงก์ Google Maps ด้านบนแทนได้</div>`; });
  map = L.map(el, { scrollWheelZoom: false }).setView([lat, lng], 14);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  L.marker([lat, lng]).addTo(map).bindPopup(esc(label));
}
const shortDay = (iso) => { const [, m, d] = iso.split("-").map(Number); return `${d} ${TH_M[m - 1]}`; };
const shortRange = (s, e) => (!e || s === e ? shortDay(s) : s.slice(0, 7) === e.slice(0, 7) ? `${+s.slice(8, 10)}–${shortDay(e)}` : `${shortDay(s)} – ${shortDay(e)}`);
const spanNote = (j, eid) => {
  const sp = empSpan(j, eid), js = j.startDate, je = j.endDate || j.startDate;
  if (!sp) return ` <small class="muted">(ไม่ได้ร่วมงาน)</small>`;
  const a = sp.startDate !== js ? "ตั้งแต่ " + shortDay(sp.startDate) : "", b = sp.endDate !== je ? "ถึง " + shortDay(sp.endDate) : "";
  return a || b ? ` <small class="muted">(${a}${a && b ? " " : ""}${b})</small>` : "";
};

/* ================================================================ มอบหัวหน้างานจัดทีม + แจ้งเตือน */
// งานที่แอดมินมอบให้หัวหน้างานแล้วแต่ยังไม่มีรายชื่อพนักงาน
const waitingTeam = (j) => !!j.leadUid && !(j.employeeIds || []).length && !["cancelled", "postponed"].includes(j.status) && (j.endDate || j.startDate) >= today();
let usersCache = null;    // ผู้ใช้ทั้งหมด (แอดมิน) ใช้ซ้ำในรอบการเปิดเว็บ ไม่อ่านฐานข้อมูลซ้ำ
const userNames = async () => { usersCache ||= await api.list("users").catch(() => []); return new Map(usersCache.map((u) => [u.id, u.name || u.username || ""])); };
let plannerList = null;   // รายชื่อหัวหน้างาน (แอดมินอ่านได้เท่านั้น)
async function loadPlanners() {
  if (!plannerList) plannerList = (await api.list("users")).filter((u) => u.role === "planner" && u.active !== false).map((u) => ({ id: u.id, name: u.name || u.username || "-" })).sort((a, b) => a.name.localeCompare(b.name, "th"));
  return plannerList;
}
const pushReady = () => MODE === "firebase" && !!PUSH_VAPID_KEY;
async function notifyLead(jobId) {
  if (!NOTIFY_URL || MODE !== "firebase") return void setTimeout(() => toast("บันทึกแล้ว · ยังไม่ได้ตั้งค่าแจ้งเตือน กรุณาแจ้งหัวหน้างานเอง"), 1800);
  try {
    const idToken = await api.getIdToken();
    const res = await fetch(NOTIFY_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ idToken, jobId }), redirect: "follow" });
    const r = await res.json();
    if (r.ok) toast("แจ้งเตือนหัวหน้างานแล้ว");
    else toast(r.error === "no device" ? "หัวหน้างานคนนี้ยังไม่ได้เปิดรับแจ้งเตือน กรุณาแจ้งเอง" : "ส่งแจ้งเตือนไม่สำเร็จ กรุณาแจ้งหัวหน้างานเอง", "error");
  } catch (e) { console.warn(e); toast("ส่งแจ้งเตือนไม่สำเร็จ กรุณาแจ้งหัวหน้างานเอง", "error"); }
}
/* ---------- แจ้งแอดมิน/หัวหน้างานคนอื่นเมื่อมีงานใหม่ (คนที่ถูกมอบให้จัดทีมได้ข้อความ "รอคุณจัดทีม" ในครั้งเดียวกัน)
   เข้าคิวในเครื่องก่อน: ถ้าเพิ่มงานตอนไม่มีเน็ต จะส่งเมื่อข้อมูลงานขึ้นเซิร์ฟเวอร์แล้ว */
const notifyKey = () => "mtvschem_notify_" + state.user.uid;
const notifyQueue = () => { try { return JSON.parse(localStorage.getItem(notifyKey())) || []; } catch { return []; } };
const setNotifyQueue = (q) => { try { if (q.length) localStorage.setItem(notifyKey(), JSON.stringify(q)); else localStorage.removeItem(notifyKey()); } catch { /* ignore */ } };
function notifyNewJob(jobId, d) {
  if (!NOTIFY_URL || MODE !== "firebase") return;
  const lead = !!d.leadUid && !(d.employeeIds || []).length;
  if ((d.endDate || d.startDate) < today()) return;   // งานย้อนหลังไม่ต้องแจ้ง
  setNotifyQueue([...notifyQueue(), { jobId, lead, at: Date.now() }].slice(-20));
  if (!api.lastQueued()) sendNotifyQueue();
}
let sendingNotify = false;
async function sendNotifyQueue() {
  if (sendingNotify || !state.user || !can.edit() || navigator.onLine === false) return;
  sendingNotify = true;
  try {
    for (const it of notifyQueue()) {
      if (Date.now() - it.at < 2 * 864e5) {
        const idToken = await api.getIdToken();
        const res = await fetch(NOTIFY_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "newJob", idToken, jobId: it.jobId }), redirect: "follow" });
        const r = await res.json();
        if (it.lead) toast(r.lead === "sent" || (r.ok && r.lead === undefined) ? "แจ้งเตือนหัวหน้างานแล้ว" : r.lead === "no device" || r.error === "no device" ? "หัวหน้างานคนนี้ยังไม่ได้เปิดรับแจ้งเตือน กรุณาแจ้งเอง" : "ส่งแจ้งเตือนไม่สำเร็จ กรุณาแจ้งหัวหน้างานเอง", r.lead === "sent" || (r.ok && r.lead === undefined) ? "" : "error");
      }
      setNotifyQueue(notifyQueue().filter((x) => x.jobId !== it.jobId));
    }
  } catch (e) { console.warn("notify", e); }   // เก็บไว้ในคิว ส่งใหม่เมื่อมีสัญญาณหรือเปิดเว็บครั้งหน้า
  finally { sendingNotify = false; }
}
window.addEventListener("online", () => setTimeout(() => { if (!waitingWrites) sendNotifyQueue(); }, 4000));

/* ---------- ตัวเลขบนไอคอนแอป */
let freshIds = [];   // งานใหม่ที่เข้ามาตอนไม่ได้เปิดเว็บ แสดงให้ดูรอบนี้แล้วล้าง
async function syncBadge() {
  if (!state.user || !can.edit()) return;
  const uid = state.user.uid, team = state.jobs.filter((j) => j.leadUid === uid && waitingTeam(j)).map((j) => j.id);
  await lockBadge(async () => {
    const s = await readBadge();
    if (state.user?.uid !== uid) return;
    if (document.visibilityState === "visible" && s.fresh.length) { freshIds = [...new Set([...freshIds, ...s.fresh])]; s.fresh = []; drawTeamBox(); }
    await writeBadge({ team, fresh: s.fresh });
  });
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncBadge(); });
// อนุญาตแจ้งเตือนไว้แล้ว: ตรวจวันละครั้งว่ารหัสเครื่องยังใช้ได้ (ออก-เข้าระบบใหม่ หรือรหัสหมดอายุ)
function keepPush() {
  if (!can.edit() || !pushReady() || !("Notification" in window) || Notification.permission !== "granted") return;
  const k = "mtvschem_push_day_" + state.user.uid;
  try { if (api.hasPushToken() && localStorage.getItem(k) === today()) return; } catch { return; }
  setTimeout(() => { if (state.user) api.enablePush(PUSH_VAPID_KEY).then(() => localStorage.setItem(k, today())).catch((e) => console.warn("push", e)); }, 5000);
}
const PUSH_LATER = "mtvschem_push_later";
const pushLater = () => { try { return Date.now() - Number(localStorage.getItem(PUSH_LATER) || 0) < 14 * 864e5; } catch { return false; } };
// กล่องด้านบนหน้าแผนงาน/ข้อมูลรวม: งานใหม่ งานรอจัดทีม และปุ่มเปิดรับแจ้งเตือน (หัวหน้างาน)
function drawTeamBox() {
  const el = $("#teamBox"); if (!el) return;
  if (!can.edit()) { el.innerHTML = ""; return; }
  const mine = state.jobs.filter((j) => waitingTeam(j) && (can.admin() || j.leadUid === state.user.uid)).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const perm = "Notification" in window ? Notification.permission : "none";
  const ask = pushReady() && perm !== "granted" && !pushLater();
  const fresh = freshIds.map(findJob).filter((j) => j && !mine.includes(j));
  el.innerHTML = (ask ? `<div class="push-ask"><span>${perm === "none" ? "iPhone: กดแชร์ → เพิ่มไปยังหน้าจอโฮม แล้วเปิดจากไอคอนเพื่อรับแจ้งเตือน" : perm === "denied" ? "เครื่องนี้ปิดการแจ้งเตือนไว้ เปิดได้ในการตั้งค่าของเบราว์เซอร์" : can.admin() ? "รับแจ้งเตือนเมื่อมีคนเพิ่มงานใหม่" : "รับแจ้งเตือนเมื่อมีงานใหม่ หรือมีงานรอคุณจัดทีม"}</span><span class="actions">${perm === "default" ? `<button type="button" class="btn primary big" id="pushOn">เปิดรับแจ้งเตือน</button>` : ""}<button type="button" class="btn big" id="pushLater">ไว้ทีหลัง</button></span></div>` : "")
    + (fresh.length ? `<div class="team-wait"><b>งานใหม่ (${fresh.length})</b>${fresh.slice(0, 8).map((j) => `<a href="#/job/${esc(j.id)}"><span>${esc(fmtRange(j.startDate, j.endDate))}</span> ${esc(j.title)}${j.createdBy ? ` <small>· เพิ่มโดย ${esc(j.createdBy)}</small>` : ""}</a>`).join("")}<button type="button" class="btn sm" id="freshOk">รับทราบ</button></div>` : "")
    + (mine.length ? `<div class="team-wait"><b>${can.admin() ? "งานรอหัวหน้างานจัดทีม" : "งานรอคุณจัดทีม"} (${mine.length})</b>${mine.slice(0, 8).map((j) => `<a href="#/job/${esc(j.id)}/edit"><span>${esc(fmtRange(j.startDate, j.endDate))}</span> ${esc(j.title)}${can.admin() ? ` <small>· ${esc(j.leadName || "")}</small>` : ""}</a>`).join("")}</div>` : "");
  $("#freshOk")?.addEventListener("click", () => { freshIds = []; drawTeamBox(); });
  $("#pushLater")?.addEventListener("click", () => { try { localStorage.setItem(PUSH_LATER, Date.now()); } catch { /* ignore */ } drawTeamBox(); });
  $("#pushOn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if ((await Notification.requestPermission()) !== "granted") return drawTeamBox();
    btn.disabled = true;
    try { await api.enablePush(PUSH_VAPID_KEY); toast("เปิดรับแจ้งเตือนบนเครื่องนี้แล้ว"); drawTeamBox(); }
    catch (err) { console.warn(err); toast("เปิดแจ้งเตือนไม่สำเร็จ: " + (err.code || err.message), "error"); btn.disabled = false; }
  });
}

/* ================================================================ 1) ข้อมูลรวม */
const MISS = { doc: "เลขที่เอกสาร", staff: "รายชื่อพนักงาน", type: "ประเภทงาน", prov: "จังหวัด", detail: "รายละเอียดงาน", report: "Report หลังจบงาน" };
// ข้อมูลที่ยังกรอกไม่ครบ (ไม่นับวันหยุด / งานยกเลิก / งานเลื่อน)
function missingOf(j) {
  if (j.jobType === "วันหยุด" || ["cancelled", "postponed"].includes(j.status)) return [];
  const m = [];
  if (!(j.docNo || "").trim()) m.push("doc");
  if (!(j.employeeIds || []).length) m.push("staff");
  if (!j.jobType) m.push("type");
  if (!(j.province || "").trim()) m.push("prov");
  if (!(j.detail || "").trim()) m.push("detail");
  if (!j.reportedAt && (j.endDate || j.startDate) < today()) m.push("report");
  return m;
}
const MISS_ANY = ["doc", "staff", "type", "prov"];
const jf = { q: "", type: "", status: "", month: "", miss: "", mine: false, page: 1, selMode: false, sel: new Set() };   // selMode = โหมดเลือกหลายงาน (เฉพาะแอดมิน)
function missCount(k) { const n = state.jobs.filter((j) => { const m = missingOf(j); return k === "any" ? MISS_ANY.some((x) => m.includes(x)) : m.includes(k); }).length; return n ? ` — ${n} งาน` : ""; }
function viewJobs() {
  view.innerHTML = `
    <div class="page-head"><h1>ข้อมูลรวม</h1><div class="actions">${can.edit() ? `<a class="btn big" href="#/export" title="ออกรายงานเป็นไฟล์ PDF / Excel">${ICON.sheet}รายงาน<span class="hide-m">&nbsp;PDF/Excel</span></a>` : ""}${can.admin() ? `<a class="btn big" href="#/map" title="ดูว่าไปจังหวัดไหนมาแล้วบ้าง">แผนที่งาน</a>` : ""}${can.admin() ? `<button type="button" class="btn big" id="selToggle" title="ติ๊กเลือกหลายงานแล้วเปลี่ยนประเภทงานทีเดียว">${ICON.check}เลือกหลายงาน</button>` : ""}${can.edit() ? `<a class="btn primary big hide-m" href="#/job/new">+ เพิ่มงาน</a>` : ""}</div></div>
    <div class="filters">
      <input id="fq" type="search" aria-label="ค้นหางาน" placeholder="ค้นหา ชื่องาน / รายละเอียด / เลขที่เอกสาร / ชื่อพนักงาน" value="${esc(jf.q)}">
      <details class="fmore" ${innerWidth > 760 || [jf.type, jf.status, jf.month, jf.miss, jf.mine].some(Boolean) ? "open" : ""}><summary>ตัวกรองเพิ่มเติม${[jf.type, jf.status, jf.month, jf.miss, jf.mine].filter(Boolean).length ? ` (ใช้อยู่ ${[jf.type, jf.status, jf.month, jf.miss, jf.mine].filter(Boolean).length})` : ""}</summary><div class="fgrid">
      <select id="ftype" aria-label="ประเภทงาน"><option value="">ทุกประเภทงาน</option>${[...JOB_TYPES, ...LEGACY_JOB_TYPES].map((t) => opt(t.name, t.name, jf.type)).join("")}</select>
      <select id="fstatus" aria-label="สถานะงาน"><option value="">ทุกสถานะ</option>${Object.entries(STATUSES).map(([k, s]) => opt(k, statusText(s), jf.status)).join("")}</select>
      <input id="fmonth" type="month" aria-label="เดือน" value="${esc(jf.month)}" title="กรองตามเดือน">
      <select id="fmiss" aria-label="ความครบถ้วนของข้อมูล" ${can.edit() ? "" : "hidden"} title="ค้นหางานที่ยังกรอกข้อมูลไม่ครบ"><option value="">ตรวจความครบถ้วนของข้อมูล</option><option value="any" ${jf.miss === "any" ? "selected" : ""}>งานที่ข้อมูลไม่ครบ (เอกสาร/พนักงาน/ประเภท/จังหวัด)${missCount("any")}</option>${Object.entries(MISS).map(([k, v]) => opt(k, `ยังไม่มี${k === "report" ? " " : ""}${v}${missCount(k)}`, jf.miss)).join("")}</select>
      ${state.user.employeeId ? `<label class="chk"><input type="checkbox" id="fmine" ${jf.mine ? "checked" : ""}> งานของฉัน</label>` : "<span></span>"}
      </div></details>
    </div>
    <div id="teamBox"></div>
    <div id="oldNote"></div>
    <div id="jobList"></div>
    <div id="selBar" class="sel-bar" hidden></div>`;
  if (!can.admin()) { jf.selMode = false; jf.sel.clear(); }
  $("#selToggle")?.addEventListener("click", () => { jf.selMode = !jf.selMode; jf.sel.clear(); renderJobList(); });
  const upd = (k, v) => { jf[k] = v; jf.page = 1; renderJobList(); };
  // ค้นหา หรือเลือกเดือนที่เก่ากว่า 1 ปี → โหลดประวัติเก่าเพิ่ม (ครั้งเดียวต่อรอบการเปิดเว็บ)
  const needOld = () => jf.q.trim() || (jf.month && jf.month < state.jobsCutoff.slice(0, 7));
  const loadOld = () => {
    if (state.fullJobs) return;
    ensureFullJobs().then(() => { if ($("#jobList")) renderJobList(); }).catch(() => { if ($("#oldNote")) $("#oldNote").innerHTML = `<p class="muted small" style="color:var(--bad)">โหลดงานเก่าไม่สำเร็จ ลองใหม่อีกครั้ง</p>`; });
    renderJobList();
  };
  window.__loadOldJobs = loadOld;
  $("#fq").addEventListener("input", (e) => { upd("q", e.target.value); if (needOld()) loadOld(); });
  $("#ftype").addEventListener("change", (e) => upd("type", e.target.value));
  $("#fstatus").addEventListener("change", (e) => upd("status", e.target.value));
  $("#fmiss").addEventListener("change", (e) => upd("miss", e.target.value));
  $("#fmonth").addEventListener("change", (e) => { upd("month", e.target.value); if (needOld()) loadOld(); });
  $("#fmine")?.addEventListener("change", (e) => upd("mine", e.target.checked));
  renderJobList();
  if (needOld()) loadOld();
}
function filteredJobs() {
  const q = jf.q.trim().toLowerCase();
  return state.jobs
    .filter((j) => {
      if (jf.type && j.jobType !== jf.type) return false;
      if (!jf.type && typeHiddenInList(j.jobType)) return false;   // ประเภทที่แอดมินตั้งให้ซ่อนจากข้อมูลรวม (เลือกกรองประเภทนั้นตรงๆ จะเห็น)
      if (jf.status && (j.status || "planned") !== jf.status) return false;
      if (jf.miss) { const m = missingOf(j); if (!(jf.miss === "any" ? MISS_ANY.some((x) => m.includes(x)) : m.includes(jf.miss))) return false; }
      if (jf.mine && !(j.employeeIds || []).includes(state.user.employeeId)) return false;
      if (jf.month) {
        const ms = jf.month + "-01", me = addDays(jf.month + "-01", 31).slice(0, 7) + "-01";
        if (!(j.startDate < me && (j.endDate || j.startDate) >= ms)) return false;
      }
      if (q) {
        const hay = [j.title, j.detail, ...jobPlan(j), j.docNo, j.province, ...(j.employeeIds || []).map(empName)].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.startDate.localeCompare(a.startDate) || a.title.localeCompare(b.title));
}
function jobCard(j, noSel) {
  const n = (j.employeeIds || []).length, id = esc(j.id), tr = tripInfo(j);
  // ปุ่ม แชร์/แก้ไข/ลบ เห็นเฉพาะผู้ดูแลระบบและหัวหน้างาน · ปุ่มคัดลอกเห็นเฉพาะผู้ดูแลระบบ (จอใหญ่ = ปุ่มไอคอน · มือถือ = ปุ่ม ⋯ เปิดเมนู)
  const sel = !noSel && jf.selMode && can.admin();
  const acts = sel ? `<div class="sel-wrap"><span class="sel-mark" aria-hidden="true">${ICON.check}</span></div>` : can.edit() ? `<div class="jc-actions">
      <a class="ia share-line" href="${esc(lineShareUrl(j))}" target="_blank" rel="noopener" title="แชร์ไป LINE" aria-label="แชร์ไป LINE">${ICON.share}<span class="lbl">แชร์ LINE</span></a>
      ${can.admin() ? `<button type="button" class="ia copy" data-jc="copy" data-id="${id}" title="คัดลอกไปวางใน LINE" aria-label="คัดลอกไปวางใน LINE">${ICON.copy}<span class="lbl">คัดลอก</span></button>` : ""}
      <a class="ia edit" href="#/job/${id}/edit" title="แก้ไข" aria-label="แก้ไข">${ICON.edit}<span class="lbl">แก้ไข</span></a>
      <button type="button" class="ia del" data-jc="del" data-id="${id}" title="ลบ" aria-label="ลบ">${ICON.trash}<span class="lbl">ลบ</span></button>
    </div><button type="button" class="jc-more" data-jc="more" data-id="${id}" aria-label="เมนูงาน (แชร์ / แก้ไข / ลบ)">⋯</button>` : "";
  // แถบสถานะบนหัวการ์ด: เลยวันกลับแล้ว = เขียว · อยู่ระหว่างวันไป-วันกลับของวันนี้ = เหลือง (ขอบซ้ายยังเป็นสีประเภทงาน; งานยกเลิก/เลื่อนไม่มีแถบ)
  const td = today(), live = !["cancelled", "postponed"].includes(j.status);
  const phase = !live ? "" : (j.endDate || j.startDate) < td ? "ph-done" : jobDates(j).includes(td) ? "ph-now" : "";
  // ข้อมูลที่ยังขาด รวมเป็นบรรทัดเดียว (แทนป้ายหลายอัน)
  const warn = (can.edit() ? missingOf(j) : []).filter((k) => k === "doc" || k === "staff" || (jf.miss && (jf.miss === "any" ? MISS_ANY.includes(k) : k === jf.miss))).map((k) => MISS[k]);
  const pills = (j.urgent ? `<span class="status urgent">งานด่วน</span>` : "") + (j.status && j.status !== "planned" ? statusBadge(j.status) : "");
  const meta = [
    j.jobType ? `<span class="jc-type"><i></i>${typeEmoji(j.jobType) ? esc(typeEmoji(j.jobType)) + " " : ""}${esc(j.jobType)}</span>` : "",
    j.province ? `<span>${esc(j.province)}</span>` : "",
    n ? `<span>${n} คน</span>` : "",
    tr.short ? `<span class="jc-trip ${tr.kind}">${tr.short}</span>` : "",
    j.reportedAt && can.edit() ? `<span>✓ มี Report</span>` : "",
  ].filter(Boolean).join("");
  if (waitingTeam(j)) warn.splice(warn.indexOf(MISS.staff), warn.includes(MISS.staff) ? 1 : 0);
  return `<div class="job-item ${phase}${sel ? " selecting" : ""}${sel && jf.sel.has(j.id) ? " picked" : ""}" data-id="${id}"${sel ? ` role="checkbox" tabindex="0" aria-checked="${jf.sel.has(j.id)}" aria-label="${esc(j.title)}"` : ""} style="--c:${typeColor(j.jobType)}">${phase ? `<div class="ph-band">${phase === "ph-done" ? "เสร็จแล้ว" : "กำลังทำงานอยู่"}</div>` : ""}<a class="job-card ${esc(j.status)}" href="#/job/${id}">
    <div class="jc-top"><span class="jc-date">${j.workDates?.length ? esc(datesLabel(j)) : fmtRange(j.startDate, j.endDate)}${j.departTime ? ` · นัด ${esc(j.departTime)} น.` : ""}</span><span class="jc-pills">${pills}</span></div>
    <div class="jc-title"><span>${esc(j.title)}</span></div>
    ${j.detail ? `<div class="jc-detail">${esc(j.detail)}</div>` : ""}
    ${meta ? `<div class="jc-meta">${meta}</div>` : ""}
    ${waitingTeam(j) ? `<div class="jc-warn">⏳ รอ ${esc(j.leadName || "หัวหน้างาน")} จัดทีม</div>` : ""}
    ${warn.length ? `<div class="jc-warn">⚠ ยังไม่มี: ${warn.join(" · ")}</div>` : ""}
  </a>${acts}</div>`;
}
// เมนูงาน (มือถือ): แชร์ / คัดลอก (แอดมิน) / แก้ไข / ลบ
function openJobMenu(j, btn, done) {
  const c = openModal(`<h2 style="margin-top:0">${esc(j.title)}</h2><p class="muted small">${esc(fmtRange(j.startDate, j.endDate))}</p>
    <div class="sheet-acts">
      <a class="btn big share-line" data-m="share" href="${esc(lineShareUrl(j))}" target="_blank" rel="noopener">${ICON.share}แชร์ไป LINE</a>
      ${can.admin() ? `<button type="button" class="btn big copy" data-m="copy">${ICON.copy}คัดลอกไปวางใน LINE</button>` : ""}
      <a class="btn big" href="#/job/${esc(j.id)}/edit">${ICON.edit}แก้ไข</a>
      <button type="button" class="btn big danger" data-m="del">${ICON.trash}ลบ</button>
      <button type="button" class="btn big ghost" data-x>ปิด</button>
    </div>`);
  $("[data-x]", c).onclick = closeModal;
  $("[data-m=share]", c).onclick = () => setTimeout(closeModal, 0);   // รอให้เบราว์เซอร์เปิดลิงก์ก่อนค่อยปิดเมนู
  $("[data-m=copy]", c)?.addEventListener("click", () => { closeModal(); copyJobText(j); });
  $("[data-m=del]", c).onclick = async () => { closeModal(); if (await deleteJob(j, btn)) done(); };
}function renderOldNote() {
  const el = $("#oldNote"); if (!el) return;
  el.innerHTML = state.fullJobs ? "" : fullPromise
    ? `<p class="muted small">กำลังโหลดงานเก่า…</p>`
    : `<p class="muted small">แสดงงานย้อนหลัง 1 ปีและงานล่วงหน้า · <button type="button" class="btn sm" id="loadOldBtn">โหลดงานเก่าทั้งหมด</button></p>`;
  $("#loadOldBtn")?.addEventListener("click", () => window.__loadOldJobs && window.__loadOldJobs());
}
/* แถบเครื่องมือเลือกหลายงาน (แอดมินเท่านั้น): เลือกงาน → เลือกประเภทใหม่ → เปลี่ยนทีเดียว */
function renderSelBar(list) {
  const bar = $("#selBar"); if (!bar) return;
  const on = jf.selMode && can.admin();
  $("#selToggle")?.classList.toggle("on", on);
  if ($("#selToggle")) $("#selToggle").lastChild.textContent = on ? "ออกจากโหมดเลือก" : "เลือกหลายงาน";
  bar.hidden = !on;
  if (!on) { bar.innerHTML = ""; return; }
  const n = jf.sel.size;
  bar.innerHTML = `<div class="sel-info"><b>เลือกแล้ว ${n} งาน</b>
      <button type="button" class="btn sm" data-sa>เลือกทั้งหมด ${list.length} งานที่แสดง</button>
      <button type="button" class="btn sm" data-sc ${n ? "" : "disabled"}>ล้าง</button></div>
    <div class="sel-do"><button type="button" class="btn primary big" data-sgo ${n ? "" : "disabled"}>${ICON.edit}แก้ไข ${n} งานที่เลือก</button></div>`;
  $("[data-sa]", bar).onclick = () => { list.forEach((j) => jf.sel.add(j.id)); renderJobList(); };
  $("[data-sc]", bar).onclick = () => { jf.sel.clear(); renderJobList(); };
  $("[data-sgo]", bar).onclick = () => openBulkEdit();
}
// หน้าต่างแก้ไขหลายงาน: ช่องไหนเว้นว่าง = ไม่เปลี่ยนค่านั้น
function openBulkEdit() {
  if (!can.admin() || !jf.sel.size) return;
  const jobs = [...jf.sel].map(findJob).filter(Boolean);
  const names = [...new Set(jobs.map((j) => j.title))];
  const c = openModal(`<h2>แก้ไข ${jobs.length} งานที่เลือก</h2>
    <p class="muted small">กรอกเฉพาะช่องที่ต้องการเปลี่ยน ช่องที่เว้นว่างจะไม่ถูกแก้ไข</p>
    <label class="bk-f">ชื่องาน / ลูกค้า (ใช้ชื่อเดียวกันทั้งหมด)<input id="bkTitle" type="text" placeholder="เช่น ไทยอโกร" autocomplete="off"></label>
    ${names.length > 1 ? `<p class="muted small bk-names">ชื่อที่พบในงานที่เลือก: ${names.slice(0, 8).map(esc).join(" · ")}${names.length > 8 ? " …" : ""}</p>` : ""}
    <label class="bk-f">ประเภทงาน<select id="bkType"><option value="__">— ไม่เปลี่ยน —</option>${JOB_TYPES.map((t) => opt(t.name, `${t.emoji ? t.emoji + " " : ""}${t.name}`, "")).join("")}<option value="">(ไม่ระบุประเภท)</option></select></label>
    <label class="bk-f">จังหวัด<select id="bkProv"><option value="__">— ไม่เปลี่ยน —</option>${PROVINCES.map((p) => opt(p, p, "")).join("")}</select></label>
    <label class="bk-f">รูปแบบการเดินทาง (งานหลายวัน)<select id="bkTrip"><option value="__">— ไม่เปลี่ยน —</option><option value="daytrip">ไปกลับทุกวัน (ไม่ค้างคืน)</option><option value="overnight">ค้างคืน</option></select></label>
    <label class="bk-f">เลขที่เอกสาร / หมายเลขงาน<input id="bkDoc" type="text" placeholder="เว้นว่าง = ไม่เปลี่ยน" autocomplete="off"></label>
    <div class="form-actions"><button type="button" class="btn ghost" data-x>ยกเลิก</button><button type="button" class="btn primary big" data-ok>บันทึกการแก้ไข</button></div>`);
  $("[data-x]", c).onclick = closeModal;
  $("[data-ok]", c).onclick = async () => {
    const title = $("#bkTitle", c).value.trim(), type = $("#bkType", c).value, prov = $("#bkProv", c).value, doc = $("#bkDoc", c).value.trim(), trip = $("#bkTrip", c).value;
    const patch = {};
    if (trip !== "__") patch.tripMode = trip;
    if (title) patch.title = title;
    if (type !== "__") patch.jobType = type;
    if (prov !== "__") patch.province = prov;
    if (doc) patch.docNo = doc;
    const keys = Object.keys(patch);
    if (!keys.length) return toast("ยังไม่ได้กรอกอะไรที่จะเปลี่ยน", "error");
    const todo = jobs.filter((j) => keys.some((k) => (j[k] || "") !== patch[k]));
    if (!todo.length) { closeModal(); return toast("งานที่เลือกมีค่าตรงกับที่กรอกอยู่แล้ว"); }
    const lbl = { title: "ชื่องาน", jobType: "ประเภทงาน", province: "จังหวัด", docNo: "เลขที่เอกสาร", tripMode: "การเดินทาง" };
    const sum = keys.map((k) => `${lbl[k]} → "${k === "tripMode" ? (patch[k] === "daytrip" ? "ไปกลับทุกวัน" : "ค้างคืน") : patch[k] || "ไม่ระบุ"}"`).join(" · ");
    closeModal();
    if (!(await confirmBox(`แก้ไข ${todo.length} งาน: ${sum}`, "ยืนยันแก้ไข"))) return;
    await applyBulkEdit(todo, patch);
  };
  $("#bkTitle", c).focus();
}
async function applyBulkEdit(jobs, patch) {
  await busy(document.body, async () => {
    let done = 0, fail = 0, i = 0;
    const worker = async () => {
      while (i < jobs.length) {
        const j = jobs[i++];
        try { await saveJob(j.id, { ...patch }); done++; } catch (e) { console.error(e); fail++; }
        toast(`กำลังบันทึก ${done + fail}/${jobs.length}`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, worker));
    toast(fail ? `แก้ไขแล้ว ${done} งาน · ไม่สำเร็จ ${fail} งาน` : `แก้ไขแล้ว ${done} งาน`, fail ? "error" : "");
    jf.sel.clear();
    renderJobList();
  });
}function renderJobList() {
  drawTeamBox();
  renderOldNote();
  const list = filteredJobs(), per = 20, pages = Math.max(1, Math.ceil(list.length / per));
  jf.page = Math.min(jf.page, pages);
  const slice = list.slice((jf.page - 1) * per, jf.page * per);
  $("#jobList").innerHTML = list.length
    ? `<p class="muted small">พบ ${list.length} งาน <span class="ph-legend"><i class="ph-dot done"></i>เสร็จแล้ว <i class="ph-dot now"></i>กำลังทำงานอยู่</span></p><div class="cards">${slice.map((j) => jobCard(j)).join("")}</div>
       ${pages > 1 ? `${pagerHtml(jf.page, pages)}` : ""}`
    : `<div class="panel empty">ไม่พบงานตามเงื่อนไข</div>`;
  $$(".pager [data-p]", $("#jobList")).forEach((b) => (b.onclick = () => { jf.page = +b.dataset.p; renderJobList(); window.scrollTo(0, 0); }));
  renderSelBar(list);
  $$(".job-item.selecting", $("#jobList")).forEach((el) => (el.onclick = el.onkeydown = (e) => {
    if (e.type === "keydown" && ![" ", "Enter"].includes(e.key)) return;
    e.preventDefault();
    const id = el.dataset.id;
    if (jf.sel.has(id)) jf.sel.delete(id); else jf.sel.add(id);
    el.classList.toggle("picked", jf.sel.has(id)); el.setAttribute("aria-checked", jf.sel.has(id));
    renderSelBar(filteredJobs());
  }));
  bindJobCards($("#jobList"), renderJobList);
}
// เลขหน้าแบบย่อ: แรก … ใกล้เคียง … สุดท้าย
function pagerHtml(cur, n) {
  const nums = [...new Set([1, cur - 1, cur, cur + 1, n])].filter((x) => x >= 1 && x <= n).sort((a, b) => a - b);
  const btn = (p, label, attr = "") => `<button type="button" class="btn ${p === cur && !attr ? "current" : ""}" data-p="${p}" ${p === cur && !attr ? 'aria-current="page"' : ""} ${attr}>${label}</button>`;
  return `<nav class="pager" aria-label="เลขหน้า">${btn(cur - 1, "‹", `aria-label="หน้าก่อน" ${cur === 1 ? "disabled" : ""}`)}${nums.map((x, i) => (i && x - nums[i - 1] > 1 ? `<span class="muted">…</span>` : "") + btn(x, x)).join("")}${btn(cur + 1, "›", `aria-label="หน้าถัดไป" ${cur === n ? "disabled" : ""}`)}</nav>`;
}
// ปุ่มบนการ์ดงาน (คัดลอก / ลบ / ⋯) — ทุกหน้าที่ใช้ jobCard ต้องเรียก · done() = วาดรายการใหม่หลังลบ
function bindJobCards(root, done) {
  $$("[data-jc]", root).forEach((b) => (b.onclick = async () => {
    const j = findJob(b.dataset.id);
    if (!j) return;
    if (!can.edit()) return;
    if (b.dataset.jc === "more") openJobMenu(j, b, done);
    else if (b.dataset.jc === "copy") copyJobText(j);
    else if (await deleteJob(j, b)) done();
  }));
}

/* ================================================================ รายงานงาน → PDF / Excel (แอดมิน + หัวหน้างาน) */
const RPT_ORG = "บ.วีเอส เคม", RPT_TITLE = "รายงานสรุปการปฏิบัติงานภาคสนาม";
const TH_M_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const rx = { type: "", mode: "month", m1: "", m2: "", y1: "", y2: "", status: "", emp: "" };
const fmtFull = (iso) => { if (!iso) return "-"; const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return `${d} ${TH_M[m - 1]} ${y + 543}`; };
const rangeFull = (s, e) => (!e || s === e ? fmtFull(s) : `${fmtFull(s)} – ${fmtFull(e)}`);
const monthFull = (ym) => { const [y, m] = ym.split("-").map(Number); return `${TH_M_FULL[m - 1]} ${y + 543}`; };
function rxRange() {
  if (rx.mode === "month" && (rx.m1 || rx.m2)) {
    const a = rx.m1 || rx.m2, b = rx.m2 || rx.m1, lo = a < b ? a : b, hi = a < b ? b : a, [y, m] = hi.split("-").map(Number);
    return { from: lo + "-01", to: isoOf(new Date(y, m, 0)), label: lo === hi ? monthFull(lo) : `${monthFull(lo)} ถึง ${monthFull(hi)}` };
  }
  if (rx.mode === "year" && (rx.y1 || rx.y2)) {
    const a = +(rx.y1 || rx.y2), b = +(rx.y2 || rx.y1), lo = Math.min(a, b), hi = Math.max(a, b);
    return { from: `${lo}-01-01`, to: `${hi}-12-31`, label: lo === hi ? `ปี พ.ศ. ${lo + 543}` : `ปี พ.ศ. ${lo + 543} ถึง ${hi + 543}` };
  }
  return { from: "", to: "", label: "ทั้งหมด (ทุกช่วงเวลา)" };
}
function rxJobs() {
  const { from, to } = rxRange();
  return state.jobs.filter((j) => {
    if (rx.type === "__none" ? j.jobType : rx.type && j.jobType !== rx.type) return false;
    if (rx.status && (j.status || "planned") !== rx.status) return false;
    if (rx.emp && !(j.employeeIds || []).includes(rx.emp)) return false;
    if (from && (j.endDate || j.startDate) < from) return false;
    if (to && j.startDate > to) return false;
    if (from && j.workDates?.length && !jobDates(j).some((d) => d >= from && d <= to)) return false;   // เข้างานเป็นช่วง ๆ และไม่มีวันเข้างานในช่วงที่เลือก
    return true;
  }).sort((a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title));
}
function rxCrit() {
  return [
    ["ประเภทงาน", rx.type === "__none" ? "ไม่ระบุประเภท" : rx.type || "ทุกประเภทงาน"],
    ["ช่วงเวลา", rxRange().label],
    ["สถานะงาน", rx.status ? STATUSES[rx.status]?.label || rx.status : "ทุกสถานะ"],
    ["พนักงาน", rx.emp ? empName(rx.emp) : "ทุกคน"],
  ];
}
function rxRows(list) {
  const range = rxRange();
  return list.map((j) => ({ j, c: countInRange(j, range) })).map(({ j, c }, i) => ({
    no: i + 1, date: rangeFull(j.startDate, j.endDate) + (j.workDates?.length ? ` (เข้างาน ${datesLabel(j)})` : "") + c.note, days: c.days, trip: c.trip, nights: c.nights, title: j.title || "-", type: j.jobType || "-",
    province: j.province || "-", docNo: j.docNo || "-", staff: (j.employeeIds || []).map(empName).join(", ") || "-",
    status: STATUSES[j.status || "planned"]?.label || "-", detail: [j.detail || "", ...planDays(j).map((d) => `${fmtDate(d.date)}: ${d.text || "-"}`), ...planDays(j, j.dayReport || []).map((d) => `ทำจริง ${fmtDate(d.date)}: ${d.text || "-"}`)].filter(Boolean).join("\n"),
  }));
}
function rxSummary(rows) {
  const m = new Map();
  rows.forEach((r) => { const o = m.get(r.type) || { type: r.type, n: 0, days: 0 }; o.n++; o.days += r.days; m.set(r.type, o); });
  return [...m.values()].sort((a, b) => b.n - a.n);
}
const RX_COLS = [["no", "ลำดับ"], ["date", "วันที่ปฏิบัติงาน"], ["days", "จำนวนวัน"], ["trip", "การเดินทาง"], ["title", "ชื่องาน / ลูกค้า"], ["type", "ประเภทงาน"], ["province", "จังหวัด"], ["docNo", "เลขที่เอกสาร"], ["staff", "ผู้ปฏิบัติงาน"], ["status", "สถานะ"], ["detail", "รายละเอียดงาน"]];
const rxStamp = () => { const d = new Date(); return `${fmtFull(isoOf(d))} เวลา ${pad(d.getHours())}:${pad(d.getMinutes())} น.`; };
const RX_PREVIEW = 200;   // ตัวอย่างบนจอแสดงไม่เกินนี้ (ไฟล์ Excel/PDF ได้ครบทุกแถว)
function rxDoc(list, limit = Infinity) {
  const rows = rxRows(list), sum = rxSummary(rows), totalDays = rows.reduce((s, r) => s + r.days, 0);
  return `<article class="rpt-doc" tabindex="0" aria-label="ตัวอย่างรายงาน">
    <header class="rpt-head"><div class="rpt-org">${esc(RPT_ORG)}</div><h2>${esc(RPT_TITLE)}</h2></header>
    <table class="rpt-crit">${rxCrit().map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}<tr><th>จำนวนงานทั้งสิ้น</th><td><b>${rows.length}</b> งาน (รวม ${totalDays} วันทำงาน · ค้างคืนรวม ${rows.reduce((s, r) => s + r.nights, 0)} คืน)</td></tr></table>
    ${rows.length ? `<h3>สรุปตามประเภทงาน</h3>
    <table class="rpt-tbl rpt-sum"><thead><tr><th>ประเภทงาน</th><th class="c">จำนวนงาน</th><th class="c">รวมจำนวนวัน</th></tr></thead><tbody>
      ${sum.map((s) => `<tr><td>${esc(s.type)}</td><td class="c">${s.n}</td><td class="c">${s.days}</td></tr>`).join("")}
      <tr class="tot"><td>รวมทั้งสิ้น</td><td class="c">${rows.length}</td><td class="c">${totalDays}</td></tr></tbody></table>
    <h3>รายละเอียดงาน</h3>
    <table class="rpt-tbl rpt-list"><thead><tr>${RX_COLS.map(([k, t]) => `<th class="${k === "no" || k === "days" ? "c" : ""}">${t}</th>`).join("")}</tr></thead><tbody>
      ${rows.slice(0, limit).map((r) => `<tr>${RX_COLS.map(([k]) => `<td class="${k === "no" || k === "days" ? "c" : ""}">${esc(r[k])}</td>`).join("")}</tr>`).join("")}</tbody></table>${rows.length > limit ? `<p class="no-print muted small">แสดงตัวอย่าง ${limit} จาก ${rows.length} งาน · ไฟล์ Excel และ PDF จะได้ครบทุกงาน</p>` : ""}`
      : `<p class="rpt-empty">ไม่พบงานตามเงื่อนไขที่เลือก</p>`}
    <footer class="rpt-foot">ออกรายงานเมื่อ ${esc(rxStamp())} · ผู้ออกรายงาน: ${esc(state.user.name)}<br>เอกสารนี้จัดทำจากระบบ MTVSCHEM SCH</footer>
  </article>`;
}
/* ---------- แผนที่งาน (แอดมินเท่านั้น): นับงานรายจังหวัดจากข้อมูลที่โหลดไว้แล้ว ไม่อ่าน Firestore เพิ่มในช่วง 1 ปีล่าสุด ---------- */
const mapF = { from: "", to: "", type: "", emp: "", pick: "", zoom: 1 };
const REGIONS = {
  "ภาคเหนือ": "เชียงใหม่ ลำพูน ลำปาง อุตรดิตถ์ แพร่ น่าน พะเยา เชียงราย แม่ฮ่องสอน",
  "ภาคตะวันออกเฉียงเหนือ": "นครราชสีมา บุรีรัมย์ สุรินทร์ ศรีสะเกษ อุบลราชธานี ยโสธร ชัยภูมิ อำนาจเจริญ บึงกาฬ หนองบัวลำภู ขอนแก่น อุดรธานี เลย หนองคาย มหาสารคาม ร้อยเอ็ด กาฬสินธุ์ สกลนคร นครพนม มุกดาหาร",
  "ภาคกลาง": "กรุงเทพมหานคร สมุทรปราการ นนทบุรี ปทุมธานี พระนครศรีอยุธยา อ่างทอง ลพบุรี สิงห์บุรี ชัยนาท สระบุรี นครนายก นครสวรรค์ อุทัยธานี กำแพงเพชร สุโขทัย พิษณุโลก พิจิตร เพชรบูรณ์ สุพรรณบุรี นครปฐม สมุทรสาคร สมุทรสงคราม",
  "ภาคตะวันออก": "ชลบุรี ระยอง จันทบุรี ตราด ฉะเชิงเทรา ปราจีนบุรี สระแก้ว",
  "ภาคตะวันตก": "ตาก ราชบุรี กาญจนบุรี เพชรบุรี ประจวบคีรีขันธ์",
  "ภาคใต้": "นครศรีธรรมราช กระบี่ พังงา ภูเก็ต สุราษฎร์ธานี ระนอง ชุมพร สงขลา สตูล ตรัง พัทลุง ปัตตานี ยะลา นราธิวาส",
};
const MAP_LEVELS = [[1, "#bcd4f2", "1 ครั้ง"], [2, "#7faae6", "2–3"], [4, "#3a76c8", "4–6"], [7, "#12315c", "7 ขึ้นไป"]];
const mapColor = (n) => MAP_LEVELS.reduce((c, [min, col]) => (n >= min ? col : c), "#e3e8f0");
let mapData = null;
// ซูม 1 เท่า = เห็นทั้งประเทศพอดีจอ (กว้างไม่เกินกรอบ สูงไม่เกิน 70% ของจอ)
const mapWidth = () => `calc(min(100%, ${(70 * mapData.MAP_W / mapData.MAP_H).toFixed(1)}vh) * ${mapF.zoom})`;

function mapStats() {
  const jobs = state.jobs.filter((j) => j.jobType !== "วันหยุด" && !["cancelled", "postponed"].includes(j.status)
    && (mapF.type ? j.jobType === mapF.type : !typeHiddenInList(j.jobType))
    && (!mapF.emp || (j.employeeIds || []).includes(mapF.emp))
    && jobDates(j).some((d) => d >= mapF.from && d <= mapF.to))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  const by = {}, none = [];
  jobs.forEach((j) => (mapData.MAP_PATHS[j.province] ? (by[j.province] ||= []).push(j) : none.push(j)));
  const regions = Object.entries(REGIONS).map(([name, list]) => {
    const all = list.split(" "), hit = all.filter((p) => by[p]);
    return { name, total: all.length, hit: hit.length, jobs: hit.reduce((s, p) => s + by[p].length, 0) };
  });
  const ranked = Object.keys(by).sort((a, b) => by[b].length - by[a].length || a.localeCompare(b, "th"));
  return { by, none, regions, ranked, total: jobs.length - none.length };
}

const mapJobRow = (j) => `<a class="map-job" href="#/job/${esc(j.id)}"><b>${esc(tTitle(j))}</b><span class="muted small">${esc(datesLabel(j))} ${+j.startDate.slice(0, 4) + 543}${j.jobType ? " · " + esc(j.jobType) : ""}</span></a>`;
const mapRange = () => `${fmtDate(mapF.from)} – ${fmtDate(mapF.to)}`;

function drawMap() {
  const s = mapStats();
  $("#mapSum").innerHTML = `<b>${s.ranked.length}</b> จาก 77 จังหวัด · <b>${s.total}</b> งาน <span class="muted small">(${esc(mapRange())})</span>`;
  $$("#mapSvg path").forEach((p) => {
    const name = p.dataset.p, n = s.by[name]?.length || 0;
    p.style.fill = mapColor(n);
    p.classList.toggle("on", name === mapF.pick);
    p.firstElementChild.textContent = `${name}: ${n} งาน`;
  });
  const on = $("#mapSvg path.on");
  if (on) on.parentNode.appendChild(on); // ให้เส้นขอบจังหวัดที่เลือกอยู่บนสุด
  const list = s.by[mapF.pick] || [];
  $("#mapPick").hidden = !mapF.pick;
  $("#mapPick").innerHTML = mapF.pick ? `<h2>${esc(mapF.pick)} <span class="muted small">${list.length} งาน</span></h2>${list.map(mapJobRow).join("") || `<p class="muted">ยังไม่มีงานในช่วงที่เลือก</p>`}` : "";
  $("#mapRegions").innerHTML = s.regions.map((r) => `<tr><td>${r.name}</td><td>${r.hit}/${r.total}</td><td>${r.jobs}</td></tr>`).join("");
  $("#mapList").innerHTML = s.ranked.map((p) => `<button type="button" class="map-chip ${p === mapF.pick ? "on" : ""}" data-p="${esc(p)}"><i style="background:${mapColor(s.by[p].length)}"></i>${esc(p)} <b>${s.by[p].length}</b></button>`).join("") || `<p class="muted">ยังไม่มีงานในช่วงที่เลือก</p>`;
  $("#mapNone").hidden = !s.none.length;
  $("#mapNone summary").textContent = `ยังไม่ระบุจังหวัด ${s.none.length} งาน (ไม่ขึ้นบนแผนที่)`;
  $("#mapNoneList").innerHTML = s.none.map(mapJobRow).join("");
}

function mapImage() {
  const s = mapStats(), { MAP_W, MAP_H, MAP_PATHS } = mapData;
  const c = document.createElement("canvas"), W = 1240, H = 1754;
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const text = (t, x, y, size, color = "#0f1b2d", bold = false) => { g.font = `${bold ? 700 : 400} ${size}px Sarabun, sans-serif`; g.fillStyle = color; g.fillText(t, x, y); };
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  text("แผนที่งาน MTVSCHEM", 60, 90, 48, "#12315c", true);
  text(`${mapRange()}${mapF.type ? " · " + mapF.type : ""}${mapF.emp ? " · " + empName(mapF.emp) : ""}`, 60, 140, 28, "#5b6b80");
  text(`ไปแล้ว ${s.ranked.length} จาก 77 จังหวัด · ${s.total} งาน`, 60, 188, 32, "#0f1b2d", true);
  const k = Math.min(700 / MAP_W, 1440 / MAP_H);
  g.save(); g.translate(40, 230); g.scale(k, k);
  g.strokeStyle = "#fff"; g.lineWidth = 1;
  for (const [name, d] of Object.entries(MAP_PATHS)) { const p = new Path2D(d); g.fillStyle = mapColor(s.by[name]?.length || 0); g.fill(p); g.stroke(p); }
  g.restore();
  let y = 270;
  const x = 780;
  [[0, "#e3e8f0", "ยังไม่ได้ไป"], ...MAP_LEVELS].forEach(([, col, label]) => { g.fillStyle = col; g.fillRect(x, y - 22, 28, 28); text(label, x + 42, y, 24); y += 40; });
  y += 30; text("สรุปรายภาค", x, y, 30, "#12315c", true); y += 42;
  s.regions.forEach((r) => { text(r.name, x, y, 24, "#0f1b2d", true); y += 32; text(`${r.hit}/${r.total} จังหวัด · ${r.jobs} งาน`, x, y, 22, "#5b6b80"); y += 40; });
  y += 20; text("จังหวัดที่ไปบ่อย", x, y, 30, "#12315c", true); y += 42;
  s.ranked.slice(0, 12).forEach((p) => { text(`${p}  ${s.by[p].length}`, x, y, 24); y += 36; });
  text("ข้อมูลแผนที่ © OpenStreetMap contributors (ODbL) · geoBoundaries", 60, H - 30, 18, "#8793a5");
  return c;
}

async function viewMap() {
  if (!can.admin()) return denied();
  mapF.to ||= today();
  mapF.from ||= `${today().slice(0, 4)}-01-01`;
  if (!mapData) {
    view.innerHTML = `<div class="panel empty">กำลังโหลดแผนที่…</div>`;
    try { mapData = await import("./mapdata.js?v=3"); } catch (e) { view.innerHTML = `<div class="panel empty">โหลดแผนที่ไม่สำเร็จ <a href="#/jobs">กลับ</a></div>`; return; }
    if (location.hash !== "#/map") return;
  }
  const types = [...JOB_TYPES, ...LEGACY_JOB_TYPES].filter((t) => t.name !== "วันหยุด");
  view.innerHTML = `
    <div class="page-head"><h1>แผนที่งาน</h1><div class="actions"><a class="btn big" href="#/jobs">ข้อมูลรวม</a><button type="button" class="btn primary big" id="mapShare">แชร์เป็นรูป</button></div></div>
    <div class="panel map-filters">
      <label>ตั้งแต่<input type="date" id="mapFrom" value="${esc(mapF.from)}"></label>
      <label>ถึง<input type="date" id="mapTo" value="${esc(mapF.to)}"></label>
      <label>ประเภทงาน<select id="mapType"><option value="">ทุกประเภท</option>${types.map((t) => opt(t.name, t.name, mapF.type)).join("")}</select></label>
      <label>พนักงาน<select id="mapEmp"><option value="">ทุกคน</option>${state.employees.map((e) => opt(e.id, e.name, mapF.emp)).join("")}</select></label>
    </div>
    <p id="mapSum" class="map-sum"></p>
    <div class="map-cols">
      <div class="panel map-panel">
        <div class="map-zoom"><button type="button" class="btn" data-z="-1" aria-label="ย่อ">−</button><button type="button" class="btn" data-z="1" aria-label="ขยาย">+</button></div>
        <div class="map-scroll"><svg id="mapSvg" viewBox="0 0 ${mapData.MAP_W} ${mapData.MAP_H}" style="width:${mapWidth()}" role="img" aria-label="แผนที่ประเทศไทยแยกจังหวัด">${Object.entries(mapData.MAP_PATHS).map(([n, d]) => `<path data-p="${esc(n)}" d="${d}"><title></title></path>`).join("")}</svg></div>
        <div class="map-legend"><span><i style="background:#e3e8f0"></i>ยังไม่ได้ไป</span>${MAP_LEVELS.map(([, c, l]) => `<span><i style="background:${c}"></i>${l}</span>`).join("")}</div>
        <p class="muted map-credit">ข้อมูลแผนที่ © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL) · geoBoundaries</p>
      </div>
      <div>
        <div class="panel" id="mapPick" hidden></div>
        <div class="panel"><h2>สรุปรายภาค</h2><table class="map-table"><thead><tr><th>ภาค</th><th>จังหวัดที่ไป</th><th>งาน</th></tr></thead><tbody id="mapRegions"></tbody></table></div>
        <div class="panel"><h2>จังหวัดที่ไปแล้ว</h2><div id="mapList" class="map-list"></div></div>
        <details class="panel" id="mapNone"><summary></summary><div id="mapNoneList"></div></details>
      </div>
    </div>`;
  const update = () => {
    drawMap();
    if (!state.fullJobs && mapF.from < state.jobsCutoff) ensureFullJobs().then(() => { if ($("#mapSvg")) drawMap(); }).catch(() => toast("โหลดงานเก่าไม่สำเร็จ ตัวเลขช่วงนี้อาจไม่ครบ"));
  };
  const pick = (name) => {
    mapF.pick = mapF.pick === name ? "" : name;
    drawMap();
    if (mapF.pick) $("#mapPick").scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  [["#mapFrom", "from"], ["#mapTo", "to"], ["#mapType", "type"], ["#mapEmp", "emp"]].forEach(([sel, key]) => $(sel).addEventListener("change", (e) => {
    if (!e.target.value && (key === "from" || key === "to")) return;
    mapF[key] = e.target.value;
    if (mapF.from > mapF.to) { // เลือกวันกลับกัน: ให้อีกฝั่งตามวันที่เพิ่งเลือก
      mapF[key === "from" ? "to" : "from"] = e.target.value;
      $("#mapFrom").value = mapF.from; $("#mapTo").value = mapF.to;
    }
    update();
  }));
  $("#mapSvg").addEventListener("click", (e) => { if (e.target.dataset.p) pick(e.target.dataset.p); });
  $("#mapList").addEventListener("click", (e) => { const b = e.target.closest("[data-p]"); if (b) pick(b.dataset.p); });
  $$(".map-zoom [data-z]").forEach((b) => b.addEventListener("click", () => {
    mapF.zoom = Math.min(4, Math.max(1, mapF.zoom + +b.dataset.z));
    $("#mapSvg").style.width = mapWidth();
  }));
  $("#mapShare").addEventListener("click", async () => {
    await document.fonts.load("700 30px Sarabun", "ก").catch(() => {});
    const blob = pngBlob(mapImage()), name = `แผนที่งาน_${mapF.from}_${mapF.to}.png`, file = new File([blob], name, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: "แผนที่งาน" }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
  update();
}

function viewExport() {
  if (!can.edit()) return denied();
  const years = state.jobs.map((j) => +j.startDate.slice(0, 4)), thisY = new Date().getFullYear();
  const y0 = Math.min(thisY, ...years), y9 = Math.max(thisY, ...years);
  const yopt = (sel) => Array.from({ length: y9 - y0 + 1 }, (_, i) => y9 - i).map((y) => opt(y, `พ.ศ. ${y + 543}`, sel)).join("");
  const types = [...JOB_TYPES, ...LEGACY_JOB_TYPES];
  view.innerHTML = `
    <a class="back no-print" href="#/jobs">← กลับ</a>
    <div class="page-head no-print"><h1>รายงานงาน (PDF / Excel)</h1></div>
    <section class="panel rpt-filters no-print">
      <div class="rpt-grid">
        <label>ประเภทงาน<select id="rxType"><option value="">ทุกประเภทงาน</option>${types.map((t) => opt(t.name, t.name, rx.type)).join("")}<option value="__none" ${rx.type === "__none" ? "selected" : ""}>ไม่ระบุประเภท</option></select></label>
        <label>ช่วงเวลา<select id="rxMode"><option value="all" ${rx.mode === "all" ? "selected" : ""}>ทั้งหมด</option><option value="month" ${rx.mode === "month" ? "selected" : ""}>เลือกเป็นเดือน</option><option value="year" ${rx.mode === "year" ? "selected" : ""}>เลือกเป็นปี</option></select></label>
        <label class="rx-m" ${rx.mode === "month" ? "" : "hidden"}>ตั้งแต่เดือน<input type="month" id="rxM1" value="${esc(rx.m1)}"></label>
        <label class="rx-m" ${rx.mode === "month" ? "" : "hidden"}>ถึงเดือน<input type="month" id="rxM2" value="${esc(rx.m2)}"></label>
        <label class="rx-y" ${rx.mode === "year" ? "" : "hidden"}>ตั้งแต่ปี<select id="rxY1">${yopt(rx.y1)}</select></label>
        <label class="rx-y" ${rx.mode === "year" ? "" : "hidden"}>ถึงปี<select id="rxY2">${yopt(rx.y2)}</select></label>
        <label>สถานะงาน<select id="rxStatus"><option value="">ทุกสถานะ</option>${Object.entries(STATUSES).map(([k, s]) => opt(k, statusText(s), rx.status)).join("")}</select></label>
        <label>พนักงาน<select id="rxEmp"><option value="">ทุกคน</option>${[...state.employees].sort((a, b) => a.name.localeCompare(b.name, "th")).map((e) => opt(e.id, e.name, rx.emp)).join("")}</select></label>
      </div>
      <div class="rpt-quick"><span class="muted small">เลือกด่วน:</span><button type="button" class="btn sm" data-q="month">เดือนนี้</button><button type="button" class="btn sm" data-q="year">ปีนี้</button><button type="button" class="btn sm" data-q="all">ทั้งหมด</button></div>
      <div class="rpt-actions">
        <button type="button" class="btn big primary" id="rxXlsx">${ICON.sheet}ดาวน์โหลด Excel</button>
        <button type="button" class="btn big" id="rxPdf">${ICON.pdf}บันทึกเป็น PDF</button>
      </div>
      <p class="muted small" id="rxHint">กด "บันทึกเป็น PDF" แล้วเลือกปลายทางเป็น "บันทึกเป็น PDF" (Save as PDF) ในหน้าต่างพิมพ์ — ระบบตั้งกระดาษ A4 แนวนอนให้แล้ว · รายงานนี้รวมทุกประเภทงาน แม้ประเภทที่ซ่อนจากข้อมูลรวม</p>
    </section>
    <div id="rxOut"></div>`;
  const draw = () => { $("#rxOut").innerHTML = rxDoc(rxJobs(), RX_PREVIEW); };
  // พิมพ์/บันทึก PDF ต้องได้ครบทุกแถว
  window.onbeforeprint = () => { if ($("#rxOut")) $("#rxOut").innerHTML = rxDoc(rxJobs()); };
  window.onafterprint = () => { if ($("#rxOut")) draw(); };
  const sync = () => {
    $$(".rx-m").forEach((e) => (e.hidden = rx.mode !== "month")); $$(".rx-y").forEach((e) => (e.hidden = rx.mode !== "year"));
    $("#rxMode").value = rx.mode; $("#rxM1").value = rx.m1; $("#rxM2").value = rx.m2; $("#rxY1").value = rx.y1; $("#rxY2").value = rx.y2;
  };
  const nowM = isoOf(new Date()).slice(0, 7);
  const setMode = (mode) => {
    rx.mode = mode;
    if (mode === "month" && !rx.m1) rx.m1 = rx.m2 = nowM;
    if (mode === "year" && !rx.y1) rx.y1 = rx.y2 = String(thisY);
    sync(); draw();
  };
  if (rx.mode === "month" && !rx.m1) rx.m1 = rx.m2 = nowM;
  if (rx.mode === "year" && !rx.y1) rx.y1 = rx.y2 = String(thisY);
  sync();
  $("#rxType").onchange = (e) => { rx.type = e.target.value; draw(); };
  $("#rxMode").onchange = (e) => setMode(e.target.value);
  $("#rxM1").onchange = (e) => { rx.m1 = e.target.value; draw(); };
  $("#rxM2").onchange = (e) => { rx.m2 = e.target.value; draw(); };
  $("#rxY1").onchange = (e) => { rx.y1 = e.target.value; draw(); };
  $("#rxY2").onchange = (e) => { rx.y2 = e.target.value; draw(); };
  $("#rxStatus").onchange = (e) => { rx.status = e.target.value; draw(); };
  $("#rxEmp").onchange = (e) => { rx.emp = e.target.value; draw(); };
  $$("[data-q]").forEach((b) => (b.onclick = () => { if (b.dataset.q === "month") { rx.m1 = rx.m2 = nowM; } if (b.dataset.q === "year") { rx.y1 = rx.y2 = String(thisY); } setMode(b.dataset.q === "all" ? "all" : b.dataset.q); }));
  $("#rxPdf").onclick = () => {
    $("#rxOut").innerHTML = rxDoc(rxJobs());
    const old = document.title; document.title = `รายงานงาน_${isoOf(new Date())}`;
    const back = () => { document.title = old; window.removeEventListener("afterprint", back); };
    window.addEventListener("afterprint", back); setTimeout(back, 60000);
    window.print();
  };
  $("#rxXlsx").onclick = (e) => busy(e.currentTarget, async () => {
    const wb = await rxWorkbook(rxJobs());
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = `รายงานงาน_${isoOf(new Date())}.xlsx`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast("ดาวน์โหลดไฟล์ Excel แล้ว");
  }, { wait: "กำลังสร้างไฟล์…", fail: "สร้างไฟล์ไม่สำเร็จ" });
  draw();
}
async function rxWorkbook(list) {
  await loadLib("excel");
  const rows = rxRows(list), sum = rxSummary(rows), totalDays = rows.reduce((s, r) => s + r.days, 0);
  const wb = new window.ExcelJS.Workbook();
  wb.creator = state.user.name; wb.created = new Date(); wb.title = RPT_TITLE;
  const NAVY = "FF1F3A5F", PALE = "FFF1F5FB", font = (o = {}) => ({ name: "Tahoma", size: 10, ...o });
  const thin = { style: "thin", color: { argb: "FF9AA7BC" } }, box = { top: thin, left: thin, bottom: thin, right: thin };
  const ws = wb.addWorksheet("รายงานงาน", { views: [{ state: "frozen", ySplit: 9 }] });
  const widths = [8, 27, 10, 24, 36, 26, 17, 18, 42, 13, 54];
  ws.columns = widths.map((w) => ({ width: w }));
  const last = widths.length;
  const banner = (r, text, o) => { ws.mergeCells(r, 1, r, last); const c = ws.getCell(r, 1); c.value = text; c.font = font(o.font); c.alignment = { horizontal: o.align || "left", vertical: "middle" }; if (o.h) ws.getRow(r).height = o.h; };
  banner(1, RPT_ORG, { font: { size: 13, bold: true, color: { argb: NAVY } }, align: "center", h: 22 });
  banner(2, RPT_TITLE, { font: { size: 17, bold: true, color: { argb: NAVY } }, align: "center", h: 30 });
  const crit = rxCrit();
  banner(3, `ประเภทงาน: ${crit[0][1]}     ช่วงเวลา: ${crit[1][1]}`, { font: { size: 10.5 }, h: 18 });
  banner(4, `สถานะงาน: ${crit[2][1]}     พนักงาน: ${crit[3][1]}`, { font: { size: 10.5 }, h: 18 });
  banner(5, `จำนวนงานทั้งสิ้น ${rows.length} งาน (รวม ${totalDays} วันทำงาน · ค้างคืนรวม ${rows.reduce((s, r) => s + r.nights, 0)} คืน)`, { font: { size: 10.5, bold: true }, h: 18 });
  banner(6, `ออกรายงานเมื่อ ${rxStamp()}  ·  ผู้ออกรายงาน: ${state.user.name}`, { font: { size: 9, color: { argb: "FF5B6678" } }, h: 16 });
  for (let c = 1; c <= last; c++) ws.getCell(7, c).border = { top: { style: "medium", color: { argb: NAVY } } };
  ws.getRow(8).height = 6;
  const hr = ws.getRow(9); hr.height = 26;
  RX_COLS.forEach(([, t], i) => { const c = hr.getCell(i + 1); c.value = t; c.font = font({ bold: true, color: { argb: "FFFFFFFF" } }); c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } }; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; c.border = box; });
  rows.forEach((r, ri) => {
    const row = ws.getRow(10 + ri);
    RX_COLS.forEach(([k], i) => {
      const c = row.getCell(i + 1); c.value = r[k]; c.font = font(); c.border = box;
      c.alignment = { vertical: "top", wrapText: true, horizontal: k === "no" || k === "days" || k === "status" ? "center" : "left" };
      if (ri % 2) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: PALE } };
    });
  });
  const endRow = 9 + rows.length;
  if (rows.length) ws.autoFilter = { from: { row: 9, column: 1 }, to: { row: endRow, column: last } };
  const tr = ws.getRow(endRow + 1);
  ws.mergeCells(endRow + 1, 1, endRow + 1, 2);
  tr.getCell(1).value = "รวมทั้งสิ้น"; tr.getCell(3).value = totalDays; tr.getCell(4).value = `ค้างคืนรวม ${rows.reduce((s, r) => s + r.nights, 0)} คืน`; tr.getCell(5).value = `${rows.length} งาน`;
  for (let c = 1; c <= last; c++) { const x = tr.getCell(c); x.font = font({ bold: true }); x.border = box; x.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCE6F5" } }; x.alignment = { horizontal: c === 1 || c === 3 ? "center" : "left", vertical: "middle" }; }
  ws.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.7, header: 0.3, footer: 0.3 }, printTitlesRow: "9:9" };
  ws.headerFooter = { oddFooter: `&L${RPT_ORG}&Cหน้า &P / &N&R&D` };
  // ชีตสรุปตามประเภท
  const s2 = wb.addWorksheet("สรุปตามประเภทงาน");
  s2.columns = [{ width: 8 }, { width: 44 }, { width: 16 }, { width: 18 }];
  s2.mergeCells("A1:D1"); s2.getCell("A1").value = RPT_ORG; s2.getCell("A1").font = font({ size: 13, bold: true, color: { argb: NAVY } }); s2.getCell("A1").alignment = { horizontal: "center" };
  s2.mergeCells("A2:D2"); s2.getCell("A2").value = "สรุปจำนวนงานตามประเภทงาน"; s2.getCell("A2").font = font({ size: 15, bold: true, color: { argb: NAVY } }); s2.getCell("A2").alignment = { horizontal: "center" };
  s2.mergeCells("A3:D3"); s2.getCell("A3").value = `ช่วงเวลา: ${crit[1][1]}`; s2.getCell("A3").font = font({ size: 10.5 }); s2.getCell("A3").alignment = { horizontal: "center" };
  ["ลำดับ", "ประเภทงาน", "จำนวนงาน", "รวมจำนวนวัน"].forEach((t, i) => { const c = s2.getCell(5, i + 1); c.value = t; c.font = font({ bold: true, color: { argb: "FFFFFFFF" } }); c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } }; c.alignment = { horizontal: "center", vertical: "middle" }; c.border = box; });
  sum.forEach((s, i) => [i + 1, s.type, s.n, s.days].forEach((v, k) => { const c = s2.getCell(6 + i, k + 1); c.value = v; c.font = font(); c.border = box; c.alignment = { horizontal: k === 1 ? "left" : "center" }; }));
  const sr = 6 + sum.length;
  ["", "รวมทั้งสิ้น", rows.length, totalDays].forEach((v, k) => { const c = s2.getCell(sr, k + 1); c.value = v; c.font = font({ bold: true }); c.border = box; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCE6F5" } }; c.alignment = { horizontal: k === 1 ? "left" : "center" }; });
  s2.pageSetup = { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return wb;
}

/* ================================================================ 2) แผนงาน (ปฏิทิน) */
function viewCalendar() {
  view.innerHTML = `
    <div class="page-head"><h1>แผนงาน</h1>${can.edit() ? `<a class="btn primary" href="#/job/new">+ เพิ่มงาน</a>` : ""}</div>
    <div class="legend">${JOB_TYPES.map((t) => `<span><i style="background:${eventInk(t.color).bg}"></i>${esc(t.name)}</span>`).join("")}</div>
    <div id="teamBox"></div>
    <div class="panel cal-panel"><div id="cal"></div></div>`;
  drawTeamBox();
  const el = $("#cal");
  if (!fcReady) {
    el.innerHTML = `<div class="empty">กำลังโหลดปฏิทิน…</div>`;
    needCalendar().then(() => { if (el.isConnected) { el.innerHTML = ""; drawCalendar(el); } })
      .catch(() => { if (!el.isConnected) return; el.innerHTML = `<div class="empty"><p>โหลดปฏิทินไม่ได้ (ตรวจสอบอินเทอร์เน็ต)</p><button type="button" class="btn primary">ลองใหม่</button></div>`; $("button", el).onclick = () => route({ keep: true }); });
    return;
  }
  drawCalendar(el);
}
// สีแถบงานบนปฏิทิน: สีอ่อนมากใช้ตัวหนังสือเข้ม · สีกลาง ๆ ทำให้เข้มขึ้นจนตัวหนังสือขาวอ่านออก (4.5:1)
const inkCache = {};
function eventInk(hex) {
  if (inkCache[hex]) return inkCache[hex];
  let rgb = /^#[0-9a-f]{6}$/i.test(hex) ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : [71, 85, 105];
  const lum = (c) => c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  if (lum(rgb) > 0.45) return (inkCache[hex] = { bg: hex, fg: "#111827" });
  while (1.05 / (lum(rgb) + 0.05) < 4.6) rgb = rgb.map((v) => Math.floor(v * 0.96));
  return (inkCache[hex] = { bg: `rgb(${rgb.join(",")})`, fg: "#ffffff" });
}
const eventColors = (type) => { const { bg, fg } = eventInk(typeColor(type)); return { backgroundColor: bg, borderColor: bg, textColor: fg }; };
// ไอคอนลูกศรของ FullCalendar เป็นภาพประกอบ (ปุ่มมีชื่ออยู่แล้ว)
const hideFcIcons = (root) => $$(".fc-icon", root).forEach((i) => { i.removeAttribute("role"); i.setAttribute("aria-hidden", "true"); });
function drawCalendar(el) {
  const mobile = innerWidth < 700;
  calendar = new FullCalendar.Calendar(el, {
    initialView: "dayGridMonth",
    initialDate: calDate || undefined,
    // เลื่อนดูเดือนที่เก่ากว่า 1 ปี → โหลดงานเก่าเพิ่มแล้ววาดใหม่
    datesSet: (info) => { if (!state.fullJobs && info.startStr.slice(0, 10) < state.jobsCutoff) ensureFullJobs().then(scheduleRefresh).catch(() => {}); },
    locale: "th",
    firstDay: 0,
    height: "auto",
    dayMaxEvents: mobile ? 4 : 5, moreLinkClick: "popover", moreLinkText: (n) => `อีก +${n} รายการ`,
    headerToolbar: mobile ? { left: "title", right: "dayGridMonth,listMonth prev,next" } : { left: "prev,next today", center: "title", right: "dayGridMonth,listMonth" },
    dayHeaderFormat: { weekday: "short" },
    buttonText: { today: "วันนี้", month: "เดือน", list: "รายการ" },
    events: state.jobs.flatMap((j) => {
      const prefix = j.status === "cancelled" ? "[ยกเลิก] " : j.status === "postponed" ? "[เลื่อน] " : "";
      return jobEvents(j, {
        id: j.id, title: prefix + tTitle(j), allDay: true,
        ...eventColors(j.jobType), classNames: ["ev-" + (j.status || "planned")],
      });
    }),
    eventClick: (info) => { info.jsEvent.preventDefault(); location.hash = "#/job/" + info.event.id; },
  });
  calendar.render(); hideFcIcons(el);
}

/* ================================================================ งาน: รายละเอียด */
function viewJobDetail(id) {
  const j = findJob(id);
  if (!j) return notFound();
  const emps = (j.employeeIds || []).map((eid) => (can.edit() ? `<a class="person" href="#/employee/${esc(eid)}">${esc(empName(eid))}</a>` : `<span class="person">${esc(empName(eid))}</span>`) + spanNote(j, eid)).join("");
  const hasGps = j.gpsLat != null && j.gpsLng != null;
  view.innerHTML = `
    <a class="back" href="#/jobs">← กลับ</a>
    <div class="page-head">
      <div><h1>${esc(tTitle(j))}</h1><div class="sub">${statusBadge(j.status)}${docBadge(j)}${typeChip(j.jobType)}</div></div>
      <div class="actions">
        ${can.edit() || j.schedule?.length ? `<a class="btn big" href="#/job/${esc(id)}/schedule">${ICON.sheet}ตารางแผนงาน</a>` : ""}
        ${can.edit() ? `<a class="btn big share-line" href="${esc(lineShareUrl(j))}" target="_blank" rel="noopener" title="เปิด LINE แล้วเลือกคนหรือกลุ่มที่จะส่ง">${ICON.share}แชร์ไป LINE</a>` : ""}
        ${can.admin() ? `<button class="btn big copy" id="copyJob" title="คัดลอกรายละเอียดงาน เพื่อวางใน LINE">${ICON.copy}คัดลอกไปวางใน LINE</button>` : ""}
        ${can.report(j) ? `<a class="btn primary" href="#/job/${esc(id)}/report">บันทึก Report</a>` : ""}
        ${can.edit() ? `<a class="btn big" href="#/job/${esc(id)}/edit">${ICON.edit}แก้ไข</a><button class="btn" id="trBtn" title="แบ่งพนักงานไปทำงานอื่นระหว่างงานนี้">โอนคนไปงานอื่น</button>` : ""}${can.admin() ? `<button class="btn" id="auditBtn" title="ใครสร้าง/แก้ไขงานนี้อะไรบ้าง">ประวัติการแก้ไข</button>` : ""}${can.edit() ? `<button class="btn" id="dupJob" title="สร้างงานใหม่จากงานนี้">ทำซ้ำ</button><button class="btn big danger" id="delJob">${ICON.trash}ลบ</button>` : ""}
      </div>
    </div>
    <section class="panel">
      <h2>แผนงาน</h2>
      <dl class="grid-dl">
        <div><dt>วันที่ไปทำงาน</dt><dd>${fmtDate(j.startDate)}</dd></div>
        <div><dt>วันที่กลับ</dt><dd>${fmtDate(j.endDate)} <span class="muted small">(${j.workDates?.length ? "เข้างาน " : ""}${jobDates(j).length} วัน)</span></dd></div>
        ${j.workDates?.length ? `<div><dt>วันที่เข้างาน</dt><dd>${esc(datesLabel(j))}</dd></div>` : ""}
        <div><dt>การเดินทาง</dt><dd>${esc(tripInfo(j).label)}</dd></div>
        <div><dt>เวลานัดออกเดินทาง</dt><dd>${j.departTime ? esc(j.departTime) + " น." : "-"}</dd></div>
        <div><dt>จังหวัด</dt><dd>${esc(j.province) || "-"}</dd></div>
        <div><dt>เลขที่เอกสาร</dt><dd>${esc(j.docNo) || "-"}</dd></div>
        ${j.leadName ? `<div><dt>หัวหน้างานจัดทีม</dt><dd>${esc(j.leadName)}${waitingTeam(j) ? ` <span class="muted small">(รอเลือกพนักงาน)</span>` : ""}${waitingTeam(j) && can.admin() ? ` <button type="button" class="btn sm" id="reNotify">แจ้งเตือนอีกครั้ง</button>` : ""}</dd></div>` : ""}
        <div><dt>จำนวนพนักงาน</dt><dd>${esc(j.headcount ?? (j.employeeIds || []).length)} คน</dd></div>
      </dl>
      ${j.statusReason ? `<div class="alert ${j.status === "cancelled" ? "bad" : ""}"><b>เหตุผล${STATUSES[j.status]?.label || ""}:</b> ${esc(j.statusReason)}</div>` : ""}
      <h3>รายละเอียดงาน</h3><p class="pre">${esc(j.detail) || "-"}</p>
      ${planDays(j).length ? `<h3>แผนงานรายวัน</h3>${teamLines(j).map((x) => `<div class="small">👥 ${esc(x.text)}</div>`).join("")}${j.scheduleNote ? `<div class="small pre">📝 หมายเหตุ : ${esc(j.scheduleNote)}</div>` : ""}${dayList(planDays(j), true)}` : ""}
      <h3>รายชื่อพนักงาน</h3><div class="people">${emps || '<span class="muted">ยังไม่ได้เลือกพนักงาน</span>'}</div>
    </section>
    <section class="panel" ${can.edit() ? "" : "hidden"}>
      <h2>Report หลังจบงาน</h2>
      ${j.reportedAt ? `
        <dl class="grid-dl">
          <div><dt>สรุปจำนวนวันที่ทำงาน</dt><dd>${esc(j.actualDays ?? "-")} วัน</dd></div>
          <div><dt>สรุปจำนวนคน</dt><dd>${esc(j.actualHeadcount ?? "-")} คน</dd></div>
          <div><dt>เวลาเริ่มงาน</dt><dd>${esc(fmtDateTime(j.workStart))}</dd></div>
          <div><dt>เวลาจบงาน</dt><dd>${esc(fmtDateTime(j.workEnd))}</dd></div>
          ${can.edit() ? `<div><dt>ต้นทุนงานที่ประเมินไว้</dt><dd id="costVal">…</dd></div>` : ""}
          <div><dt>บันทึกโดย</dt><dd>${esc(j.reportedBy) || "-"}<br><span class="muted small">${fmtStamp(j.reportedAt)}</span></dd></div>
        </dl>
        ${planDays(j, j.dayReport || []).length ? `<h3>บันทึกงานรายวัน <span class="muted small">(${j.dayReportSrc === "plan" ? "อ้างอิงจากแผนก่อนไปทำงาน" : "ลงบันทึกเอง"})</span></h3>${dayList(planDays(j, j.dayReport))}` : ""}
        <h3>ปัญหาที่พบ / บันทึกช่วยจำ</h3><p class="pre">${esc(j.issues) || "-"}</p>`
        : `<p class="muted">ยังไม่ได้บันทึก Report</p>`}
      ${(() => {
        const wc = j.washCounts || {}, ks = washKeys(wc).filter((k) => Number(wc[k]) > 0);
        if (!ks.length) return "";
        const unitUse = (u) => { const ch = (u.chems || []).filter((c) => c.name && Number(c.l) > 0); return [u.water > 0 ? `น้ำ ${fmtNum(u.water)} ลิตร` : "", ...ch.map((c) => `${esc(c.name)} ${fmtNum(c.l)} ลิตร`)].filter(Boolean).join(" · "); };
        let water = 0; const tot = {};
        const rows = ks.map((k) => {
          const us = washUnits(j, k).slice(0, Number(wc[k]));
          const body = us.map((u, ui) => {
            water += Number(u.water) || 0; (u.chems || []).forEach((c) => { if (c.name && Number(c.l) > 0) tot[c.name] = (tot[c.name] || 0) + Number(c.l); });
            const use = unitUse(u), ph = u.photos || [];
            if (!use && !u.note && !ph.length) return "";
            return `<div class="wu-unit"><b>${esc(k)} ${u.name ? esc(u.name) : us.length > 1 ? "ตัวที่ " + (ui + 1) : ""}</b>${use ? `<div class="muted small">${use}</div>` : ""}${u.note ? `<div class="small pre" style="margin-top:.2rem">📝 ${esc(u.note)}</div>` : ""}${ph.length ? `<div class="ph-grid wu-ph">${ph.map((x, pi) => `<figure class="ph-fig"><button type="button" class="ph-img" data-wopen="${pi}" data-wk="${esc(k)}" data-wu="${ui}"><img loading="lazy" referrerpolicy="no-referrer" src="${esc(driveThumb(x.id, 300))}" alt=""></button>${x.cap ? `<figcaption>${esc(x.cap)}</figcaption>` : ""}</figure>`).join("")}</div>` : ""}</div>`;
          }).join("");
          return `<div><dt>${esc(k)}</dt><dd>${Number(wc[k])} ตัว${body}</dd></div>`;
        }).join("");
        const sum = [water > 0 ? `น้ำรวม ${fmtNum(water)} ลิตร` : "", ...Object.entries(tot).map(([n, l]) => `${esc(n)} รวม ${fmtNum(l)} ลิตร`)].filter(Boolean).join(" · ");
        return `<h3>สรุปอุปกรณ์ที่ล้าง <span class="muted">(รวม ${ks.reduce((n, k) => n + Number(wc[k]), 0)} ตัว)</span></h3><dl class="grid-dl">${rows}</dl>${sum ? `<p class="small"><b>รวมทั้งงาน:</b> ${sum}</p>` : ""}`;
      })()}
      ${photoGallery(j)}
      ${hasGps ? `<h3>พิกัด GPS <a class="small" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${esc(j.gpsLat)},${esc(j.gpsLng)}">เปิดใน Google Maps ↗</a></h3><div id="map" class="map"></div>` : ""}
    </section>`;
  if (!can.edit()) $$("section.panel[hidden]", view).forEach((s) => s.remove());   // ไม่ใส่ข้อมูล Report ไว้ในหน้าของช่าง
  if (hasGps && $("#map")) showMap($("#map"), j.gpsLat, j.gpsLng, j.title);
  if ($("#costVal")) { const cv = $("#costVal"); getCost(j).then((v) => (cv.textContent = money(v))).catch(() => (cv.textContent = "โหลดไม่ได้ (ไม่มีสัญญาณ)")); }
  bindGallery(j);
  bindTransferPanel(j);
  $("#trBtn")?.addEventListener("click", () => openTransfer(j));
  $("#auditBtn")?.addEventListener("click", () => openAuditModal(j));
  $("#delJob")?.addEventListener("click", async (e) => { if (await deleteJob(j, e.currentTarget)) location.hash = "#/jobs"; });
  $("#dupJob")?.addEventListener("click", () => { dupSource = j; location.hash = "#/job/new"; });
  $("#copyJob")?.addEventListener("click", () => copyJobText(j));
  $("#reNotify")?.addEventListener("click", (e) => busy(e.currentTarget, () => notifyLead(id)));
}
// ลบงาน (หน้าต่างยืนยันสีแดง) — คืน true ถ้าลบแล้ว
async function deleteJob(j, btn) {
  if (!(await confirmBox(`“${j.title}”\n${fmtRange(j.startDate, j.endDate)}`, "ลบงานนี้", { danger: true, title: "ยืนยันที่จะลบงานนี้?" }))) return false;
  const ok = await busy(btn, async () => {
    await api.remove("jobs", j.id);
    if (state.privOk) api.remove("jobCosts", j.id).catch((e) => console.warn("jobCosts", e));
    audit("delete", j.id, j.title, [{ f: "startDate", a: fmtRange(j.startDate, j.endDate), b: "ลบแล้ว" }]);
    state.jobs = state.jobs.filter((x) => x.id !== j.id);
    return true;
  }, { fail: "ลบไม่สำเร็จ" });
  if (ok) savedToast("ลบงานแล้ว");
  return !!ok;
}
// ลิงก์แชร์ของ LINE: เปิดแอปให้เลือกเพื่อน/กลุ่ม พร้อมข้อความประกาศงาน (ใช้บนมือถือ · LINE บนคอมไม่รองรับ)
const lineShareUrl = (j) => "https://line.me/R/share?text=" + encodeURIComponent(jobLineText(j));
// คัดลอกข้อความประกาศงานเพื่อวางใน LINE
async function copyJobText(j) {
  const text = jobLineText(j);
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { /* ใช้วิธีสำรองด้านล่าง */ }
  if (!ok) {   // เบราว์เซอร์ที่ไม่อนุญาต clipboard API (เช่น ไม่ใช่ https)
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
    document.body.appendChild(ta); ta.focus(); ta.select();
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
  }
  if (ok) toast("คัดลอกแล้ว เปิด LINE แล้วกดวางได้เลย");
  else { const c = openModal(`<h2>คัดลอกข้อความ</h2><textarea rows="10" readonly style="width:100%">${esc(text)}</textarea><div class="form-actions" style="margin-top:.8rem"><button type="button" class="btn primary" data-x>ปิด</button></div>`); $("textarea", c).select(); $("[data-x]", c).onclick = closeModal; }
}
// ถ้างานมีตารางแผนงานแล้ว ตารางคือข้อมูลหลัก แผนรายวันสร้างจากตารางเสมอ (กรอกที่เดียว ไม่ซ้ำซ้อน)
function planFromSchedule(rows, dates) {
  const out = dates.slice(0, 31).map((_, d) => rows.filter((r) => r.t && r.s <= d * 2 + 1 && r.e >= d * 2).map((r) => {
    const first = d === Math.floor(r.s / 2), last = d === Math.floor(r.e / 2);
    const a = first ? r.ts || "" : "", b = last ? r.te || "" : "";
    const when = a && b ? `${a}–${b} น. ` : a ? `${first && last ? "" : "ตั้งแต่ "}${a} น. ` : b ? `ถึง ${b} น. ` : "";
    return when + (r.team ? `[ทีม ${r.team}] ` : "") + r.t + (r.note ? ` (${r.note})` : "");
  }).join("\n"));
  return out.some((t) => t) ? out : [];
}
const jobPlan = (j) => (j.schedule?.length ? planFromSchedule(j.schedule, jobDates(j)) : j.dayPlan || []);
// แบ่งทีมในงานเดียวกัน: scheduleTeams = { A: [รหัสพนักงาน], ... } และขั้นตอนระบุ team = "A"|"B"|"C" ("" = ทุกคน)
const SCH_TEAMS = ["A", "B", "C"];
const teamMembers = (j, k, teams = j.scheduleTeams) => (teams?.[k] || []).filter((eid) => (j.employeeIds || []).includes(eid) && findEmp(eid)).map((eid) => shortName(empName(eid)));
function teamLines(j, rows = j.schedule, teams = j.scheduleTeams) {
  const out = SCH_TEAMS.filter((k) => (rows || []).some((r) => r.team === k)).map((k) => ({ k, text: `ทีม ${k} : ${teamMembers(j, k, teams).join(", ") || "ยังไม่ระบุชื่อ"}` }));
  // มีการแบ่งทีมและมีขั้นที่ทำร่วมกัน → บอกด้วยว่า "ทุกคน" คือใคร
  if (out.length && rows.some((r) => !r.team && r.k !== "travel")) {
    const all = (j.employeeIds || []).filter((eid) => findEmp(eid)).map((eid) => shortName(empName(eid)));
    out.unshift({ k: "", text: `ทุกคน : ${all.join(", ") || "ยังไม่ระบุชื่อ"}` });
  }
  return out;
}
// แผนงานรายวัน: dayPlan[i] = งานของวันที่ i+1 นับจากวันไป (เลื่อนวันแล้วแผนตามไปด้วย)
function planDays(j, plan = jobPlan(j)) {
  if (!j.startDate || !plan.some((t) => t)) return [];
  return jobDates(j).slice(0, 31).map((date, i) => ({ date, text: plan[i] || "" }));
}
const dayList = (days, markNow) => `<ol class="day-plan">${days.map((d, i) => `<li class="${markNow && d.date === today() ? "now" : ""}"><b>วันที่ ${i + 1} · ${dowDate(d.date)}</b><p class="pre">${esc(d.text) || "-"}</p></li>`).join("")}</ol>`;
// ข้อความสรุปงานสำหรับวางใน LINE (รูปแบบประกาศงานของทีม)
function jobLineText(j) {
  const dmy = (iso) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };
  const names = (j.employeeIds || []).map((eid) => empName(eid)).filter(Boolean);
  const detail = (j.detail || "").trim().split("\n").map((l) => "   " + l.trim()).join("\n");
  const sep = "_________________________________";
  return [
    "📣ประกาศงาน",
    `🔸วันที่ไป : ${dmy(j.startDate)}`,
    `🔹วันที่เสร็จ : ${dmy(j.endDate || j.startDate)}`,
    ...(j.workDates?.length ? [`🗓วันที่เข้างาน : ${datesLabel(j)} (${jobDates(j).length} วัน)`] : []),
    `🕒เวลานัดหมาย : ${j.departTime || ""}`,
    `🚗รูปแบบการเดินทาง : ${tripInfo(j).label}`,
    sep,
    `🏭มีงานที่ : ${j.title}`,
    `📄หมายเลขงาน : ${(j.docNo || "").trim()}`,
    "📄รายละเอียดงาน",
    detail,
    ...(planDays(j).length ? ["🗓แผนงานรายวัน", ...teamLines(j).map((x) => "👥" + x.text), ...(j.scheduleNote ? ["📝หมายเหตุ : " + j.scheduleNote] : []), ...planDays(j).filter((d) => d.text).map((d) => `▫️${dmy(d.date)}\n${d.text.split("\n").map((l) => "   " + l.trim()).join("\n")}`)] : []),
    sep,
    `👷จำนวนพนักงาน : ${names.length || j.headcount || 0}`,
    "รายชื่อผู้ที่ไปปฏิบัติงาน ",
    ...names,
    "",
    "🙏แจ้งให้ทราบโดยทั่วกัน",
  ].join("\n");
}
/* ================================================================ 3) กรอกแผนงาน (สร้าง/แก้ไข) — ออกแบบให้ใช้บนมือถือ */
let dupSource = null;
const shortName = (n) => String(n || "").replace(/^(นางสาว|นาย|นาง)\s*/, "");
const TH_DOW = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const dowDate = (iso) => `${TH_DOW[parseIso(iso).getDay()]} ${fmtDate(iso)}`;

// ลูกค้า/ชื่องานที่เคยใช้ เรียงจากล่าสุด (ไม่รวมวันหยุด)
function recentJobsByTitle(excludeId) {
  const seen = new Map();
  [...state.jobs]
    .filter((j) => j.id !== excludeId && j.jobType !== "วันหยุด")
    .sort((a, b) => b.startDate.localeCompare(a.startDate))
    .forEach((j) => { if (!seen.has(j.title)) seen.set(j.title, j); });
  return [...seen.values()];
}

// หน้าต่างเลือกวันที่ (ปฏิทินของระบบ แสดงแผนงานปัจจุบันประกอบ): จิ้มวันที่ครั้งเดียวก็ใช้ค่านั้นทันที ไม่ต้องกดตกลง
//   mode "start"  = เลือกวันที่ไป (วันที่กลับคงเดิมถ้ายังไม่ก่อนวันไป ไม่งั้นเท่ากับวันไป)
//   mode "end"    = เลือกวันที่กลับ (เลือกได้ตั้งแต่วันที่ไปเป็นต้นไป)
//   mode "single" = เลือกวันเดียว (ใช้ในหน้าต่างอื่น เช่น โอนคน) — กำหนดช่วงที่เลือกได้ด้วย min / max
// onPick(s, e) ถูกเรียกหลังปิดหน้าต่าง · onCancel ถูกเรียกเมื่อกดยกเลิก (ให้หน้าต่างที่เปิดมาแสดงกลับ)
function openDatePicker({ mode = "start", start, end, min, max, title, excludeId, onPick, onCancel }) {
  if (!fcReady) { const again = arguments[0]; return void needCalendar().then(() => openDatePicker(again)).catch(() => { toast("โหลดปฏิทินไม่ได้ (ตรวจสอบอินเทอร์เน็ต)", "error"); if (onCancel) onCancel(); }); }
  const sel = { s: start || "", e: end || start || "" };
  let focus = (mode === "end" ? sel.e || sel.s : sel.s) || today();
  if (min && focus < min) focus = min;
  if (max && focus > max) focus = max;
  const heading = title || (mode === "end" ? "เลือกวันที่กลับ" : mode === "single" ? "เลือกวันที่" : "เลือกวันที่ไป");
  const c = openModal(`<h2>${esc(heading)}</h2>
    <div id="pickSum" class="summary"></div>
    <div id="pickCal" class="pick-cal"></div>
    <div class="form-actions" style="margin-top:.9rem"><button type="button" class="btn ghost" data-x>ยกเลิก</button>${mode === "end" && sel.s ? `<button type="button" class="btn" id="pickSame">ไป-กลับวันเดียว (${esc(shortDay(sel.s))})</button>` : ""}</div>`);
  $("#modalCard").classList.add("cal-modal");

  const others = () => state.jobs.filter((j) => j.id !== excludeId);
  const done = (s, e) => { closeModal(); onPick(s, e); };
  const el = $("#pickSum", c);
  if (mode === "end") el.textContent = `ไป ${dowDate(sel.s)} · แตะวันที่กลับ`;
  else if (mode === "single") el.textContent = sel.s ? `ตอนนี้เลือกไว้: ${dowDate(sel.s)} · แตะวันที่ต้องการ` : "แตะวันที่ต้องการ";
  else el.textContent = sel.s ? `ตอนนี้: ไป ${dowDate(sel.s)} · แตะวันที่ไปใหม่` : "แตะวันที่ไปทำงาน";

  const range = {};
  if (mode === "single") { if (min) range.start = min; if (max) range.end = addDays(max, 1); }
  if (mode === "end" && sel.s) range.start = sel.s;
  pickCal = new FullCalendar.Calendar($("#pickCal", c), {
    initialView: "dayGridMonth", initialDate: focus, locale: "th", height: "auto", firstDay: 0, fixedWeekCount: false,
    headerToolbar: { left: "prev,next", center: "title", right: "" },
    dayMaxEvents: 2, moreLinkClick: "popover",
    validRange: Object.keys(range).length ? range : undefined,
    events: (info, ok) => ok([
      ...others().flatMap((j) => jobEvents(j, {
        title: (j.status === "cancelled" ? "[ยกเลิก] " : j.status === "postponed" ? "[เลื่อน] " : "") + tTitle(j),
        allDay: true,
        ...eventColors(j.jobType),
        classNames: ["ev-" + (j.status || "planned")],
      })),
      ...(sel.s ? [{ start: sel.s, end: addDays(sel.e || sel.s, 1), allDay: true, display: "background", backgroundColor: "#1f3a5f", classNames: ["pick-sel"] }] : []),
    ]),
    dateClick: (info) => {
      const d = info.dateStr;
      if (mode === "single") return done(d, d);
      if (mode === "end") return done(sel.s || d, d);
      return done(d, sel.e && sel.e >= d ? sel.e : d);
    },
  });
  pickCal.render(); hideFcIcons(c);

  $("[data-x]", c).onclick = () => { closeModal(); if (onCancel) onCancel(); };
  $("#pickSame", c)?.addEventListener("click", () => done(sel.s, sel.s));
}

function viewJobForm(id) {
  if (!can.edit()) return denied();
  const j = id ? findJob(id) : null;
  if (id && !j) return notFound();
  const fromDup = !id && dupSource;
  const src = j || (dupSource ? { ...dupSource, docNo: "", startDate: "", endDate: "", status: "planned", statusReason: "" } : {});
  dupSource = null;
  const recent = recentJobsByTitle(id);
  const backHref = id ? "#/job/" + esc(id) : "#/jobs";

  const sec = (n, title, body, idAttr = "") =>
    `<section class="panel jf-sec" ${idAttr}><div class="jf-h"><span class="jf-n">${n}</span>${title}</div>${body}</section>`;

  view.innerHTML = `
    <a class="back" href="${backHref}">← กลับ</a>
    <div class="page-head"><h1>${id ? "แก้ไขแผนงาน" : "กรอกแผนงาน"}</h1></div>
    ${draftBarHtml}
    <form id="jobForm" class="jf" novalidate>
      ${sec(1, "ลูกค้า / ชื่องาน *", `
        <input name="title" class="big" aria-label="ลูกค้า / ชื่องาน" aria-required="true" list="titleList" autocomplete="off" placeholder="พิมพ์ชื่อลูกค้า / ชื่องาน">
        <datalist id="titleList">${recent.map((r) => `<option value="${esc(r.title)}">`).join("")}</datalist>
        <div id="prevInfo" class="prev" hidden></div>
        <div class="jf-label">จังหวัด</div>
        <button type="button" class="datebtn" id="provBtn"><span id="provBtnLabel" class="placeholder">แตะเพื่อเลือกจังหวัด</span></button>
        <select name="province" hidden><option value="">—</option>${PROVINCES.map((p) => opt(p, p)).join("")}</select>`, 'id="sec-title"')}

      ${sec(2, "ประเภทงาน (ไม่บังคับ ใส่ภายหลังได้)", `
        <button type="button" class="datebtn" id="typeBtn"><span id="typeBtnLabel" class="placeholder">แตะเพื่อเลือกประเภทงาน</span></button>
        <div hidden>${[...JOB_TYPES, ...LEGACY_JOB_TYPES].map((t) => `<input type="radio" name="jobType" value="${esc(t.name)}">`).join("")}</div>`, 'id="sec-type"')}

      ${sec(3, "วันและเวลา *", `
        <div class="jf-label">วันที่ไปทำงาน</div>
        <button type="button" class="datebtn" data-pick="start"><span data-datelabel="start"></span></button>
        <input type="hidden" name="startDate">
        <div class="jf-label">วันที่กลับ</div>
        <button type="button" class="datebtn" data-pick="end"><span data-datelabel="end"></span></button>
        <input type="hidden" name="endDate">
        <div id="daysWrap" class="days-wrap" hidden></div>
        <div id="dateSummary" class="summary" hidden></div>
        <div id="tripWrap" class="trip-wrap" hidden>
          <div class="jf-label">รูปแบบการเดินทาง (งานหลายวัน)</div>
          <div class="seg">
            <label><input type="radio" name="tripMode" value="overnight"><span><b>ค้างคืน</b><small id="tripNights"></small></span></label>
            <label><input type="radio" name="tripMode" value="daytrip"><span><b>ไปกลับทุกวัน</b><small>ไม่ค้างคืน</small></span></label>
          </div>
        </div>
        <div class="jf-label">เวลานัดออกเดินทาง</div>
        <input type="time" name="departTime" aria-label="เวลานัดออกเดินทาง">`, 'id="sec-date"')}

      ${sec(4, "พนักงาน", `
        <button type="button" class="datebtn" id="empBtn"><span id="empBtnLabel" class="placeholder">แตะเพื่อเลือกพนักงาน</span></button>
        <div id="empSel" class="emp-sel"></div>
        <div id="busyNote" class="busy-note" hidden></div>
        ${can.admin() ? `<div class="lead-wrap"><div class="jf-label">ยังไม่รู้จะส่งใคร? มอบหัวหน้างานจัดทีม</div><div id="leadBox" class="lead-box"><span class="muted small">กำลังโหลด…</span></div></div>` : ""}`, 'id="sec-emp"')}

      ${sec(5, "รายละเอียดงาน", `
        <button type="button" class="datebtn" id="snipBtn"><span>เลือกจากรายการงานที่ทำบ่อย</span></button>
        <textarea name="detail" aria-label="รายละเอียดงาน" rows="4" placeholder="พิมพ์รายละเอียดงาน หรือกดปุ่มด้านบนเพื่อเลือกจากรายการ"></textarea>
        <div id="dayPlan" class="day-form" hidden></div>`, 'id="sec-detail"')}

      <details class="panel jf-more" ${id && (src.docNo || (src.status && src.status !== "planned")) ? "open" : ""}>
        <summary>ข้อมูลเพิ่มเติม <span class="muted small">(เลขที่เอกสาร · สถานะ · จำนวนคน)</span></summary>
        <div class="form">
          <label>เลขที่เอกสาร<input name="docNo"></label>
          <label>สถานะ<select name="status">${Object.entries(STATUSES).map(([k, s]) => opt(k, statusText(s))).join("")}</select></label>
          <label>จำนวนพนักงาน<input type="number" name="headcount" min="0" max="99" inputmode="numeric"><span class="hint">ใส่ให้อัตโนมัติตามจำนวนที่เลือก</span></label>
          <label id="reasonWrap">เหตุผลที่เลื่อน / ยกเลิก<input name="statusReason"></label>
        </div>
      </details>

      <p id="formErr" class="form-error" role="alert" hidden></p>
      <div class="savebar">
        <div class="savebar-sum" id="saveSum"></div>
        <button class="btn primary big" type="submit">${id ? "บันทึก" : "บันทึกแผนงาน"}</button>
      </div>
    </form>`;

  const f = $("#jobForm");
  let headTouched = !!id && src.headcount != null;

  /* ---------- อ่าน/เติมค่าในฟอร์ม */
  let selEmps = new Set(src.employeeIds || []);
  const checkedEmps = () => [...selEmps].filter((eid) => findEmp(eid));
  let lead = { uid: src.leadUid || "", name: src.leadName || "" };
  const oldLead = id ? src.leadUid || "" : "";
  function drawLead() {
    const box = $("#leadBox"); if (!box || !plannerList) return;
    const list = plannerList.some((p) => p.id === lead.uid) || !lead.uid ? plannerList : [...plannerList, { id: lead.uid, name: lead.name }];
    box.innerHTML = list.length ? [{ id: "", name: "ไม่มอบ" }, ...list].map((p) => `<label><input type="radio" name="leadPick" value="${esc(p.id)}" ${p.id === lead.uid ? "checked" : ""}><span>${esc(p.name)}</span></label>`).join("") : `<span class="muted small">ยังไม่มีบัญชีหัวหน้างาน (เพิ่มได้ในหน้า ผู้ใช้งาน)</span>`;
    $$("input[name=leadPick]", box).forEach((r) => r.addEventListener("change", () => { lead = { uid: r.value, name: r.value ? list.find((p) => p.id === r.value).name : "" }; }));
  }
  if (can.admin()) loadPlanners().then(drawLead).catch(() => { const box = $("#leadBox"); if (box) box.innerHTML = `<span class="muted small">โหลดรายชื่อหัวหน้างานไม่สำเร็จ</span>`; });
  /* ---------- เข้างานเป็นช่วง ๆ: ติ๊กเฉพาะวันที่เข้าจริงภายในช่วงวันไป–วันกลับ */
  let custom = false, offDays = new Set(), daysKey = "";
  const formRange = () => rangeDates(f.startDate.value, f.endDate.value || f.startDate.value);
  const formDates = () => (custom ? formRange().filter((d) => !offDays.has(d)) : formRange());
  function drawDays() {
    const box = $("#daysWrap"), all = formRange(), usable = all.length > 2 && all.length <= 92;
    if (!usable) custom = false;
    const keyOf = () => [all[0], all.length, custom, [...offDays].join()].join("|");
    if (keyOf() === daysKey) return;
    daysKey = keyOf();
    box.hidden = !usable;
    box.innerHTML = !usable ? "" : `<label class="check"><input type="checkbox" id="customDays" ${custom ? "checked" : ""}><span><b>เข้างานเป็นช่วง ๆ</b> (ไม่ได้เข้าทุกวัน)</span></label>
      ${custom ? `<div class="day-chips">${all.map((d) => `<label><input type="checkbox" data-wd="${esc(d)}" ${offDays.has(d) ? "" : "checked"}><span>${TH_DOW[parseIso(d).getDay()]} ${shortDay(d)}</span></label>`).join("")}</div>
      <div class="sch-btns"><button type="button" class="btn sm" id="wkOnly">เฉพาะเสาร์–อาทิตย์</button><button type="button" class="btn sm" id="allDays">เลือกทุกวัน</button></div>` : ""}`;
    $("#customDays", box)?.addEventListener("change", (e) => { custom = e.target.checked; });
    $$("[data-wd]", box).forEach((c) => c.addEventListener("change", () => { c.checked ? offDays.delete(c.dataset.wd) : offDays.add(c.dataset.wd); daysKey = keyOf(); }));
    $("#wkOnly", box)?.addEventListener("click", () => { offDays = new Set(all.filter((d) => ![0, 6].includes(parseIso(d).getDay()))); refresh(); });
    $("#allDays", box)?.addEventListener("click", () => { offDays = new Set(); refresh(); });
  }
  const fromSch = !!(id && src.schedule?.length);
  let plan = [...jobPlan(src)], planKey = "";
  function planForSave() {
    const n = f.startDate.value ? Math.min(formDates().length, 31) : plan.length;
    const out = Array.from({ length: n }, (_, i) => (plan[i] || "").trim());
    return out.some((t) => t) ? out : [];
  }
  // ช่องกรอกแยกตามวัน (เฉพาะงานตั้งแต่ 2 วัน หรือมีแผนเดิมอยู่) — วาดใหม่เมื่อช่วงวันที่เปลี่ยนเท่านั้น
  function drawPlan() {
    const box = $("#dayPlan"), list = formDates().slice(0, 31), n = list.length;
    if (list.join() === planKey) return;
    planKey = list.join();
    if (fromSch) {
      const texts = planFromSchedule(src.schedule, list);
      box.hidden = !n;
      box.innerHTML = `<div class="jf-label">แผนงานรายวัน <span class="muted small">(มาจากตารางแผนงาน)</span></div>${dayList(list.map((date, i) => ({ date, text: texts[i] || "" })))}
        <a class="btn big" href="#/job/${esc(id)}/schedule">แก้ในตารางแผนงาน</a>`;
      return;
    }
    box.hidden = !(n > 1 || (n === 1 && plan[0]));
    box.innerHTML = box.hidden ? "" : `<div class="jf-label">แผนงานรายวัน <span class="muted small">(ไม่บังคับ · เว้นว่างวันที่ยังไม่รู้ได้)</span></div>${Array.from({ length: n }, (_, i) => `<label>วันที่ ${i + 1} · ${dowDate(list[i])}<textarea rows="2" data-day="${i}" placeholder="วันนั้นทำอะไร">${esc(plan[i] || "")}</textarea></label>`).join("")}`;
    $$("textarea", box).forEach((t) => t.addEventListener("input", () => { plan[+t.dataset.day] = t.value; }));
  }
  function collect() {
    const days = planForSave();
    const list = formDates(), first = list[0] || f.startDate.value, last = list[list.length - 1] || f.endDate.value || first;
    const gaps = list.length > 0 && list.length < rangeDates(first, last).length;
    return {
      ...(gaps || src.workDates?.length ? { workDates: gaps ? list : [] } : {}),
      ...(fromSch ? { dayPlan: planFromSchedule(src.schedule, list) } : days.length || src.dayPlan?.length ? { dayPlan: days } : {}),
      title: f.title.value.trim(), province: f.province.value,
      jobType: ($("input[name=jobType]:checked", f) || {}).value || "",
      docNo: f.docNo.value.trim(), status: f.status.value,
      startDate: first, endDate: last,
      departTime: f.departTime.value, headcount: numOrNull(f.headcount.value), detail: f.detail.value.trim(),
      statusReason: ["postponed", "cancelled"].includes(f.status.value) ? f.statusReason.value.trim() : "",
      employeeIds: checkedEmps(),
      ...(can.admin() ? { leadUid: lead.uid, leadName: lead.name } : {}),
      tripMode: list.length > 1 ? ($("input[name=tripMode]:checked", f) || {}).value || "overnight" : "",
    };
  }
  function fill(d) {
    f.title.value = d.title || "";
    f.province.value = d.province || "";
    $$("input[name=jobType]", f).forEach((r) => (r.checked = r.value === d.jobType));
    f.startDate.value = d.startDate || "";
    f.endDate.value = d.endDate || "";
    f.departTime.value = d.departTime || "";
    f.detail.value = d.detail || "";
    f.docNo.value = d.docNo || "";
    f.status.value = d.status || "planned";
    f.statusReason.value = d.statusReason || "";
    f.headcount.value = d.headcount ?? "";
    $$("input[name=tripMode]", f).forEach((r) => (r.checked = r.value === (d.tripMode === "daytrip" ? "daytrip" : "overnight")));
    selEmps = new Set(d.employeeIds || []);
    lead = { uid: d.leadUid || "", name: d.leadName || "" }; drawLead();
    custom = !!d.workDates?.length; daysKey = "";
    offDays = new Set(custom ? formRange().filter((x) => !d.workDates.includes(x)) : []);
    drawDays();
    plan = [...jobPlan(d)]; planKey = ""; drawPlan();
  }
  fill(src);

  /* ---------- เติมจากงานครั้งก่อนของลูกค้าเดิม */
  function applyPrevious(title, force) {
    const p = recent.find((r) => r.title === title);
    const box = $("#prevInfo");
    if (!p) { box.hidden = true; return; }
    if (p.province && (force || !f.province.value)) f.province.value = p.province;
    if (p.jobType && (force || !$("input[name=jobType]:checked", f))) $$("input[name=jobType]", f).forEach((r) => (r.checked = r.value === p.jobType));
    if (p.detail && !f.detail.value.trim()) f.detail.value = p.detail;
    const team = (p.employeeIds || []).filter((eid) => findEmp(eid) && findEmp(eid).active !== false);
    box.hidden = false;
    box.innerHTML = `<div>ครั้งก่อน: <b>${dowDate(p.startDate)}</b> · ${esc(p.jobType || "-")}</div>
      ${team.length ? `<div class="muted small">ทีมเดิม: ${team.map((eid) => esc(shortName(empName(eid)))).join(", ")}</div>
      <button type="button" class="btn sm" id="useTeam" style="margin-top:.4rem">ใช้ทีมเดิม (${team.length} คน)</button>` : ""}`;
    $("#useTeam")?.addEventListener("click", () => {
      selEmps = new Set(team);
      refresh(); toast(`เลือกทีมเดิม ${team.length} คนแล้ว`);
    });
  }
  f.title.addEventListener("change", () => applyPrevious(f.title.value.trim(), false));

  // กดช่องวันที่ → เปิดปฏิทินแผนงานให้จิ้มเลือกวันไป-กลับ
  $$("[data-pick]", f).forEach((b) => (b.onclick = () => {
    const mode = b.dataset.pick, hadStart = !!f.startDate.value;
    openDatePicker({
      mode, start: f.startDate.value, end: f.endDate.value, excludeId: id,
      onPick: (s, e) => {
        f.startDate.value = s; f.endDate.value = e; refresh();
        // งานใหม่ที่เพิ่งเลือกวันที่ไป → เปิดให้เลือกวันที่กลับต่อเลย (ถ้าไป-กลับวันเดียวกด "ไป-กลับวันเดียว")
        if (mode === "start" && !hadStart) setTimeout(() => $('[data-pick="end"]', f).click(), 0);
      },
    });
  }));

  /* ---------- จังหวัด: กดปุ่ม → หน้าต่างย่อยให้เลือก */
  $("#provBtn").onclick = () => {
    const cur = f.province.value;
    const c = openModal(`<h2>เลือกจังหวัด</h2>
      <input type="search" id="pSearch" aria-label="ค้นหาจังหวัด" placeholder="ค้นหาจังหวัด" autocomplete="off">
      <div class="type-list" style="margin-top:.5rem">
        <button type="button" class="type-opt ${cur ? "" : "on"}" data-p="">ไม่ระบุ</button>
        ${PROVINCES.map((p) => `<button type="button" class="type-opt ${p === cur ? "on" : ""}" data-p="${esc(p)}">${esc(p)}</button>`).join("")}
      </div>
      <div class="form-actions" style="margin-top:.9rem"><button type="button" class="btn ghost" data-x>ยกเลิก</button></div>`);
    $("[data-x]", c).onclick = closeModal;
    $("#pSearch", c).addEventListener("input", (ev) => {
      const q = ev.target.value.trim();
      $$("[data-p]", c).forEach((b) => (b.hidden = !!q && !b.dataset.p.includes(q)));
    });
    $$("[data-p]", c).forEach((b) => (b.onclick = () => { f.province.value = b.dataset.p; closeModal(); refresh(); }));
  };

  /* ---------- ประเภทงาน: กดปุ่ม → หน้าต่างย่อยให้เลือก */
  $("#typeBtn").onclick = () => {
    const cur = ($("input[name=jobType]:checked", f) || {}).value;
    const c = openModal(`<h2>เลือกประเภทงาน</h2>
      <div class="type-list">${JOB_TYPES.map((t) => `<button type="button" class="type-opt ${t.name === cur ? "on" : ""}" data-t="${esc(t.name)}" style="--c:${t.color}"><span class="dot" style="background:${t.color}"></span>${esc(t.name)}</button>`).join("")}</div>
      <div class="form-actions" style="margin-top:.9rem"><button type="button" class="btn ghost" data-x>ยกเลิก</button></div>`);
    $("[data-x]", c).onclick = closeModal;
    $$("[data-t]", c).forEach((b) => (b.onclick = () => {
      $$("input[name=jobType]", f).forEach((r) => (r.checked = r.value === b.dataset.t));
      closeModal(); refresh();
    }));
  };

  /* ---------- พนักงาน: กดปุ่ม → หน้าต่างย่อยให้เลือก */
  // งานของพนักงานที่ชนกับช่วงวันที่เลือก: "ติดงาน" = ซ้อนกัน, "ต่อเนื่อง" = เสร็จงานหนึ่งแล้วไปอีกงานในวันเดียวกัน
  const clashLabel = (list) => list.map((h) => `${h.x.title} (${shortRange(h.sp.startDate, h.sp.endDate)})`).join(", ");
  function empClash(eid, s, e) {
    const hits = s ? state.jobs
      .filter((x) => x.id !== id && !["cancelled", "postponed"].includes(x.status) && x.jobType !== "วันหยุด" && (x.employeeIds || []).includes(eid))
      .map((x) => ({ x, sp: empSpan(x, eid) })).filter((h) => h.sp)
      .map((h) => ({ x: h.x, sp: h.sp, kind: clashKind({ startDate: s, endDate: e, workDates: formDates() }, { ...h.sp, workDates: h.x.workDates }) })).filter((h) => h.kind) : [];
    return { conflicts: hits.filter((h) => h.kind === "conflict"), chains: hits.filter((h) => h.kind === "chain") };
  }
  function empNotesHtml(eid, s, e) {
    const { conflicts, chains } = empClash(eid, s, e);
    return (conflicts.length ? `<span class="note bad">ติดงาน: ${esc(clashLabel(conflicts))}</span>` : "")
      + (chains.length ? `<span class="note cont">ต่อเนื่อง: ${esc(clashLabel(chains))}</span>` : "");
  }
  function openEmpPicker() {
    const s = f.startDate.value, e = f.endDate.value || s;
    const tmp = new Set(checkedEmps());
    const groups = [...TEAMS, ""].map((t) => [t, activeEmps().filter((x) => (t ? x.team === t : !TEAMS.includes(x.team)))]).filter(([, l]) => l.length);
    const c = openModal(`<h2>เลือกพนักงาน</h2>
      <div class="summary" style="margin-bottom:.6rem">${s ? `ช่วงงาน ${esc(fmtRange(s, e))} · ${formDates().length} วัน` : "ยังไม่ได้เลือกวันที่ จึงยังเช็คไม่ได้ว่าใครติดงาน"}</div>
      <input type="search" id="mSearch" aria-label="ค้นหาชื่อพนักงาน" placeholder="ค้นหาชื่อพนักงาน" autocomplete="off">
      <div class="emp-pick">${groups.map(([team, list]) => `<div class="team-block" data-teamblock>
        <div class="team-row"><span class="team-name">${esc(team || "ไม่ระบุทีม")}</span><button type="button" class="btn-link" data-tg="${esc(team)}"></button></div>
        ${list.map((x) => `<label class="emp-row" data-name="${esc(x.name.toLowerCase())}" data-t="${esc(team)}">
          <input type="checkbox" value="${esc(x.id)}" ${tmp.has(x.id) ? "checked" : ""}>
          <span class="emp-main"><span class="emp-name">${esc(x.name)}</span><span class="emp-notes">${empNotesHtml(x.id, s, e)}</span></span></label>`).join("")}
      </div>`).join("")}</div>
      <div class="form-actions" style="margin-top:.9rem"><button type="button" class="btn ghost" data-x>ยกเลิก</button><button type="button" class="btn primary" id="empOk"></button></div>`);
    const boxesOf = (team) => $$(`.emp-row[data-t="${CSS.escape(team)}"] input`, c);
    const update = () => {
      $("#empOk", c).textContent = tmp.size ? `ตกลง (เลือก ${tmp.size} คน)` : "ตกลง";
      $$("[data-tg]", c).forEach((b) => { const bx = boxesOf(b.dataset.tg); b.textContent = bx.length && bx.every((x) => x.checked) ? "ไม่เลือกทั้งทีม" : "เลือกทั้งทีม"; });
    };
    $$(".emp-row input", c).forEach((x) => x.addEventListener("change", () => { x.checked ? tmp.add(x.value) : tmp.delete(x.value); update(); }));
    $$("[data-tg]", c).forEach((b) => (b.onclick = () => {
      const bx = boxesOf(b.dataset.tg), all = bx.every((x) => x.checked);
      bx.forEach((x) => { x.checked = !all; all ? tmp.delete(x.value) : tmp.add(x.value); });
      update();
    }));
    $("#mSearch", c).addEventListener("input", (ev) => {
      const q = ev.target.value.trim().toLowerCase();
      $$(".emp-row", c).forEach((r) => (r.hidden = !!q && !r.dataset.name.includes(q)));
      $$("[data-teamblock]", c).forEach((b) => (b.hidden = !$$(".emp-row", b).some((r) => !r.hidden)));
    });
    $("[data-x]", c).onclick = closeModal;
    $("#empOk", c).onclick = () => { selEmps = tmp; closeModal(); refresh(); };
    update();
  }
  $("#empBtn").onclick = openEmpPicker;
  $("#empSel").addEventListener("click", (ev) => {
    const rm = ev.target.closest("[data-rm]");
    if (rm) { selEmps.delete(rm.dataset.rm); refresh(); }
  });

  /* ---------- ข้อความลัดในรายละเอียด */
  $("#snipBtn").onclick = () => {
    const c = openModal(`<h2>เลือกรายละเอียดงาน</h2>
      <p class="muted small" style="margin:-.5rem 0 .6rem">เลือกได้หลายรายการ — ช่อง … คือจุดที่ต้องใส่ตัวเลขเอง</p>
      <div class="snip-list">${DETAIL_SNIPPETS.map((s, i) => `<label class="check"><input type="checkbox" value="${i}"><span>${esc(s.replace(/__/g, "…"))}</span></label>`).join("")}</div>
      <div class="form-actions" style="margin-top:.9rem"><button type="button" class="btn ghost" data-x>ยกเลิก</button><button type="button" class="btn primary" id="snipOk">เพิ่มลงรายละเอียด</button></div>`);
    $("[data-x]", c).onclick = closeModal;
    $("#snipOk", c).onclick = () => {
      const picked = $$("input:checked", c).map((x) => DETAIL_SNIPPETS[+x.value]);
      closeModal();
      if (!picked.length) return;
      const ta = f.detail, cur = ta.value.replace(/\s+$/, "");
      const start = cur ? cur.length + 1 : 0;
      ta.value = (cur ? cur + "\n" : "") + picked.join("\n");
      const hole = ta.value.indexOf("__", start);
      ta.focus();
      if (hole >= 0) ta.setSelectionRange(hole, hole + 2);
      saveDraft();
    };
  };

  /* ---------- อัปเดตหน้าจอทุกครั้งที่เปลี่ยน */
  f.headcount.addEventListener("input", () => (headTouched = true));
  function refresh() {
    const s = f.startDate.value, e = f.endDate.value || s;
    drawDays();
    const list = formDates(), n = list.length, nights = n - dateBlocks(list).length;
    $$("[data-datelabel]", f).forEach((sp) => {
      const v = sp.dataset.datelabel === "start" ? f.startDate.value : f.endDate.value;
      sp.textContent = v ? dowDate(v) : "แตะเพื่อเลือกวันที่";
      sp.classList.toggle("placeholder", !v);
    });
    const ds = $("#dateSummary");
    ds.hidden = !s;
    const day = (($("input[name=tripMode]:checked", f) || {}).value) === "daytrip";
    $("#tripWrap").hidden = !(n > 1 && nights); $("#tripNights").textContent = n > 1 ? `ค้าง ${nights} คืน` : "";
    if (s) ds.textContent = custom ? `เข้างาน ${n} วัน: ${dateBlocks(list).map(([a, b]) => shortRange(a, b)).join(", ")}` : n > 1 ? `${dowDate(s)} → ${dowDate(e)} · ${n} วัน (${day ? "ไปกลับทุกวัน ไม่ค้างคืน" : `ค้าง ${nights} คืน`})` : `${dowDate(s)} · ไป-กลับวันเดียว`;

    const pl = $("#provBtnLabel");
    pl.textContent = f.province.value || "แตะเพื่อเลือกจังหวัด";
    pl.classList.toggle("placeholder", !f.province.value);
    const jt = ($("input[name=jobType]:checked", f) || {}).value;
    const tl = $("#typeBtnLabel");
    tl.textContent = jt || "แตะเพื่อเลือกประเภทงาน (ยังไม่เลือกก็ได้)";
    tl.classList.toggle("placeholder", !jt);
    const emps = checkedEmps();
    if (!headTouched) f.headcount.value = emps.length || "";

    // พนักงานที่เลือกแล้ว แสดงเป็นรายการใต้ปุ่ม พร้อมงานที่ติด/ต่อเนื่องใต้ชื่อ
    const busyChosen = [];
    const lbl = $("#empBtnLabel");
    lbl.textContent = emps.length ? `เลือกแล้ว ${emps.length} คน — แตะเพื่อแก้ไข` : "แตะเพื่อเลือกพนักงาน";
    lbl.classList.toggle("placeholder", !emps.length);
    $("#empSel").innerHTML = emps.map((eid) => {
      const { conflicts } = empClash(eid, s, e);
      if (conflicts.length) busyChosen.push(`${shortName(empName(eid))} — ${clashLabel(conflicts)}`);
      return `<div class="emp-chip ${conflicts.length ? "busy" : ""}"><span class="emp-main"><span class="emp-name">${esc(empName(eid))}</span><span class="emp-notes">${empNotesHtml(eid, s, e)}</span></span>
        <button type="button" class="x" data-rm="${esc(eid)}" aria-label="เอา ${esc(empName(eid))} ออก">×</button></div>`;
    }).join("");
    const bn = $("#busyNote");
    bn.hidden = !busyChosen.length;
    bn.textContent = busyChosen.length ? "ติดงานซ้อนช่วงวันเดียวกัน: " + busyChosen.join(" · ") : "";

    $("#reasonWrap").hidden = !["postponed", "cancelled"].includes(f.status.value);
    const t = f.title.value.trim();
    $("#saveSum").innerHTML = `<b>${esc(t || "ยังไม่ใส่ชื่องาน")}</b><br>${s ? `${fmtDate(s)} · ${n} วัน` : "ยังไม่เลือกวัน"} · ${emps.length} คน`;
    $$(".jf-sec.invalid", f).forEach((x) => { x.classList.remove("invalid"); $$("[aria-invalid]", x).forEach((y) => y.removeAttribute("aria-invalid")); });
    // กรอกครบแล้วให้หัวข้อเป็นสีเขียว
    drawPlan();
    const done = { "sec-title": !!t && !!f.province.value, "sec-type": !!jt, "sec-date": !!f.startDate.value && !!f.endDate.value && !!f.departTime.value, "sec-emp": emps.length > 0, "sec-detail": !!f.detail.value.trim() };
    Object.entries(done).forEach(([k, v]) => $("#" + k).classList.toggle("done", v));
    saveDraft();
  }
  f.addEventListener("input", refresh);
  f.addEventListener("change", refresh);

  /* ---------- แบบร่าง กันข้อมูลหายถ้าปิดแอป/มีสายเข้า/แตะเมนูพลาด (ทั้งงานใหม่และงานที่แก้ไข) */
  const key = draftKey("job", id);
  if (!id) try { const old = localStorage.getItem("mtvschem_job_draft"); if (old) { if (!localStorage.getItem(key)) localStorage.setItem(key, old); localStorage.removeItem("mtvschem_job_draft"); } } catch { /* ที่เก็บร่างแบบเดิม (ไม่แยกผู้ใช้) */ }
  const opened = id ? structuredClone(j) : null;   // ข้อมูลตอนเปิดฟอร์ม ใช้ตรวจว่ามีคนอื่นแก้ระหว่างนี้หรือไม่
  let orig = null;                                 // ค่าในฟอร์มตอนเปิด ใช้หาว่าผู้ใช้แก้ช่องไหน
  const draft0 = fromDup ? null : readDraft(key);
  const saver = draftSaver(key, () => {
    const d = collect();
    if (!id) return d.title || d.employeeIds.length || d.detail || d.startDate ? { ...d, headTouched } : null;
    return orig && changedKeys(orig, d).length ? { v: pickKeys(d, withGroups(changedKeys(orig, d))), at: opened.updatedAt || "" } : null;
  });
  function saveDraft() { if (!id || orig) saver.later(); }
  // ช่องที่ต้องไปด้วยกัน: แก้ช่องหนึ่งต้องบันทึกทั้งกลุ่ม ไม่งั้นข้อมูลขัดกัน
  function withGroups(keys) {
    const out = new Set(keys);
    [["startDate", "endDate", "workDates", "dayPlan", "tripMode"], ["status", "statusReason"], ["employeeIds", "headcount"], ["leadUid", "leadName"]].forEach((g) => { if (g.some((k) => out.has(k))) g.forEach((k) => out.add(k)); });
    return [...out];
  }
  if (draft0) {
    if (id) showDraftBar(`มีการแก้ไขที่ยังไม่ได้บันทึก (${fmtStamp(new Date(draft0.savedAt).toISOString())})`, () => { fill({ ...src, ...draft0.v }); headTouched = true; refresh(); }, saver.drop);
    else showDraftBar(`มีแผนงานที่กรอกค้างไว้: ${draft0.title || "(ยังไม่ใส่ชื่อ)"}`, () => { fill(draft0); headTouched = !!draft0.headTouched; refresh(); }, saver.drop);
  }
  refresh();
  orig = collect();

  /* ---------- บันทึก */
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const d = collect();
    const errP = $("#formErr");
    const fail = (msg, secId) => {
      errP.textContent = msg; errP.hidden = false;
      const s = secId && $("#" + secId);
      if (s) {
        s.classList.add("invalid"); s.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
        const ctl = $("input:not([type=hidden]):not([type=radio]), button", s);
        if (ctl) { if (ctl.tagName === "INPUT") ctl.setAttribute("aria-invalid", "true"); ctl.focus({ preventScroll: true }); }
      }
      toast(msg, "error");
    };
    if (!d.title) return fail("กรุณาใส่ชื่องาน / ลูกค้า", "sec-title");
    if (!d.startDate) return fail("กรุณาเลือกวันที่ไปทำงาน", "sec-date");
    if (custom && !formDates().length) return fail("เลือกวันเข้างานอย่างน้อย 1 วัน", "sec-date");
    if (d.endDate < d.startDate) return fail("วันที่กลับต้องไม่ก่อนวันที่ไป", "sec-date");
    errP.hidden = true;
    const now = new Date().toISOString();
    // แก้ไขงาน: ส่งเฉพาะช่องที่เปลี่ยน คนอื่นแก้ช่องอื่นอยู่จะไม่ถูกทับ
    const keys = id ? withGroups(changedKeys(orig, d)) : null;
    if (id && !keys.length) { saver.clear(); toast("ไม่มีอะไรเปลี่ยนแปลง"); location.hash = "#/job/" + id; return; }
    if (id && !(await okToWrite(id, opened, d, keys))) return;
    const data = { ...(id ? pickKeys(d, keys) : d), updatedAt: now, updatedBy: state.user.name };
    if (!id) Object.assign(data, { createdAt: now, createdBy: state.user.name });
    await busy($("button[type=submit]", f), async () => {
      const newId = await saveJob(id, data);
      if (!id) notifyNewJob(newId, d);
      else if (can.admin() && d.leadUid && d.leadUid !== oldLead && !d.employeeIds.length) notifyLead(newId);
      saver.clear();
      savedToast("บันทึกแผนงานแล้ว"); location.hash = "#/job/" + newId;
    });
  });
}

/* ================================================================ ตารางแผนงาน (Schedule Plan) */
function viewSchedule(id, dr) {
  const job = findJob(id);
  if (!job) return notFound();
  const edit = can.edit();
  const j = dr ? { ...job, ...dr.v } : job;   // dr = ร่างที่กรอกค้างไว้
  let opened = structuredClone(job);
  const rows = (j.schedule || []).map((r) => ({ t: r.t || "", note: r.note || "", s: r.s || 0, e: r.e || 0, ts: r.ts || "", te: r.te || "", team: r.team || "", k: r.k === "travel" ? "travel" : "work" }));
  const teams = Object.fromEntries(SCH_TEAMS.map((k) => [k, [...(j.scheduleTeams?.[k] || [])]]));
  const crew = (j.employeeIds || []).filter((eid) => findEmp(eid));
  const teamLabel = (k) => { const n = teamMembers(j, k, teams); return `ทีม ${k}${n.length ? ` (${n.join(", ")})` : ""}`; };
  const workDays = jobDates(j), jobDays = workDays.length || 1;
  const days = Math.min(Math.max(jobDays, ...rows.map((r) => Math.floor(r.e / 2) + 1)), 31);
  let title = j.scheduleTitle ?? (j.detail || "").split("\n")[0];
  // ยังไม่มีตาราง แต่กรอกแผนรายวันไว้แล้ว → ตั้งต้นแถวจากแผนรายวันให้เลย
  let seeded = false;
  if (edit && !rows.length && !dr) {
    rows.push(...(j.dayPlan || []).slice(0, days).flatMap((t, d) => String(t || "").split("\n").map((x) => x.trim()).filter(Boolean)
      .map((x) => ({ t: x, note: "", s: d * 2, e: d * 2 + 1, ts: "", te: "", team: "", k: x.startsWith("เดินทาง") ? "travel" : "work" }))));
    seeded = rows.length > 0;
  }
  let dirty = seeded || !!dr;
  let note = j.scheduleNote || "";
  const customer = [j.title, j.province ? "จ." + j.province : ""].filter(Boolean).join("  ");
  const dates = Array.from({ length: days }, (_, i) => (workDays[i] ? (j.workDates?.length ? TH_DOW[parseIso(workDays[i]).getDay()] + " " : "") + shortDay(workDays[i]) : ""));
  const dayOpts = (sel) => Array.from({ length: days }, (_, i) => opt(i, `วันที่ ${i + 1}${dates[i] ? ` (${dates[i]})` : ""}`, sel)).join("");
  // ตารางมีวันละ 2 ช่อง: เวลาใช้กำหนดว่าจะระบายครึ่งแรก (ก่อนเที่ยง) ครึ่งหลัง หรือทั้งวัน
  const setSlots = (r, d1, d2) => {
    r.s = d1 * 2 + (r.ts >= "12:00" ? 1 : 0);
    r.e = Math.max(r.s, d2 * 2 + (r.te && r.te <= "12:00" ? 0 : 1));
  };

  view.innerHTML = `
    <a class="back" href="#/job/${esc(id)}">← กลับ</a>
    <div class="page-head"><h1>ตารางแผนงาน</h1><div class="sub muted">${esc(customer)} · ${j.workDates?.length ? esc(datesLabel(j)) : fmtRange(j.startDate, j.endDate)}</div></div>
    ${edit ? `${draftBarHtml}<section class="panel form sch-form">
      <label class="full">หัวเรื่องของตาราง<input id="schTitle" value="${esc(title)}" placeholder="เช่น งานล้าง Condenser ด้วย High Jet และทำสี"></label>
      <p class="full muted small">${seeded ? "ดึงจากแผนงานรายวันมาให้แล้ว ตรวจแล้วกดบันทึกตาราง · " : ""}บันทึกแล้วแผนงานรายวันจะอัปเดตตามตารางนี้</p>
      <details class="full sch-teams" ${SCH_TEAMS.some((k) => teams[k].length) ? "open" : ""}><summary>แบ่งทีม <span class="muted small">(ถ้าแยกกันทำคนละหน้าที่)</span></summary>
        ${crew.length ? `<div class="sch-crew">${crew.map((eid) => `<label>${esc(shortName(empName(eid)))}<select data-crew="${esc(eid)}">${opt("", "—", "")}${SCH_TEAMS.map((k) => opt(k, `ทีม ${k}`, teams[k].includes(eid) ? k : "")).join("")}</select></label>`).join("")}</div>` : `<p class="muted small">งานนี้ยังไม่ได้เลือกพนักงาน เลือกทีมในแต่ละขั้นตอนได้เลย แล้วค่อยมาใส่ชื่อทีหลัง</p>`}
      </details>
      <div class="full" id="schRows"></div>
      <div class="full sch-btns"><button type="button" class="btn big" id="schAdd">+ เพิ่มขั้นตอน</button></div>
      <label class="full">หมายเหตุท้ายตาราง (ไม่บังคับ)<textarea id="schNote" rows="3" placeholder="เช่น ลูกค้าต้องปิดน้ำช่วง 09:00–12:00">${esc(note)}</textarea></label>
      <div class="full sch-btns"><button type="button" class="btn primary big" id="schSave">บันทึกตาราง</button></div>
    </section>` : ""}
    <section class="panel">
      ${edit ? `<div class="sch-btns"><button type="button" class="btn big" id="schPdf">ดาวน์โหลด PDF</button><button type="button" class="btn big share-line" id="schShare">${ICON.share}แชร์ PDF</button><button type="button" class="btn big" id="schImg">แชร์เป็นรูป</button></div>` : ""}
      <div class="sch-view" id="schView" tabindex="0" aria-label="ภาพตารางแผนงาน"></div>
    </section>`;

  let canvas = null;
  const preview = () => {
    const box = $("#schView"); if (!box) return;
    canvas = rows.length ? drawSchedule({ title, customer, rows, days, dates, legend: teamLines(j, rows, teams), note }) : null;
    box.innerHTML = canvas ? "" : `<p class="muted">ยังไม่มีขั้นตอนในตาราง</p>`;
    if (canvas) box.appendChild(canvas);
  };
  let timer = 0;
  const later = () => { dirty = true; saver?.later(); clearTimeout(timer); timer = setTimeout(preview, 250); };
  const values = () => ({ schedule: rows.map((r) => ({ t: r.t, note: r.note, s: r.s, e: r.e, ts: r.ts, te: r.te, team: r.team, k: r.k })), scheduleTitle: title, scheduleNote: note, scheduleTeams: teams });
  const key = draftKey("schedule", id), draft0 = edit && !dr ? readDraft(key) : null;
  const saver = edit ? draftSaver(key, () => (dirty && (dr || !seeded || touched) ? { v: structuredClone(values()) } : null)) : null;
  let touched = false;
  $("#schRows")?.addEventListener("input", () => { touched = true; }); $("#schAdd")?.addEventListener("click", () => { touched = true; });
  if (draft0) showDraftBar(`มีตารางที่ยังไม่ได้บันทึก (${fmtStamp(new Date(draft0.savedAt).toISOString())})`, () => viewSchedule(id, draft0), saver.drop);
  // เวลาเริ่มต่อจากเวลาจบของขั้นก่อนหน้าให้เอง เฉพาะเมื่อเป็นวันเดียวกัน (ขั้นแรกของวันกรอกเอง) · พิมพ์แก้แล้วจะไม่ทับอีก
  // ทีมเดียวกันต่อจากงานของทีมตัวเอง (หรืองานที่ทำพร้อมกันทุกคน) · ขั้นของทุกคนรอให้ทีมที่แยกกันเสร็จครบก่อน
  const linked = (i) => {
    const r = rows[i], day = Math.floor(r.s / 2);
    let end = "";
    for (let n = i - 1; n >= 0; n--) {
      const p = rows[n];
      if (r.team && p.team && p.team !== r.team) continue;
      if (Math.floor(p.e / 2) === day && p.te > end) end = p.te;
      if (r.team || !p.team) break;
    }
    return end;
  };
  const relinkFrom = (i) => { for (let n = Math.max(i, 0); n < rows.length; n++) relink(n); };
  rows.forEach((r, i) => (r.auto = !r.ts || r.ts === linked(i)));
  const relink = (i) => {
    const r = rows[i];
    if (!r || !r.auto) return;
    const ts = linked(i);
    if (ts === r.ts) return;
    const d1 = Math.floor(r.s / 2), d2 = Math.floor(r.e / 2);
    r.ts = ts; setSlots(r, d1, d2);
    const inp = $(`#schRows .sch-row[data-i="${i}"] [data-f="ts"]`);
    if (inp) inp.value = ts;
  };
  function drawRows() {
    const box = $("#schRows"); if (!box) return;
    box.innerHTML = rows.map((r, i) => `<div class="sch-row" data-i="${i}">
      <div class="sch-head"><b>${i + 1}</b><input data-f="t" aria-label="รายละเอียดขั้นที่ ${i + 1}" value="${esc(r.t)}" placeholder="รายละเอียดงาน">
        <button type="button" class="btn sm" data-up ${i ? "" : "disabled"} aria-label="เลื่อนขึ้น">↑</button><button type="button" class="btn sm" data-del aria-label="ลบขั้นตอน">✕</button></div>
      <div class="sch-when"><label>วันเริ่ม<select data-f="d1">${dayOpts(Math.floor(r.s / 2))}</select></label><label>เวลาเริ่ม<input type="time" data-f="ts" value="${esc(r.ts)}"></label><label>วันจบ<select data-f="d2">${dayOpts(Math.floor(r.e / 2))}</select></label><label>เวลาจบ<input type="time" data-f="te" value="${esc(r.te)}"></label><label>ใครทำ<select data-f="team">${opt("", "ทุกคน", r.team)}${SCH_TEAMS.map((k) => opt(k, teamLabel(k), r.team)).join("")}</select></label><label>ชนิด<select data-f="k">${opt("work", "ทำงาน (เขียว)", r.k)}${opt("travel", "เดินทาง (เหลือง)", r.k)}</select></label></div>
      <input data-f="note" aria-label="หมายเหตุขั้นที่ ${i + 1}" value="${esc(r.note)}" placeholder="หมายเหตุตัวแดง (ไม่บังคับ)">
    </div>`).join("");
    $$(".sch-row", box).forEach((el) => {
      const i = +el.dataset.i, r = rows[i];
      $$("[data-f]", el).forEach((inp) => inp.addEventListener("input", () => {
        const f = inp.dataset.f;
        if (["d1", "d2", "ts", "te"].includes(f)) {
          const d1El = $('[data-f="d1"]', el), d2El = $('[data-f="d2"]', el);
          if (f === "ts" || f === "te") r[f] = inp.value;
          if (+d2El.value < +d1El.value) (f === "d2" ? d1El : d2El).value = inp.value;
          if (f === "ts") r.auto = false;
          setSlots(r, +d1El.value, +d2El.value);
          if (f !== "ts") relinkFrom(i);
        } else { r[f] = inp.value; if (f === "team") relinkFrom(i); }
        later();
      }));
      $("[data-del]", el).onclick = () => { rows.splice(i, 1); relinkFrom(i); drawRows(); later(); };
      $("[data-up]", el).onclick = () => { rows.splice(i - 1, 0, ...rows.splice(i, 1)); relinkFrom(i - 1); drawRows(); later(); };
    });
  }
  $$("[data-crew]").forEach((sel) => sel.addEventListener("change", () => {
    SCH_TEAMS.forEach((k) => (teams[k] = teams[k].filter((x) => x !== sel.dataset.crew)));
    if (sel.value) teams[sel.value].push(sel.dataset.crew);
    drawRows(); later();
  }));
  $("#schNote")?.addEventListener("input", (e) => { note = e.target.value; later(); });
  $("#schTitle")?.addEventListener("input", (e) => { title = e.target.value; later(); });
  $("#schAdd")?.addEventListener("click", () => {
    const s = rows.length ? Math.floor(rows[rows.length - 1].e / 2) * 2 : 0;   // วันเดียวกับขั้นก่อนหน้า
    rows.push({ t: "", note: "", s, e: s + 1, ts: "", te: "", team: rows.length ? rows[rows.length - 1].team : "", k: "work", auto: true }); relink(rows.length - 1); drawRows(); later();
    $$('#schRows [data-f="t"]').pop().focus();
  });
  $("#schSave")?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    const list = rows.map((r) => ({ t: r.t.trim(), note: r.note.trim(), s: r.s, e: r.e, ts: r.ts, te: r.te, team: r.team, k: r.k })).filter((r) => r.t);
    const bad = list.findIndex((r) => r.ts && r.te && Math.floor(r.s / 2) === Math.floor(r.e / 2) && r.te < r.ts);
    if (bad >= 0) { toast(`ขั้นตอน “${list[bad].t}” เวลาจบก่อนเวลาเริ่ม`, "error"); return; }
    const data = { scheduleNote: note.trim(), scheduleTeams: teams, schedule: list, scheduleTitle: title.trim(), dayPlan: planFromSchedule(list, workDays) };
    if (!(await okToWrite(id, opened, data, Object.keys(data)))) return;
    await saveJob(id, { ...data, updatedAt: new Date().toISOString(), updatedBy: state.user.name });
    opened = structuredClone({ ...opened, ...data });
    dirty = false; saver.drop(); savedToast("บันทึกตารางแผนงานแล้ว");
  }));

  // ไฟล์ออกจากสิ่งที่เห็นบนจอ (รวมที่ยังไม่ได้บันทึก)
  const fileName = (ext) => `แผนงาน_${String(j.title).replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60)}_${j.startDate || ""}.${ext}`;
  const ready = () => { clearTimeout(timer); preview(); if (!canvas) toast("ยังไม่มีขั้นตอนในตาราง", "error"); else if (dirty) toast("อย่าลืมกดบันทึกตาราง"); return !!canvas; };
  const save = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  const share = async (blob, name) => {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: customer }); return; }
      catch (err) { if (err.name === "AbortError") return; console.warn(err); }
    }
    save(blob, name); toast("เครื่องนี้แชร์ไฟล์ตรงไม่ได้ ดาวน์โหลดไว้ให้แล้ว นำไปแนบใน LINE ได้เลย");
  };
  $("#schPdf")?.addEventListener("click", () => { if (ready()) save(pdfBlob(canvas), fileName("pdf")); });
  $("#schShare")?.addEventListener("click", () => { if (ready()) share(pdfBlob(canvas), fileName("pdf")); });
  $("#schImg")?.addEventListener("click", () => { if (ready()) share(pngBlob(canvas), fileName("png")); });

  drawRows();
  loadFonts().then(preview);
}

/* ================================================================ บันทึก Report */
function viewReport(id, dr) {
  const job = findJob(id);
  if (!job) return notFound();
  if (!can.report(job)) return denied();
  // dr = ร่างที่กรอกค้างไว้: เอาเฉพาะช่องที่ผู้ใช้แก้ในร่างมาวางทับข้อมูลปัจจุบันของงาน
  const j = dr ? { ...job, ...pickKeys(dr.v, changedKeys(dr.base, dr.v)) } : job;
  const opened = dr ? { ...job, ...dr.opened } : structuredClone(job);
  const defStart = j.workStart || (j.startDate ? j.startDate + "T08:00" : "");
  const defEnd = j.workEnd || (j.endDate ? j.endDate + "T17:00" : "");
  view.innerHTML = `
    <a class="back" href="#/job/${esc(id)}">← กลับ</a>
    <div class="page-head"><div><h1>Report: ${esc(tTitle(j))}</h1><div class="sub muted">${fmtRange(j.startDate, j.endDate)}</div></div></div>
    ${draftBarHtml}
    <form id="repForm" class="panel form" novalidate>
      <label>สถานะงาน<select name="status">${Object.entries(STATUSES).map(([k, s]) => opt(k, statusText(s), dr ? dr.v.status : j.status === "planned" || !j.status ? "done" : j.status)).join("")}</select></label>
      <label id="reasonWrap">เหตุผล (เลื่อน/ยกเลิก)<input name="statusReason" value="${esc(j.statusReason)}"></label>
      <div class="full">
        <div class="jf-label">พิกัด GPS <span class="hint">— บันทึกเฉพาะตอนอยู่ที่โรงงานลูกค้า</span></div>
        <div class="gps-row">
          <label>ละติจูด<input name="gpsLat" inputmode="decimal" value="${esc(j.gpsLat ?? "")}"></label>
          <label>ลองจิจูด<input name="gpsLng" inputmode="decimal" value="${esc(j.gpsLng ?? "")}"></label>
          <button type="button" class="btn" id="gpsBtn">ใช้ตำแหน่งปัจจุบัน</button>
        </div>
      </div>
      <label>สรุปจำนวนวันที่ทำงาน<input type="number" name="actualDays" min="0" max="366" inputmode="numeric" value="${esc(j.actualDays ?? jobDates(j).length)}"></label>
      <label>สรุปจำนวนคน<input type="number" name="actualHeadcount" min="0" value="${esc(j.actualHeadcount ?? (j.employeeIds || []).length)}"></label>
      <label>เวลาเริ่มงาน<input type="datetime-local" name="workStart" value="${esc(defStart)}"></label>
      <label>เวลาจบงาน<input type="datetime-local" name="workEnd" value="${esc(defEnd)}"></label>
      <div class="full">
        <div class="jf-label">สรุปจำนวนอุปกรณ์ที่ล้าง <span class="hint">— ใส่เฉพาะที่ล้าง (ตัว)</span></div>
        <div class="wash-grid">${washKeys(j.washCounts).map((k) => `<label class="wash-item"><span>${esc(k)}</span><input type="number" min="0" max="999" inputmode="numeric" data-wash="${esc(k)}" value="${esc((j.washCounts || {})[k] ?? "")}" placeholder="0"></label>`).join("") || '<span class="muted small">ยังไม่มีรายการ (แอดมินเพิ่มได้ที่ ผู้ใช้งาน → ตั้งค่ารายการ)</span>'}</div>
        <div id="washUse"></div>
        <datalist id="chemList">${CHEMICALS.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
      </div>
      <div class="full" id="dayRep" hidden></div>
      <label class="full">ปัญหาที่พบ / บันทึกช่วยจำ<textarea name="issues" rows="4">${esc(j.issues)}</textarea></label>
      <div class="full" id="photoBox"></div>
      ${can.edit() ? `<label>ต้นทุนงานที่ประเมินไว้ (บาท)<input type="number" name="estCost" min="0" step="0.01" placeholder="กำลังโหลด…" value="${esc(dr?.cost ?? "")}"></label>` : ""}
      <p id="formErr" class="form-error full" role="alert" hidden></p>
      <div class="form-actions full"><a class="btn ghost" href="#/job/${esc(id)}">ยกเลิก</a><button class="btn primary" type="submit">บันทึก Report</button></div>
    </form>`;
  const f = $("#repForm");
  const syncReason = () => ($("#reasonWrap").hidden = !["postponed", "cancelled"].includes(f.status.value));
  f.status.addEventListener("change", syncReason); syncReason();
  /* ---------- บันทึกงานรายวัน: อ้างอิงแผนก่อนไปทำงาน หรือลงเอง */
  const workDays = jobDates(j).slice(0, 31), nDays = workDays.length;
  const plan = Array.from({ length: nDays }, (_, i) => (j.dayPlan || [])[i] || "");
  const hasPlan = plan.some((t) => t);
  const own = j.dayReportSrc === "own" ? [...(j.dayReport || [])] : [];
  let repSrc = j.dayReportSrc === "plan" && hasPlan ? "plan" : "own";
  const showDays = nDays > 1 || hasPlan || !!j.dayReport?.length;
  function drawDayRep() {
    const box = $("#dayRep");
    box.hidden = !showDays;
    if (!showDays) return;
    box.innerHTML = `<div class="jf-label">บันทึกงานรายวัน <span class="muted small">(ไม่บังคับ)</span></div>
      <div class="lead-box">${[["plan", "อ้างอิงจากแผนก่อนไปทำงาน"], ["own", "ลงบันทึกเอง"]].map(([v, t]) => `<label><input type="radio" name="repSrc" value="${v}" ${v === repSrc ? "checked" : ""} ${v === "plan" && !hasPlan ? "disabled" : ""}><span>${t}</span></label>`).join("")}</div>
      ${hasPlan ? "" : `<p class="muted small">งานนี้ไม่ได้กรอกแผนรายวันไว้ จึงอ้างอิงแผนไม่ได้</p>`}
      ${repSrc === "plan" ? dayList(plan.map((text, i) => ({ date: workDays[i], text })))
        : `<div class="day-form">${plan.map((p, i) => `<label>วันที่ ${i + 1} · ${dowDate(workDays[i])}${p ? `<span class="muted small pre">แผน: ${esc(p)}</span>` : ""}<textarea rows="2" data-day="${i}" placeholder="วันนั้นทำอะไรไปบ้าง">${esc(own[i] || "")}</textarea></label>`).join("")}</div>`}`;
    $$("input[name=repSrc]", box).forEach((r) => r.addEventListener("change", () => { repSrc = r.value; drawDayRep(); }));
    $$("textarea[data-day]", box).forEach((t) => t.addEventListener("input", () => { own[+t.dataset.day] = t.value; }));
  }
  drawDayRep();
  $("#gpsBtn").addEventListener("click", (e) => {
    if (!navigator.geolocation) return toast("อุปกรณ์นี้ไม่รองรับ GPS", "error");
    e.target.disabled = true; e.target.textContent = "กำลังหาตำแหน่ง…";
    navigator.geolocation.getCurrentPosition(
      (p) => { f.gpsLat.value = p.coords.latitude.toFixed(6); f.gpsLng.value = p.coords.longitude.toFixed(6); toast(`ได้ตำแหน่งแล้ว (คลาดเคลื่อน ~${Math.round(p.coords.accuracy)} ม.)`); done(); },
      (err) => { toast(err.code === 1 ? "ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง" : "หาตำแหน่งไม่ได้", "error"); done(); },
      { enableHighAccuracy: true, timeout: 15000 });
    const done = () => { e.target.disabled = false; e.target.textContent = "ใช้ตำแหน่งปัจจุบัน"; };
  });
  /* ---------- น้ำ/เคมีที่ใช้ล้างของอุปกรณ์แต่ละชนิด (เฉพาะชนิดที่กรอกจำนวนตัวแล้ว) */
  const wu = {}; // ชนิดอุปกรณ์ -> รายการเครื่องแต่ละตัว [{name, water, chems, note, photos}]
  const mkUnit = (u = {}) => ({ name: u.name || "", water: u.water ?? "", note: u.note || "", chems: (u.chems || []).map((c) => ({ name: c.name || "", l: c.l ?? "" })), photos: (u.photos || []).map((x) => ({ id: x.id, cap: x.cap || "" })) });
  Object.keys(j.washUse || {}).forEach((k) => (wu[k] = washUnits(j, k).map(mkUnit)));
  const plist = (key) => { if (!key.startsWith("w:")) return photos[key]; const [, u, ...r] = key.split(":"); return wu[r.join(":")][+u].photos; };
  const wuRead = () => $$("[data-wu]", f).forEach((el) => {
    const u = wu[el.dataset.wu]?.[+el.dataset.u]; if (!u) return;
    const kind = el.dataset.k, i = +el.dataset.i;
    if (kind === "name" || kind === "water" || kind === "note") u[kind] = el.value; else if (u.chems[i]) u.chems[i][kind === "cn" ? "name" : "l"] = el.value;
  });
  function drawWu() {
    wuRead();
    const ks = $$("[data-wash]", f).filter((i) => Number(i.value) > 0).map((i) => [i.dataset.wash, Math.round(Number(i.value))]);
    $("#washUse").innerHTML = ks.map(([k, n]) => {
      const us = (wu[k] = wu[k] || []);
      while (us.length < n) us.push(mkUnit());
      return `<div class="wu-group"><div class="wu-gtitle">${esc(k)} <span class="muted">(${n} ตัว — แยกกรอกทีละตัว)</span></div>` + us.slice(0, n).map((u, ui) => `<div class="wu-box">
      <label class="wu-row">${esc(k)} ตัวที่ ${ui + 1} — ชื่อ/ลำดับ<input type="text" class="wu-name" data-wu="${esc(k)}" data-u="${ui}" data-k="name" maxlength="40" value="${esc(u.name)}" placeholder="เช่น A, B หรือ 1, 2 หรือพิมพ์เอง"></label>
      <label class="wu-row">น้ำที่ใช้ (ลิตร)<input type="number" min="0" step="any" inputmode="decimal" data-wu="${esc(k)}" data-u="${ui}" data-k="water" value="${esc(u.water)}" placeholder="0"></label>
      ${u.chems.map((c, i) => `<div class="wu-chem"><input type="text" list="chemList" placeholder="ชื่อเคมี" data-wu="${esc(k)}" data-u="${ui}" data-k="cn" data-i="${i}" value="${esc(c.name)}"><input type="number" min="0" step="any" inputmode="decimal" placeholder="ลิตร" data-wu="${esc(k)}" data-u="${ui}" data-k="cl" data-i="${i}" value="${esc(c.l)}"><button type="button" class="btn sm" data-wudel="${esc(k)}" data-u="${ui}" data-i="${i}" aria-label="เอาเคมีออก">✕</button></div>`).join("")}
      <button type="button" class="btn sm" data-wuadd="${esc(k)}" data-u="${ui}">+ เพิ่มเคมี</button>
      <label class="wu-note">หมายเหตุ / อะไหล่-อุปกรณ์พิเศษที่ต้องเตรียม<textarea rows="2" maxlength="600" data-wu="${esc(k)}" data-u="${ui}" data-k="note" placeholder="ไม่บังคับ">${esc(u.note)}</textarea></label>
      <div class="ph-sec" data-wphase="${esc(k)}" data-u="${ui}"><div class="ph-title">รูปของตัวนี้ <span class="muted">(${u.photos.length}/${MAX_PHOTOS})</span></div>
        <div class="ph-grid">${u.photos.map((x, i) => `<div class="ph-item ${x.busy ? "busy" : ""}"><div class="ph-img"><img referrerpolicy="no-referrer" src="${esc(x.local || driveThumb(x.id, 400))}" alt="">${x.busy ? `<span class="ph-spin">กำลังอัปโหลด…</span>` : ""}</div><button type="button" class="ph-del" data-del="${i}" aria-label="เอารูปออก">×</button><input type="text" data-cap="${i}" value="${esc(x.cap)}" placeholder="คำอธิบายรูป" maxlength="300"></div>`).join("")}
          ${photoOn && u.photos.length < MAX_PHOTOS ? `<label class="ph-add">+ เพิ่มรูป<input type="file" accept="image/*" multiple hidden></label>` : ""}</div></div></div>`).join("") + `</div>`;
    }).join("");
    $$("[data-wphase]", $("#washUse")).forEach((box) => {
      const key = `w:${box.dataset.u}:${box.dataset.wphase}`;
      $("input[type=file]", box)?.addEventListener("change", (ev) => { addFiles(key, [...ev.target.files]); ev.target.value = ""; });
      $$("[data-del]", box).forEach((b) => (b.onclick = () => removePhoto(key, +b.dataset.del)));
      $$("[data-cap]", box).forEach((inp) => inp.addEventListener("input", () => { plist(key)[+inp.dataset.cap].cap = inp.value; }));
    });
  }
  f.addEventListener("input", (e) => { if (e.target.matches("[data-wash]")) drawWu(); });
  f.addEventListener("click", (e) => {
    const a = e.target.closest("[data-wuadd]"), d = e.target.closest("[data-wudel]");
    if (!a && !d) return;
    wuRead();
    if (a) wu[a.dataset.wuadd][+a.dataset.u].chems.push({ name: "", l: "" }); else wu[d.dataset.wudel][+d.dataset.u].chems.splice(+d.dataset.i, 1);
    drawWu();
  });
  /* ---------- รูปประกอบ: ย่อ/บีบอัดในเครื่อง แล้วอัปโหลดขึ้น Google Drive ทันทีที่เลือก */
  const photoOn = !!DRIVE_UPLOAD_URL && MODE === "firebase";
  const photos = {};
  PHOTO_PHASES.forEach((p) => (photos[p.key] = ((j.photos || {})[p.key] || []).map((x) => ({ id: x.id, cap: x.cap || "" }))));
  const removedSaved = [...(dr?.removed || [])];
  let folderUrl = j.driveFolderUrl || "", uploading = 0, chain = Promise.resolve();
  function drawPhotos() {
    $("#photoBox").innerHTML = `<div class="ph-head"><b>รูปประกอบงาน</b> <span class="hint">— ย่อ/บีบอัดอัตโนมัติ แล้วเก็บใน Google Drive โฟลเดอร์ “รวมรูปงานภายนอก / ${esc(j.title)} ${esc(j.startDate)}”</span></div>
      ${photoOn ? "" : `<p class="muted small">ยังไม่ได้เชื่อม Google Drive จึงแนบรูปไม่ได้${MODE === "demo" ? " (โหมดทดลอง)" : ""}</p>`}`
      + PHOTO_PHASES.map((p) => {
        const list = photos[p.key], full = list.length >= MAX_PHOTOS;
        return `<div class="ph-sec" data-phase="${p.key}">
          <div class="ph-title">${p.label} <span class="muted">(${list.length}/${MAX_PHOTOS})</span></div>
          <div class="ph-grid">${list.map((x, i) => `<div class="ph-item ${x.busy ? "busy" : ""}">
              <div class="ph-img"><img referrerpolicy="no-referrer" src="${esc(x.local || driveThumb(x.id, 400))}" alt="">${x.busy ? `<span class="ph-spin">กำลังอัปโหลด…</span>` : ""}</div>
              <button type="button" class="ph-del" data-del="${i}" aria-label="เอารูปออก">×</button>
              <input type="text" data-cap="${i}" value="${esc(x.cap)}" placeholder="คำอธิบายรูป" maxlength="300">
            </div>`).join("")}
            ${photoOn && !full ? `<label class="ph-add">+ เพิ่มรูป<input type="file" accept="image/*" multiple hidden></label>` : ""}
          </div></div>`;
      }).join("");
    $$("[data-phase]", $("#photoBox")).forEach((box) => {
      const key = box.dataset.phase;
      $("input[type=file]", box)?.addEventListener("change", (ev) => { addFiles(key, [...ev.target.files]); ev.target.value = ""; });
      $$("[data-del]", box).forEach((b) => (b.onclick = () => removePhoto(key, +b.dataset.del)));
      $$("[data-cap]", box).forEach((inp) => inp.addEventListener("input", () => { photos[key][+inp.dataset.cap].cap = inp.value; }));
    });
  }
  function addFiles(key, files) {
    const L = plist(key), ph = key.startsWith("w:") ? { file: "อุปกรณ์_" + key.split(":").slice(2).join(":") + "_ตัวที่" + (+key.split(":")[1] + 1) } : PHOTO_PHASES.find((p) => p.key === key), room = MAX_PHOTOS - L.length;
    files = files.filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
    if (files.length > room) toast(`เพิ่มได้สูงสุด ${MAX_PHOTOS} รูปต่อรายการ (รับเพิ่มได้อีก ${room} รูป)`, "error");
    files.slice(0, Math.max(room, 0)).forEach((file) => {
      const item = { id: "", cap: "", local: URL.createObjectURL(file), busy: true, fresh: true };
      L.push(item); uploading++; redraw();
      chain = chain.then(async () => {
        try {
          const data = await compressImage(file);
          const n = L.length;
          const out = await driveCall({ action: "upload", title: j.title, startDate: j.startDate, name: `${ph.file}_${String(n).padStart(2, "0")}_${Date.now()}`, data });
          item.id = out.id; folderUrl = out.folderUrl || folderUrl;
          if (item.gone) driveCall({ action: "delete", id: item.id }).catch(() => {});
        } catch (e) {
          console.error(e);
          const i = L.indexOf(item); if (i >= 0) L.splice(i, 1);
          toast("อัปโหลดรูปไม่สำเร็จ: " + (e.message || e), "error");
        } finally { item.busy = false; URL.revokeObjectURL(item.local); item.local = ""; uploading--; redraw(); saver.later(); }
      });
    });
  }
  function removePhoto(key, i) {
    const [x] = plist(key).splice(i, 1);
    if (x.busy) x.gone = true;
    else if (x.fresh) driveCall({ action: "delete", id: x.id }).catch(() => {});
    else removedSaved.push(x.id);
    redraw(); saver.later();
  }
  // ออกจากหน้านี้ไปแล้วแต่รูปยังอัปโหลดอยู่: ไม่ต้องวาด แค่เก็บรหัสรูปลงร่าง
  const redraw = () => { if (f.isConnected) { drawPhotos(); drawWu(); } else saver.now(); };
  drawPhotos(); drawWu();
  /* ---------- ค่าทั้งหมดในฟอร์ม (ใช้ทั้งตอนบันทึก เก็บร่าง และหาว่าแก้ช่องไหน) */
  function build() {
    const d = {
      status: f.status.value,
      statusReason: ["postponed", "cancelled"].includes(f.status.value) ? f.statusReason.value.trim() : "",
      gpsLat: numOrNull(f.gpsLat.value.trim()), gpsLng: numOrNull(f.gpsLng.value.trim()),
      actualDays: numOrNull(f.actualDays.value), actualHeadcount: numOrNull(f.actualHeadcount.value),
      workStart: f.workStart.value, workEnd: f.workEnd.value, issues: f.issues.value.trim(),
    };
    const actual = repSrc === "plan" ? plan : Array.from({ length: nDays }, (_, i) => (own[i] || "").trim());
    const wrote = showDays && actual.some((t) => t);
    if (wrote || j.dayReport?.length) Object.assign(d, { dayReport: wrote ? actual : [], dayReportSrc: wrote ? repSrc : "" });
    d.washCounts = Object.fromEntries($$("[data-wash]", f).map((i) => [i.dataset.wash, Math.max(0, Math.round(Number(i.value) || 0))]).filter(([, n]) => n > 0));
    wuRead();
    d.washUse = {};
    Object.entries(d.washCounts).forEach(([k, n]) => {
      const us = (wu[k] || []).slice(0, n).map((u) => ({
        name: u.name.trim(), water: Number(u.water) || 0,
        chems: u.chems.map((c) => ({ name: c.name.trim(), l: Number(c.l) || 0 })).filter((c) => c.name && c.l > 0),
        note: u.note.trim(), photos: u.photos.filter((x) => x.id).map((x) => ({ id: x.id, cap: x.cap.trim() })),
      }));
      if (us.some((u) => u.water > 0 || u.chems.length || u.note || u.photos.length)) d.washUse[k] = us;
    });
    if (photoOn || (j.photos && Object.keys(j.photos).length)) {
      d.driveFolderUrl = folderUrl;
      d.photos = Object.fromEntries(PHOTO_PHASES.map((p) => [p.key, photos[p.key].filter((x) => x.id).map((x) => ({ id: x.id, cap: x.cap.trim() }))]));
    }
    return d;
  }
  const orig = dr ? dr.base : build();
  let cost0 = null, costTouched = dr?.cost != null;
  if (f.estCost) {
    f.estCost.addEventListener("input", () => (costTouched = true));
    getCost(job).then((v) => { cost0 = v; f.estCost.placeholder = ""; if (!costTouched) f.estCost.value = v ?? ""; }).catch(() => { f.estCost.placeholder = "โหลดค่าเดิมไม่ได้ (ไม่มีสัญญาณ)"; });
  }
  const key = draftKey("report", id), draft0 = dr ? null : readDraft(key);
  const saver = draftSaver(key, () => {
    const v = build();
    if (!changedKeys(orig, v).length && !costTouched && !removedSaved.length) return null;
    return { v, base: orig, opened: pickKeys(opened, Object.keys(v)), removed: removedSaved, cost: costTouched ? f.estCost?.value ?? null : null };
  });
  f.addEventListener("input", saver.later); f.addEventListener("change", saver.later); f.addEventListener("click", saver.later);
  if (draft0) showDraftBar(`มี Report ที่กรอกค้างไว้ (${fmtStamp(new Date(draft0.savedAt).toISOString())})`, () => viewReport(id, draft0), saver.drop);
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const lat = numOrNull(f.gpsLat.value.trim()), lng = numOrNull(f.gpsLng.value.trim());
    const errP = $("#formErr");
    if ((lat == null) !== (lng == null) || (lat != null && (isNaN(lat) || isNaN(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180))) {
      errP.textContent = "พิกัดไม่ถูกต้อง (กรอกทั้งละติจูดและลองจิจูด)"; errP.hidden = false; return;
    }
    if (f.workStart.value && f.workEnd.value && f.workEnd.value < f.workStart.value) {
      errP.textContent = "เวลาจบงานต้องไม่ก่อนเวลาเริ่มงาน"; errP.hidden = false; return;
    }
    if (uploading) { errP.textContent = "รอรูปอัปโหลดให้เสร็จก่อนบันทึก"; errP.hidden = false; return; }
    errP.hidden = true;
    const v = build(), costNow = f.estCost ? numOrNull(f.estCost.value) : null;
    // แก้ Report เดิม: ส่งเฉพาะช่องที่เปลี่ยน · Report ครั้งแรก: ส่งทุกช่อง
    let keys = job.reportedAt ? changedKeys(orig, v) : Object.keys(v);
    if (keys.some((k) => k === "status" || k === "statusReason")) keys = [...new Set([...keys, "status", "statusReason"])];
    const costChanged = costTouched && !same(costNow, cost0);
    if (!keys.length && !costChanged) { saver.clear(); toast("ไม่มีอะไรเปลี่ยนแปลง"); location.hash = "#/job/" + id; return; }
    if (keys.length && !(await okToWrite(id, opened, v, keys))) return;
    const d = { ...pickKeys(v, keys), reportedAt: new Date().toISOString(), reportedBy: state.user.name }, washNow = v.washCounts;
    // เครื่องที่ถูกลดจำนวนออก / ชนิดที่ตั้งเป็น 0 ตัว: รูปที่ผูกไว้เอาออกจาก Drive ด้วย
    Object.entries(wu).forEach(([k, us]) => us.forEach((u, i) => {
      if (i < (washNow[k] || 0)) return;
      u.photos.filter((x) => x.id).forEach((x) => (x.fresh ? driveCall({ action: "delete", id: x.id }).catch(() => {}) : removedSaved.push(x.id)));
    }));
    await busy($("button[type=submit]", f), async () => {
      await saveJob(id, d);
      if (costChanged) await saveCost(findJob(id) || job, costNow, cost0);
      saver.clear();
      removedSaved.forEach((rid) => driveCall({ action: "delete", id: rid }).catch(() => {})); // เอารูปที่ลบออกจาก Report ไปไว้ในถังขยะของ Drive
      savedToast("บันทึก Report แล้ว"); location.hash = "#/job/" + id;
    });
  });
}

// รายการอุปกรณ์ที่ล้าง: ตามที่แอดมินตั้งไว้ + ชื่อเก่าที่เคยบันทึกไว้ในงานนี้ (กันข้อมูลหายถ้าแอดมินเปลี่ยนรายการ)
// washUse เดิมเก็บเป็นออบเจกต์เดียวต่อชนิด; ตอนนี้เป็นรายการเครื่องแต่ละตัว (รองรับทั้งสองแบบ)
const washUnits = (j, k) => { const r = (j.washUse || {})[k]; return Array.isArray(r) ? r : r && typeof r === "object" ? [r] : []; };
const fmtNum = (n) => Number(n).toLocaleString("th-TH", { maximumFractionDigits: 2 });
const washKeys = (wc) => [...WASH_ITEMS, ...Object.keys(wc || {}).filter((k) => !WASH_ITEMS.includes(k))];

/* ================================================================ รูปประกอบงาน (เก็บใน Google Drive ผ่าน Apps Script — ใน Firebase เก็บแค่ไอดีไฟล์ + คำอธิบาย) */
const driveThumb = (id, w = 400) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}`;
async function driveCall(payload) {
  const idToken = await api.getIdToken();
  const res = await fetch(DRIVE_UPLOAD_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ ...payload, idToken }), redirect: "follow" });
  const out = await res.json();
  if (!out.ok) throw new Error(out.error || "upload failed");
  return out;
}
// ย่อรูปให้ด้านยาวไม่เกิน 1600px แล้วบีบเป็น JPEG (คุณภาพ 0.72) → ได้ base64 ไม่มี prefix
async function compressImage(file, maxSide = 1600, quality = 0.72) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch {
    bmp = await new Promise((ok, no) => { const im = new Image(), u = URL.createObjectURL(file); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => no(new Error("อ่านรูปไม่ได้")); im.src = u; });
  }
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight, k = Math.min(1, maxSide / Math.max(w, h));
  const cv = document.createElement("canvas"); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0, cv.width, cv.height);
  const blob = await new Promise((ok) => cv.toBlob(ok, "image/jpeg", quality));
  if (!blob) throw new Error("บีบอัดรูปไม่สำเร็จ");
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}
// แกลเลอรีรูปในหน้ารายละเอียดงาน
function photoGallery(j) {
  const ph = j.photos || {};
  const any = PHOTO_PHASES.some((p) => (ph[p.key] || []).length);
  if (!any) return "";
  return `<h3>รูปประกอบงาน${safeUrl(j.driveFolderUrl) ? ` <a class="small" target="_blank" rel="noopener" href="${esc(safeUrl(j.driveFolderUrl))}">เปิดโฟลเดอร์ใน Google Drive ↗</a>` : ""}</h3>`
    + PHOTO_PHASES.map((p) => (ph[p.key] || []).length ? `<div class="ph-title">${p.label} <span class="muted">(${ph[p.key].length})</span></div>
      <div class="ph-grid">${ph[p.key].map((x, i) => `<figure class="ph-fig"><button type="button" class="ph-img" data-open="${p.key}:${i}"><img loading="lazy" referrerpolicy="no-referrer" src="${esc(driveThumb(x.id, 400))}" alt=""></button>${x.cap ? `<figcaption>${esc(x.cap)}</figcaption>` : ""}</figure>`).join("")}</div>` : "").join("");
}
function bindGallery(j) {
  $$("[data-open], [data-wopen]").forEach((b) => (b.onclick = () => {
    const x = b.dataset.wopen != null ? (washUnits(j, b.dataset.wk)[+b.dataset.wu]?.photos || [])[+b.dataset.wopen] : (((j.photos || {})[b.dataset.open.split(":")[0]] || [])[+b.dataset.open.split(":")[1]]);
    if (!x) return;
    const c = openModal(`<img class="ph-big" referrerpolicy="no-referrer" src="${esc(driveThumb(x.id, 1600))}" alt="">${x.cap ? `<p class="pre" style="margin-top:.6rem">${esc(x.cap)}</p>` : ""}
      <div class="form-actions"><a class="btn" target="_blank" rel="noopener" href="https://drive.google.com/file/d/${encodeURIComponent(x.id)}/view">เปิดใน Drive ↗</a><button class="btn primary" data-x>ปิด</button></div>`);
    c.style.maxWidth = "900px";
    $("[data-x]", c).onclick = closeModal;
  }));
}

/* ================================================================ 4) ประกาศ */
function viewAnnouncements() {
  const list = [...state.announcements].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.createdAt || "").localeCompare(a.createdAt || ""));
  view.innerHTML = `
    <div class="page-head"><h1>ประกาศ/บันทึกช่วยจำ</h1>${can.edit() ? `<button class="btn primary" id="addAnn">+ เพิ่ม</button>` : ""}</div>
    ${list.length ? list.map((a) => {
      const link = safeUrl(a.link), img = safeUrl(a.imageUrl);
      return `<article class="panel ann ${a.pinned ? "pinned" : ""}">
        <h2>${esc(a.title)}${a.pinned ? ' <span class="tag">ปักหมุด</span>' : ""}</h2>
        ${a.body ? `<p class="pre">${esc(a.body)}</p>` : ""}
        ${link ? `<p>ลิงก์: <a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(link)}</a></p>` : ""}
        ${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}
        <footer><span>ผู้บันทึก: ${esc(a.author) || "-"} · ${fmtStamp(a.createdAt)}</span>
          <span class="actions"><button class="btn sm" data-copy="${esc(a.id)}">คัดลอก</button>
          ${can.edit() ? `<button class="btn sm" data-edit="${esc(a.id)}">แก้ไข</button><button class="btn sm danger" data-del="${esc(a.id)}">ลบ</button>` : ""}</span></footer>
      </article>`;
    }).join("") : `<div class="panel empty">ยังไม่มีประกาศ</div>`}`;
  $("#addAnn")?.addEventListener("click", () => annForm(null));
  $$("[data-edit]").forEach((b) => (b.onclick = () => annForm(state.announcements.find((a) => a.id === b.dataset.edit))));
  $$("[data-copy]").forEach((b) => (b.onclick = async () => {
    const a = state.announcements.find((x) => x.id === b.dataset.copy);
    try { await navigator.clipboard.writeText([a.title, a.body, a.link].filter(Boolean).join("\n")); toast("คัดลอกแล้ว"); }
    catch { toast("คัดลอกไม่ได้", "error"); }
  }));
  $$("[data-del]").forEach((b) => (b.onclick = async () => {
    const a = state.announcements.find((x) => x.id === b.dataset.del);
    if (!(await confirmBox(`ลบประกาศ “${a.title}”?`, "ลบประกาศ", { danger: true }))) return;
    await busy(b, async () => { await api.remove("announcements", a.id); state.announcements = state.announcements.filter((x) => x.id !== a.id); savedToast("ลบแล้ว"); viewAnnouncements(); }, { fail: "ลบไม่สำเร็จ" });
  }));
}
function annForm(a) {
  const c = openModal(`<h2>${a ? "แก้ไขประกาศ" : "เพิ่มประกาศ"}</h2>
    <form id="annForm" class="form" novalidate>
      <label class="full">หัวข้อประกาศ *<input name="title" required value="${esc(a?.title)}"></label>
      <label class="full">ข้อมูล<textarea name="body" rows="5">${esc(a?.body)}</textarea></label>
      <label class="full">ลิงก์<input name="link" type="url" placeholder="https://" value="${esc(a?.link)}"></label>
      <label class="full">ลิงก์รูปภาพ<input name="imageUrl" type="url" placeholder="https://" value="${esc(a?.imageUrl)}"></label>
      <label class="chk full"><input type="checkbox" name="pinned" ${a?.pinned ? "checked" : ""}> ปักหมุดไว้บนสุด</label>
      <p id="annErr" class="form-error full" role="alert" hidden></p>
      <div class="form-actions full"><button type="button" class="btn ghost" data-x>ยกเลิก</button><button class="btn primary">บันทึก</button></div>
    </form>`);
  $("[data-x]", c).onclick = closeModal;
  const before = a ? { ...a } : null;
  const f = $("#annForm", c);
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const d = { title: f.title.value.trim(), body: f.body.value.trim(), link: f.link.value.trim(), imageUrl: f.imageUrl.value.trim(), pinned: f.pinned.checked };
    const e = $("#annErr", c);
    if (!d.title) { e.textContent = "กรุณากรอกหัวข้อ"; e.hidden = false; return; }
    if ((d.link && !safeUrl(d.link)) || (d.imageUrl && !safeUrl(d.imageUrl))) { e.textContent = "ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://"; e.hidden = false; return; }
    await busy($("button.primary", f), async () => {
      if (a) { const ks = changedKeys(before, d); if (ks.length) await api.update("announcements", a.id, pickKeys(d, ks)); const cur = state.announcements.find((x) => x.id === a.id); if (cur) Object.assign(cur, d); }
      else { Object.assign(d, { author: state.user.name, createdAt: new Date().toISOString() }); const it = await api.add("announcements", d); if (!state.announcements.some((x) => x.id === it.id)) state.announcements.push(it); }
      closeModal(); savedToast("บันทึกแล้ว"); viewAnnouncements();
    });
  });
}

/* ---------- โอนคนระหว่างงาน: งาน A มีคนอยู่ แล้วมีงาน B แทรก ต้องแบ่งคนไป B ตั้งแต่วันที่ X — ตั้งช่วงวันที่ของแต่ละคนในทั้งสองงานให้อัตโนมัติ */
function bindTransferPanel(j) {
  const list = (j.transfers || []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  if (!list.length) return;
  view.insertAdjacentHTML("beforeend", `<section class="panel"><h3>โอนคนระหว่างงาน</h3>
    ${list.length ? `<ul class="audit-list">${list.map((t) => `<li class="audit-row"><div><b>${t.dir === "in" ? "รับคนมาจาก" : "โอนคนไป"}</b> <a href="#/job/${esc(t.jobId)}">${esc(t.title || "งาน")}</a> · ตั้งแต่ ${fmtDate(t.date)}</div>
      <div class="small">${(t.empIds || []).map((x) => esc(empName(x))).join(", ")}</div><div class="muted small">โดย ${esc(t.by || "-")} · ${fmtStamp(t.at)}</div></li>`).join("")}</ul>` : ""}</section>`);
}
function openTransfer(j, st) {
  const jEnd = j.endDate || j.startDate;
  const members = (j.employeeIds || []).filter((eid) => empSpan(j, eid));
  if (!members.length) return toast("งานนี้ไม่มีพนักงานให้โอน", "error");
  if (!st) {
    const t0 = today();
    st = { eids: [], date: t0 > j.startDate && t0 <= jEnd ? t0 : jEnd > j.startDate ? addDays(j.startDate, 1) : j.startDate, mode: "new", title: "", type: j.jobType, end: jEnd, q: "", sel: "" };
  }
  const cands = state.jobs.filter((x) => x.id !== j.id && x.jobType !== "วันหยุด" && !["cancelled", "postponed"].includes(x.status) && (x.endDate || x.startDate) >= j.startDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const c = openModal(`<h2>โอนคนไปงานอื่น</h2>
    <p class="small muted">จากงาน: <b>${esc(j.title)}</b> (${fmtRange(j.startDate, j.endDate)})</p>
    <div class="jf-label">1) เลือกคนที่จะโอน</div>
    ${members.map((eid) => `<label class="chk" style="display:block;margin:.25rem 0"><input type="checkbox" data-e="${esc(eid)}" ${st.eids.includes(eid) ? "checked" : ""}> ${esc(empName(eid))}${spanNote(j, eid)}</label>`).join("")}
    <div class="jf-label" style="margin-top:.7rem">2) วันที่เริ่มไปงานใหม่ <span class="muted small">(คนที่เลือกจะอยู่งานนี้ถึงวันก่อนหน้านั้น)</span></div>
    <button type="button" class="datebtn" id="trDateBtn">${esc(dowDate(st.date))}</button>
    <div class="jf-label" style="margin-top:.7rem">3) ไปงานไหน</div>
    <label class="chk"><input type="radio" name="trMode" value="new" ${st.mode === "new" ? "checked" : ""}> สร้างงานใหม่ (งานด่วน/แทรก)</label>
    <div id="trNew" style="margin:.4rem 0 .6rem 1.4rem" ${st.mode === "new" ? "" : "hidden"}>
      <input type="text" id="trTitle" aria-label="ชื่อลูกค้า / ชื่องานใหม่" placeholder="ชื่อลูกค้า / ชื่องานใหม่" value="${esc(st.title)}" style="width:100%;margin-bottom:.4rem">
      <select id="trType" aria-label="ประเภทงานใหม่" style="width:100%;margin-bottom:.4rem">${JOB_TYPES.map((t) => `<option value="${esc(t.name)}" ${t.name === st.type ? "selected" : ""}>${typeEmoji(t.name) ? esc(typeEmoji(t.name)) + " " : ""}${esc(t.name)}</option>`).join("")}</select>
      <div class="small muted" style="margin-bottom:.2rem">วันที่จบงานใหม่</div>
      <button type="button" class="datebtn" id="trEndBtn">${esc(dowDate(st.end))}</button>
    </div>
    <label class="chk"><input type="radio" name="trMode" value="old" ${st.mode === "old" ? "checked" : ""}> งานที่มีอยู่แล้ว</label>
    <div id="trOld" style="margin:.4rem 0 .6rem 1.4rem" ${st.mode === "old" ? "" : "hidden"}>
      <input type="search" id="trQ" aria-label="ค้นหาชื่องาน" placeholder="ค้นหาชื่องาน" value="${esc(st.q)}" style="width:100%;margin-bottom:.4rem">
      <select id="trSel" aria-label="งานปลายทาง" size="6" style="width:100%"></select>
    </div>
    <p id="trErr" class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button class="btn ghost" data-x>ยกเลิก</button><button class="btn primary" id="trOk">โอนคน</button></div>`);
  const capture = () => {
    st.eids = $$("[data-e]", c).filter((x) => x.checked).map((x) => x.dataset.e);
    st.mode = $("input[name=trMode]:checked", c).value;
    st.title = $("#trTitle", c).value; st.type = $("#trType", c).value; st.q = $("#trQ", c).value;
    st.sel = $("#trSel", c).value || st.sel;
  };
  const fillSel = () => {
    const q = $("#trQ", c).value.trim().toLowerCase();
    $("#trSel", c).innerHTML = cands.filter((x) => !q || x.title.toLowerCase().includes(q)).slice(0, 80).map((x) => `<option value="${esc(x.id)}" ${x.id === st.sel ? "selected" : ""}>${esc(tTitle(x))} · ${shortRange(x.startDate, x.endDate)}</option>`).join("") || `<option disabled>ไม่พบงาน</option>`;
  };
  fillSel();
  $("#trQ", c).oninput = fillSel;
  $$("input[name=trMode]", c).forEach((r) => (r.onchange = () => { const nw = $("input[name=trMode]:checked", c).value === "new"; $("#trNew", c).hidden = !nw; $("#trOld", c).hidden = nw; }));
  // เลือกวันที่ด้วยปฏิทินของระบบ (จิ้มครั้งเดียวใช้ค่าทันที) แล้วกลับมาที่หน้าต่างโอนคนพร้อมค่าที่กรอกไว้
  $("#trDateBtn", c).onclick = () => { capture(); openDatePicker({ mode: "single", title: "เลือกวันที่เริ่มไปงานใหม่", start: st.date, min: j.startDate, max: jEnd, onPick: (d) => { st.date = d; if (st.end < d) st.end = d; openTransfer(j, st); }, onCancel: () => openTransfer(j, st) }); };
  $("#trEndBtn", c).onclick = () => { capture(); openDatePicker({ mode: "single", title: "เลือกวันที่จบงานใหม่", start: st.end, min: st.date, onPick: (d) => { st.end = d; openTransfer(j, st); }, onCancel: () => openTransfer(j, st) }); };
  $("[data-x]", c).onclick = closeModal;
  $("#trOk", c).onclick = async (ev) => {
    const err = (m) => { const e = $("#trErr", c); e.textContent = m; e.hidden = false; };
    capture();
    const eids = st.eids, date = st.date, mode = st.mode;
    if (!eids.length) return err("เลือกพนักงานที่จะโอนอย่างน้อย 1 คน");
    if (!date || date < j.startDate || date > jEnd) return err(`วันที่เริ่มต้องอยู่ในช่วงของงานนี้ (${fmtRange(j.startDate, j.endDate)})`);
    let dest = null, title = "", end = "";
    if (mode === "new") {
      title = st.title.trim(); end = st.end;
      if (!title) return err("ใส่ชื่องานใหม่");
      if (!end || end < date) return err("วันที่จบงานใหม่ต้องไม่ก่อนวันที่เริ่ม");
    } else {
      dest = findJob(st.sel);
      if (!dest) return err("เลือกงานปลายทาง");
      if ((dest.endDate || dest.startDate) < date) return err("งานปลายทางจบก่อนวันที่เริ่มโอน — เลือกวันที่หรืองานใหม่");
    }
    ev.target.disabled = true;
    j = findJob(j.id) || j;   // ใช้ข้อมูลล่าสุด เผื่อมีคนแก้ระหว่างเปิดหน้าต่างนี้
    try {
      const at = new Date().toISOString(), by = state.user.name, stamp = { updatedAt: at, updatedBy: by };
      const prevDay = addDays(date, -1);
      let destId, destTitle;
      // 1) ฝั่งงานปลายทาง (ทำก่อน: ถ้าพลาดกลางทาง คนยังอยู่ในงานเดิม ไม่หายไป)
      if (mode === "new") {
        destTitle = title;
        destId = await saveJob(null, {
          title, province: j.province || "", jobType: st.type, docNo: "", status: "planned", startDate: date, endDate: end, departTime: "",
          headcount: eids.length, detail: `ดึงคนจากงาน: ${j.title}`, statusReason: "", employeeIds: eids, urgent: true,
          transfers: [{ dir: "in", date, jobId: j.id, title: j.title, empIds: eids, at, by }], ...stamp, createdAt: at, createdBy: by,
        });
        notifyNewJob(destId, { startDate: date, endDate: end, employeeIds: eids });
      } else {
        destId = dest.id; destTitle = dest.title;
        const ids2 = [...(dest.employeeIds || [])], r2 = { ...(dest.empRanges || {}) };
        const added = [];
        for (const eid of eids) {
          if (ids2.includes(eid)) continue;
          ids2.push(eid); added.push(eid);
          if (date > dest.startDate) r2[eid] = { from: date };
        }
        const d2 = { employeeIds: ids2, empRanges: r2, transfers: [...(dest.transfers || []), { dir: "in", date, jobId: j.id, title: j.title, empIds: eids, at, by }], ...stamp };
        await api.update("jobs", dest.id, d2); Object.assign(dest, d2);
        audit("transfer", dest.id, dest.title, [{ f: "employeeIds", a: "-", b: `รับมาจาก “${j.title}” ตั้งแต่ ${date}: ${eids.map(empName).join(", ")}${added.length < eids.length ? " (บางคนอยู่ในงานนี้อยู่แล้ว)" : ""}` }]);
      }
      // 2) ฝั่งงานเดิม: ตั้งวันจบของคนที่โอน (ถ้าโอนตั้งแต่วันแรกของเขา ให้เอาออกจากงานเดิมเลย)
      let ids = [...(j.employeeIds || [])];
      const ranges = { ...(j.empRanges || {}) };
      for (const eid of eids) {
        const sp = empSpan(j, eid);
        if (!sp || sp.startDate >= date) { ids = ids.filter((x) => x !== eid); delete ranges[eid]; }
        else ranges[eid] = { ...(ranges[eid] || {}), to: prevDay };
      }
      const d1 = { employeeIds: ids, empRanges: ranges, transfers: [...(j.transfers || []), { dir: "out", date, jobId: destId, title: destTitle, empIds: eids, at, by }], ...stamp };
      await api.update("jobs", j.id, d1); Object.assign(j, d1);
      audit("transfer", j.id, j.title, [{ f: "employeeIds", a: `อยู่ในงานนี้ถึง ${prevDay}`, b: `โอนไป “${destTitle}” ตั้งแต่ ${date}: ${eids.map(empName).join(", ")}` }]);
      closeModal(); savedToast(`โอน ${eids.length} คนไป “${destTitle}” แล้ว`); route({ keep: true });
    } catch (ex) { console.error(ex); err("โอนไม่สำเร็จ: " + (ex.code || ex.message) + " (ตรวจดูงานทั้งสองก่อนลองใหม่)"); ev.target.disabled = false; }
  };
}

/* ---------- ประวัติการแก้ไข (แอดมิน) */
// ชื่อผู้ทำรายการยึดตามบัญชีที่ล็อกอินจริง (uid) ไม่ใช่ชื่อที่ส่งมากับบันทึก
const auditRow = (x, withJob, names) => `<li class="audit-row">
  <div><b>${esc(AUDIT_ACTIONS[x.action] || x.action)}</b> · ${esc(names?.get(x.uid) || x.user || "-")} <span class="muted small">(${esc(ROLES[x.role] || x.role || "-")})</span> · <span class="muted small">${fmtStamp(x.at)}</span></div>
  ${withJob ? `<div class="small">${x.jobId ? `<a href="#/job/${esc(x.jobId)}">${esc(x.title || "(ไม่มีชื่อ)")}</a>` : esc(x.title || "")}</div>` : ""}
  ${(x.changes || []).map((c) => `<div class="small audit-ch"><span class="muted">${esc(AUDIT_FIELDS[c.f] || c.f)}:</span> ${esc(c.a)} <b>→</b> ${esc(c.b)}</div>`).join("")}
</li>`;
async function openAuditModal(j) {
  const c = openModal(`<h2>ประวัติการแก้ไข</h2>
    <p class="small"><b>${esc(j.title)}</b></p>
    <p class="muted small">สร้างโดย: ${esc(j.createdBy) || "-"}${j.createdAt ? " · " + fmtStamp(j.createdAt) : ""}<br>แก้ไขล่าสุดโดย: ${esc(j.updatedBy || j.reportedBy) || "-"}${j.updatedAt || j.reportedAt ? " · " + fmtStamp(j.updatedAt || j.reportedAt) : ""}</p>
    <div style="max-height:55vh;overflow:auto"><ul class="audit-list" id="auditList"><li class="muted small">กำลังโหลด…</li></ul></div>
    <div class="form-actions"><button class="btn ghost" data-x>ปิด</button></div>`);
  $("[data-x]", c).onclick = closeModal;
  try {
    const [rows, names] = await Promise.all([api.logs({ jobId: j.id }), userNames()]);
    $("#auditList", c).innerHTML = rows.length ? rows.map((x) => auditRow(x, false, names)).join("") : `<li class="muted small">ยังไม่มีบันทึก (ระบบเริ่มเก็บประวัติตั้งแต่เปิดใช้ฟีเจอร์นี้)</li>`;
  } catch (e) { $("#auditList", c).innerHTML = `<li style="color:var(--bad)">โหลดประวัติไม่สำเร็จ (${esc(e.code || e.message)})</li>`; }
}
async function viewAudit() {
  if (!can.admin()) return denied();
  view.innerHTML = `<a class="back" href="#/users">← กลับ</a><div class="page-head"><h1>บันทึกกิจกรรม</h1></div><p class="muted small">แสดง 200 รายการล่าสุด ว่าใครสร้าง/แก้/ลบงานอะไร (เฉพาะแอดมินเห็น)</p><div class="panel"><ul class="audit-list" id="auditAll"><li class="muted">กำลังโหลด…</li></ul></div>`;
  try {
    const [rows, names] = await Promise.all([api.logs({ max: 200 }), userNames()]);
    $("#auditAll").innerHTML = rows.length ? rows.map((x) => auditRow(x, true, names)).join("") : `<li class="muted">ยังไม่มีบันทึก</li>`;
  } catch (e) { $("#auditAll").innerHTML = `<li style="color:var(--bad)">โหลดไม่สำเร็จ (${esc(e.code || e.message)}) — ตรวจว่าเผยแพร่ Firestore Rules ล่าสุดแล้ว</li>`; }
}

/* ================================================================ 5) พนักงาน */
let empQ = "", showInactive = false, empRank = false;
// เลเวล: จำนวนวันที่ออกงานจริง (งานที่จบแล้ว) → เลเวล พร้อมความคืบหน้าไปเลเวลถัดไป
// วันออกงานของงานหนึ่ง (นับเฉพาะวันที่ผ่านมาแล้วจริง ไม่นับวันนี้และอนาคต) — คืน null ถ้าไม่นับ
function xpDays(j, yesterday, eid) {
  const sp = eid ? empSpan(j, eid) : { startDate: j.startDate, endDate: j.endDate || j.startDate };   // นับตามช่วงที่พนักงานคนนั้นอยู่ในงานจริง (กรณีโอนระหว่างงาน)
  if (!sp || XP_EXCLUDE_TYPES.includes(j.jobType) || ["cancelled", "postponed"].includes(j.status) || sp.startDate > yesterday) return null;
  const end = sp.endDate < yesterday ? sp.endDate : yesterday;
  return jobDates(j).filter((d) => d >= sp.startDate && d <= end).length;
}
// คำนวณเลเวลได้โดยไม่ต้องโหลดงานเก่า: มียอดสะสมของงานก่อนจุดตัด (xpBase) ที่ตรงกับช่วงที่โหลดอยู่
const levelsReady = () => state.fullJobs || (!!state.xpBase && state.xpBase.cutoff === state.jobsCutoff);
// เก็บยอดวันออกงานของงานก่อนจุดตัดไว้ในฐานข้อมูล (เฉพาะแอดมิน) เพื่อให้หน้าพนักงานไม่ต้องโหลดงานเก่าทุกครั้ง
async function buildXpBase(force) {
  if (!can.admin() || !state.fullJobs) return false;
  if (state.xpBase && !force) return false;
  const cutoff = addDays(today(), -365), yesterday = addDays(today(), -1), days = {}, jobs = {};
  for (const j of state.jobs) {
    if (j.startDate >= cutoff) continue;
    for (const eid of j.employeeIds || []) {
      const d = xpDays(j, yesterday, eid);
      if (d == null) continue;
      days[eid] = (days[eid] || 0) + d; jobs[eid] = (jobs[eid] || 0) + 1;
    }
  }
  await api.set("settings", "xpBase", { cutoff, days, jobs, updatedAt: new Date().toISOString() });
  return true;
}
const maybeBuildXpBase = () => { buildXpBase(false).catch((e) => console.warn("xpBase", e)); };
function empLevel(eid) {
  const yesterday = addDays(today(), -1);
  const useBase = !state.fullJobs && levelsReady();
  let days = useBase ? state.xpBase.days?.[eid] || 0 : 0, jobs = useBase ? state.xpBase.jobs?.[eid] || 0 : 0;
  for (const j of state.jobs) {
    if (!(j.employeeIds || []).includes(eid)) continue;
    const d = xpDays(j, yesterday, eid);
    if (d == null) continue;
    days += d; jobs++;
  }
  let i = LEVELS.length - 1;
  while (i > 0 && days < LEVELS[i].min) i--;
  const cur = LEVELS[i], next = LEVELS[i + 1] || null;
  return { days, jobs, ...cur, next, pct: next ? Math.round(((days - cur.min) / (next.min - cur.min)) * 100) : 100 };
}
const tierOf = (lv) => (lv >= 10 ? "t4" : lv >= 7 ? "t3" : lv >= 4 ? "t2" : "t1");
const lvBadge = (L) => `<span class="lv ${tierOf(L.lv)}" title="${esc(L.title)} · ออกงาน ${L.days} วัน"><small>LV</small>${L.lv}</span>`;
// ลิงก์แชร์ของ Google Drive (…/file/d/ID/view) ใช้เป็นรูปตรง ๆ ไม่ได้ → แปลงเป็นลิงก์รูปย่อให้อัตโนมัติ (ไฟล์ต้องแชร์แบบ "ทุกคนที่มีลิงก์")
const photoSrc = (u) => {
  const url = safeUrl(u);
  const m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]+)/);
  return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w400` : url;
};
const avatar = (e, cls = "") => `<span class="avatar ${cls}">${safeUrl(e.photoUrl) ? `<img src="${esc(photoSrc(e.photoUrl))}" alt="">` : esc((e.name || "?").replace(/^(นาย|นางสาว|นาง)/, "").trim().charAt(0))}</span>`;
function viewEmployees() {
  view.innerHTML = `
    <div class="page-head"><h1>พนักงาน</h1>${can.admin() ? `<a class="btn primary" href="#/employee/new">+ เพิ่มพนักงาน</a>` : ""}</div>
    <div class="emp-filters">
      <input id="eq" type="search" aria-label="ค้นหาพนักงาน" placeholder="ค้นหาชื่อ / รหัส / เบอร์โทร" value="${esc(empQ)}">
      <button type="button" class="btn ${empRank ? "primary" : ""}" id="erank">จัดอันดับตามเลเวล</button>
      ${can.admin() ? `<label class="chk"><input type="checkbox" id="einact" ${showInactive ? "checked" : ""}> แสดงคนที่ลาออก</label>` : ""}
    </div>
    <div id="empList"></div>`;
  const render = () => {
    const q = empQ.trim().toLowerCase();
    const list = state.employees.filter((e) => (showInactive || e.active !== false) && (!q || [e.name, e.empCode, e.phone].join(" ").toLowerCase().includes(q)));
    const lv = new Map(list.map((e) => [e.id, empLevel(e.id)]));
    const card = (e, rank) => { const L = lv.get(e.id); return `
        <a class="emp-card ${e.active === false ? "inactive" : ""}" href="#/employee/${esc(e.id)}">${rank ? `<span class="rank-no">${rank}</span>` : ""}${avatar(e)}
          <div class="emp-info"><div><b>${esc(e.name)}</b></div><div class="meta">${esc(e.empCode) || "-"}${e.phone ? " · " + esc(e.phone) : ""}</div>
            <div class="lv-line">แรงค์ ${esc(L.title)} · ${L.days} วัน</div></div>${lvBadge(L)}</a>`; };
    if (empRank) {
      const sorted = [...list].sort((a, b) => lv.get(b.id).days - lv.get(a.id).days || a.name.localeCompare(b.name, "th"));
      $("#empList").innerHTML = sorted.length ? `<p class="muted small" style="margin:.2rem 0 .6rem">เรียงตามจำนวนวันที่ออกงานมาแล้วจริง (นับเฉพาะวันที่ผ่านมาแล้ว ไม่นับวันนี้/งานที่ยังไม่ถึง วันหยุด อบรม ซื้อของ และงานที่ยกเลิก/เลื่อน)</p>
        <div class="emp-grid rank">${sorted.map((e, i) => card(e, i + 1)).join("")}</div>` : `<div class="panel empty">ไม่พบพนักงาน</div>`;
      return;
    }
    const groups = [...TEAMS, ""].map((t) => [t, list.filter((e) => (t ? e.team === t : !TEAMS.includes(e.team)))]).filter(([, l]) => l.length);
    $("#empList").innerHTML = groups.length ? groups.map(([t, l]) => `
      <h2 class="team-title">${esc(t || "ไม่ระบุทีม")} <span class="muted small">(${l.length})</span></h2>
      <div class="emp-grid">${l.map((e) => card(e)).join("")}
      </div>`).join("") : `<div class="panel empty">ไม่พบพนักงาน</div>`;
  };
  $("#erank").addEventListener("click", (ev) => { empRank = !empRank; ev.currentTarget.classList.toggle("primary", empRank); render(); });
  $("#eq").addEventListener("input", (e) => { empQ = e.target.value; render(); });
  $("#einact")?.addEventListener("change", (e) => { showInactive = e.target.checked; render(); });
  render();
}
function trainingCell(t) {
  if (!t || !t.status) return `<span class="t-wait">–</span>`;
  const st = TRAINING_STATUS[t.status] || TRAINING_STATUS.pending;
  let exp = "";
  if (t.expireDate) {
    const left = Math.round((parseIso(t.expireDate) - parseIso(today())) / 864e5);
    exp = `<span class="t-exp ${left < 0 ? "over" : left <= 60 ? "soon" : ""}">${left < 0 ? "หมดอายุ " : "หมด "}${fmtDate(t.expireDate)}</span>`;
  }
  return `<span class="t-${st.cls}" title="${esc(st.label + (t.note ? " — " + t.note : ""))}">${st.icon} ${t.date ? fmtDate(t.date) : esc(t.note || st.label)}</span>${exp}`;
}
function viewEmployeeDetail(id) {
  const e = findEmp(id);
  if (!e) return notFound();
  const jobs = state.jobs.filter((j) => (j.employeeIds || []).includes(id)).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const thisMonth = today().slice(0, 7);
  const daysThisMonth = jobs.filter((j) => !["cancelled", "postponed"].includes(j.status)).reduce((s, j) => s + empDaysInMonth(j, id, thisMonth), 0);
  const tel = (e.phone || "").replace(/[^\d+]/g, "");
  const L = empLevel(id);
  view.innerHTML = `
    <a class="back" href="#/employees">← กลับ</a>
    <section class="panel">
      <div class="profile">${avatar(e, "lg")}
        <div style="flex:1"><h1>${esc(e.name)}</h1><div class="muted">${esc(e.empCode) || "-"} · ${esc(e.team) || "ไม่ระบุทีม"}${e.active === false ? " · <b class='t-bad'>ลาออกแล้ว</b>" : ""}</div></div>
        <div class="actions">
          ${tel ? `<a class="btn" href="tel:${esc(tel)}">โทร</a><a class="btn" href="sms:${esc(tel)}">SMS</a>` : ""}
          ${e.email ? `<a class="btn" href="mailto:${esc(e.email)}">อีเมล</a>` : ""}
          ${can.admin() ? `<a class="btn" href="#/employee/${esc(id)}/edit">แก้ไข</a>` : ""}
        </div>
      </div>
      <div class="lv-panel">${lvBadge(L)}
        <div class="lv-body"><div><b>แรงค์ ${esc(L.title)}</b> <span class="muted">· ออกงานแล้ว ${L.days} วัน (${L.jobs} งาน)</span></div>
          <div class="lv-bar"><i style="width:${L.pct}%"></i></div>
          <div class="muted small">${L.next ? `อีก ${L.next.min - L.days} วัน ถึงเลเวล ${L.next.lv} (แรงค์ ${esc(L.next.title)})` : "ถึงเลเวลสูงสุดแล้ว"}</div></div></div>
      <dl class="grid-dl" style="margin-top:1rem">
        <div><dt>เบอร์โทร</dt><dd>${esc(e.phone) || "-"}</dd></div>
        <div><dt>อีเมล</dt><dd>${esc(e.email) || "-"}</dd></div>
        <div><dt>${state.fullJobs ? "งานทั้งหมด" : "งานที่โหลดไว้"}</dt><dd>${jobs.length} งาน</dd></div>
        <div><dt>วันออกงานเดือนนี้</dt><dd>${daysThisMonth} วัน</dd></div>
      </dl>
    </section>
    <section class="panel"><h2>การอบรม / ใบรับรอง</h2>
      <dl class="grid-dl">${COURSES.map((c) => `<div><dt>${esc(c.name)}</dt><dd>${trainingCell(e.trainings?.[c.key])}</dd></div>`).join("")}</dl>
    </section>
    <section class="panel"><h2>ประวัติงาน</h2>
      ${jobs.length ? `<div class="cards">${jobs.slice(0, 30).map((j) => jobCard(j, true)).join("")}</div>` : `<p class="muted">ยังไม่มีงาน</p>`}
      ${state.fullJobs ? "" : `<p class="muted small">แสดงงานย้อนหลัง 1 ปีและงานล่วงหน้า · <button type="button" class="btn sm" id="empLoadOld">โหลดงานเก่าทั้งหมด</button></p>`}
    </section>`;
  bindJobCards(view, () => route({ keep: true }));
  $("#empLoadOld")?.addEventListener("click", (ev) => { ev.target.disabled = true; ev.target.textContent = "กำลังโหลด…"; ensureFullJobs().then(() => route({ keep: true })).catch(() => { ev.target.textContent = "โหลดไม่สำเร็จ ลองใหม่"; ev.target.disabled = false; }); });
}
function viewEmployeeForm(id) {
  if (!can.admin()) return denied();
  const e = id ? findEmp(id) : null;
  if (id && !e) return notFound();
  view.innerHTML = `
    <a class="back" href="${id ? "#/employee/" + esc(id) : "#/employees"}">← กลับ</a>
    <div class="page-head"><h1>${id ? "แก้ไขพนักงาน" : "เพิ่มพนักงาน"}</h1></div>
    <form id="empForm" class="panel form" novalidate>
      <label class="full">ชื่อ-นามสกุล *<input name="name" required value="${esc(e?.name)}" placeholder="เช่น นายสมชาย ใจดี"></label>
      <label>รหัสพนักงาน<input name="empCode" value="${esc(e?.empCode)}"></label>
      <label>ทีม<select name="team"><option value="">—</option>${TEAMS.map((t) => opt(t, t, e?.team)).join("")}</select></label>
      <label>เบอร์โทร<input name="phone" type="tel" value="${esc(e?.phone)}"></label>
      <label>อีเมล<input name="email" type="email" value="${esc(e?.email)}"></label>
      <label class="full">ลิงก์รูปภาพ<input name="photoUrl" type="url" placeholder="https://" value="${esc(e?.photoUrl)}"></label>
      <label class="chk full"><input type="checkbox" name="active" ${e?.active === false ? "" : "checked"}> ยังทำงานอยู่ (เอาออกเมื่อลาออก — ประวัติงานยังอยู่)</label>
      <p id="formErr" class="form-error full" role="alert" hidden></p>
      <div class="form-actions full">
        ${id ? `<button type="button" class="btn danger" id="delEmp" style="margin-right:auto">ลบ</button>` : ""}
        <a class="btn ghost" href="${id ? "#/employee/" + esc(id) : "#/employees"}">ยกเลิก</a><button class="btn primary">บันทึก</button>
      </div>
    </form>`;
  const f = $("#empForm"), before = e ? { ...e } : null;
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const d = { name: f.name.value.trim(), empCode: f.empCode.value.trim(), team: f.team.value, phone: f.phone.value.trim(), email: f.email.value.trim(), photoUrl: f.photoUrl.value.trim(), active: f.active.checked };
    const p = $("#formErr");
    if (!d.name) { p.textContent = "กรุณากรอกชื่อ"; p.hidden = false; return; }
    if (d.photoUrl && !safeUrl(d.photoUrl)) { p.textContent = "ลิงก์รูปต้องขึ้นต้นด้วย https://"; p.hidden = false; return; }
    await busy($("button.primary", f), async () => {
      const ks = id ? changedKeys(before, d) : null;   // ส่งเฉพาะช่องที่เปลี่ยน
      const nid = id && !ks.length ? id : await saveEmp(id, id ? pickKeys(d, ks) : { ...d, trainings: {} });
      const cur = findEmp(nid); if (cur) Object.assign(cur, d); else state.employees.push({ id: nid, ...d, trainings: {} });
      savedToast("บันทึกแล้ว"); location.hash = "#/employee/" + nid;
    });
  });
  $("#delEmp")?.addEventListener("click", async (ev) => {
    const used = state.jobs.filter((j) => (j.employeeIds || []).includes(id)).length;
    const msg = used ? `${e.name} มีอยู่ใน ${used} งาน ถ้าลบ ชื่อในงานเหล่านั้นจะหายไป แนะนำให้เอาเครื่องหมาย “ยังทำงานอยู่” ออกแทน ต้องการลบจริงหรือไม่?` : `ลบ ${e.name}?`;
    if (!(await confirmBox(msg, "ลบ", { danger: true }))) return;
    await busy(ev.target, async () => { await api.remove("employees", id); if (state.privOk) api.remove("employeePrivate", id).catch((e) => console.warn(e)); state.employees = state.employees.filter((x) => x.id !== id); savedToast("ลบแล้ว"); location.hash = "#/employees"; }, { fail: "ลบไม่สำเร็จ" });
  });
}

/* ================================================================ 7) ผู้ใช้งาน (เฉพาะผู้ดูแลระบบ) */
const USER_ERR = {
  EMAIL_EXISTS: "ชื่อผู้ใช้นี้มีอยู่แล้ว", WEAK_PASSWORD: "รหัสผ่านสั้นเกินไป (อย่างน้อย 6 ตัว)",
  "auth/wrong-password": "รหัสผ่านเดิมไม่ถูกต้อง", "auth/invalid-credential": "รหัสผ่านเดิมไม่ถูกต้อง", "auth/weak-password": "รหัสผ่านใหม่สั้นเกินไป (อย่างน้อย 6 ตัว)",
};
const userErr = (e) => USER_ERR[e.code] || USER_ERR[String(e.message).split(" ")[0]] || (e.code || e.message);
/* ================================================================ ตั้งค่ารายการ (แอดมิน) */
function viewSettings() {
  if (!can.admin()) return denied();
  let sts = Object.entries(STATUSES).map(([key, s]) => ({ key, ...s })), types = JOB_TYPES.map((t) => ({ ...t })), snips = [...DETAIL_SNIPPETS], wash = [...WASH_ITEMS], chems = [...CHEMICALS];
  let icon = state.settings?.icon || "", iconSize = state.settings?.iconSize || 256, iconBg = state.settings?.iconBg || "#ffffff", appName = state.settings?.appName || "";
  const LOCKED = new Set(XP_EXCLUDE_TYPES); // ชื่อที่ระบบใช้คำนวณเลเวล/วันหยุด — เปลี่ยนสีได้ แต่ลบ/เปลี่ยนชื่อไม่ได้
  const sync = () => {
    $$("[data-ti]").forEach((r) => { const t = types[+r.dataset.ti]; t.name = $("[data-tn]", r).value; t.color = $("[data-tc]", r).value; t.emoji = firstGlyph($("[data-te]", r).value); t.hideInList = $("[data-th]", r).checked; });
    $$("[data-sti]").forEach((r) => { const s = sts[+r.dataset.sti]; s.label = $("[data-sn]", r).value; s.color = $("[data-sc]", r).value; s.emoji = firstGlyph($("[data-se]", r).value); });
    $$("[data-si]").forEach((r) => { snips[+r.dataset.si] = $("input", r).value; });
    $$("[data-wi]").forEach((r) => { wash[+r.dataset.wi] = $("input", r).value; });
    $$("[data-ci]").forEach((r) => { chems[+r.dataset.ci] = $("input", r).value; });
    if ($("#appName")) { appName = $("#appName").value; iconBg = $("#iconBg").value; }
  };
  const move = (arr, i, d) => { const j = i + d; if (j >= 0 && j < arr.length) [arr[i], arr[j]] = [arr[j], arr[i]]; };
  function draw() {
    view.innerHTML = `
      <a class="back" href="#/users">← กลับ</a>
      <div class="page-head"><h1>ตั้งค่ารายการ</h1><button class="btn primary" id="setSave">บันทึก</button></div>
      <div class="panel">
        <h2 style="margin-top:0">ประเภทงาน</h2>
        <p class="muted small">ช่องกลาง = อีโมจิที่จะแสดงหน้าชื่องานประเภทนั้น (วางอีโมจิจากที่ไหนก็ได้ จะเว้นว่างก็ได้) · ใช้ในหน้ากรอกแผนงาน สีบนปฏิทิน และตัวกรอง · ถ้าลบหรือเปลี่ยนชื่อประเภท งานเก่าที่ใช้ชื่อเดิมจะยังแสดงและกรองได้ตามปกติ · ติ๊ก "ซ่อนจากข้อมูลรวม" = งานประเภทนั้นจะไม่ขึ้นในหน้าข้อมูลรวม แต่ยังขึ้นบนปฏิทินตามปกติ (เลือกกรองประเภทนั้นในหน้าข้อมูลรวมจะยังเห็น)</p>
        ${types.map((t, i) => `<div class="set-row" data-ti="${i}">
          <input type="color" data-tc value="${esc(t.color)}" aria-label="สี">
          <input type="text" data-te class="emoji-in" value="${esc(t.emoji || "")}" placeholder="🙂" title="อีโมจิหน้าชื่องาน (ไม่ใส่ก็ได้)" aria-label="อีโมจิ">
          <input type="text" data-tn value="${esc(t.name)}" ${LOCKED.has(t.name) ? "readonly" : ""} placeholder="ชื่อประเภทงาน">
          <label class="chk hide-chk" title="ซ่อนงานประเภทนี้จากหน้าข้อมูลรวม (ยังแสดงบนปฏิทินตามปกติ)"><input type="checkbox" data-th ${t.hideInList ? "checked" : ""}> ซ่อนจากข้อมูลรวม</label>
          <button type="button" class="btn sm" data-act="tup" data-i="${i}" aria-label="เลื่อนขึ้น">↑</button>
          <button type="button" class="btn sm" data-act="tdown" data-i="${i}" aria-label="เลื่อนลง">↓</button>
          ${LOCKED.has(t.name) ? `<span class="btn sm" style="visibility:hidden">✕</span>` : `<button type="button" class="btn sm" data-act="tdel" data-i="${i}" aria-label="ลบ">✕</button>`}
        </div>`).join("")}
        <button type="button" class="btn sm" id="tAdd">+ เพิ่มประเภทงาน</button>
        <p class="muted small" style="margin-top:.6rem">ประเภท ${[...LOCKED].map(esc).join(" / ")} ระบบใช้คำนวณเลเวลพนักงาน จึงลบหรือเปลี่ยนชื่อไม่ได้</p>
      </div>
      <div class="panel">
        <h2 style="margin-top:0">สถานะงาน</h2>
        <p class="muted small">ปรับชื่อ สี และอีโมจิ (ช่องกลาง) ของสถานะได้ · เพิ่มสถานะใหม่หรือลบสถานะที่ไม่ใช้ได้ · สถานะ ${CORE_STATUS_KEYS.map((k) => esc(DEFAULT_STATUSES.find((d) => d.key === k).label)).join(" / ")} ระบบใช้ในการทำงาน จึงลบไม่ได้ (แก้ชื่อ/สีได้) · ลบสถานะที่ยังมีงานใช้อยู่ งานนั้นจะแสดง "(สถานะที่ลบแล้ว)" จนกว่าจะแก้ไขงาน</p>
        ${sts.map((s, i) => `<div class="set-row" data-sti="${i}">
          <input type="color" data-sc value="${esc(s.color)}" aria-label="สี">
          <input type="text" data-se class="emoji-in" value="${esc(s.emoji || "")}" placeholder="🙂" title="อีโมจิหน้าชื่อสถานะ (ไม่ใส่ก็ได้)" aria-label="อีโมจิ">
          <input type="text" data-sn value="${esc(s.label)}" placeholder="ชื่อสถานะ">
          <button type="button" class="btn sm" data-act="stup" data-i="${i}" aria-label="เลื่อนขึ้น">↑</button>
          <button type="button" class="btn sm" data-act="stdown" data-i="${i}" aria-label="เลื่อนลง">↓</button>
          ${CORE_STATUS_KEYS.includes(s.key) ? `<span class="btn sm" style="visibility:hidden">✕</span>` : `<button type="button" class="btn sm" data-act="stdel" data-i="${i}" aria-label="ลบ">✕</button>`}
        </div>`).join("")}
        <button type="button" class="btn sm" id="stAdd">+ เพิ่มสถานะ</button>
      </div>
      <div class="panel">
        <h2 style="margin-top:0">รายละเอียดงานที่ทำบ่อย</h2>
        <p class="muted small">แสดงในปุ่ม "เลือกจากรายการงานที่ทำบ่อย" · พิมพ์ __ (ขีดล่างสองตัว) ตรงที่ต้องการให้ช่างใส่ตัวเลขเอง</p>
        ${snips.map((t, i) => `<div class="set-row" data-si="${i}">
          <input type="text" value="${esc(t)}" placeholder="เช่น เปลี่ยนเมมเบรน __ ท่อน">
          <button type="button" class="btn sm" data-act="sup" data-i="${i}" aria-label="เลื่อนขึ้น">↑</button>
          <button type="button" class="btn sm" data-act="sdown" data-i="${i}" aria-label="เลื่อนลง">↓</button>
          <button type="button" class="btn sm" data-act="sdel" data-i="${i}" aria-label="ลบ">✕</button>
        </div>`).join("")}
        <button type="button" class="btn sm" id="sAdd">+ เพิ่มรายการ</button>
      </div>
      <div class="panel">
        <h2 style="margin-top:0">รายการอุปกรณ์ที่ล้าง (สรุปใน Report)</h2>
        <p class="muted small">แสดงเป็นช่องกรอกจำนวน "ตัว" ในหน้า Report · ถ้าลบหรือเปลี่ยนชื่อ ตัวเลขที่เคยบันทึกในงานเก่าจะยังอยู่ครบ</p>
        ${wash.map((t, i) => `<div class="set-row" data-wi="${i}">
          <input type="text" value="${esc(t)}" placeholder="เช่น Condenser">
          <button type="button" class="btn sm" data-act="wup" data-i="${i}" aria-label="เลื่อนขึ้น">↑</button>
          <button type="button" class="btn sm" data-act="wdown" data-i="${i}" aria-label="เลื่อนลง">↓</button>
          <button type="button" class="btn sm" data-act="wdel" data-i="${i}" aria-label="ลบ">✕</button>
        </div>`).join("")}
        <button type="button" class="btn sm" id="wAdd">+ เพิ่มรายการอุปกรณ์</button>
      </div>
      <div class="panel">
        <h2 style="margin-top:0">รายชื่อเคมีที่ใช้ล้าง (เลือกใน Report)</h2>
        <p class="muted small">ช่างเลือกชื่อเคมีจากรายการนี้ แล้วใส่จำนวนลิตรที่ใช้ของอุปกรณ์แต่ละชนิด (ใช้ได้หลายตัวต่อชนิด) · ถ้าลบหรือเปลี่ยนชื่อ ข้อมูลที่เคยบันทึกไว้ในงานเก่าไม่หาย</p>
        ${chems.map((t, i) => `<div class="set-row" data-ci="${i}">
          <input type="text" value="${esc(t)}" placeholder="ชื่อเคมี">
          <button type="button" class="btn sm" data-act="cup" data-i="${i}" aria-label="เลื่อนขึ้น">↑</button>
          <button type="button" class="btn sm" data-act="cdown" data-i="${i}" aria-label="เลื่อนลง">↓</button>
          <button type="button" class="btn sm" data-act="cdel" data-i="${i}" aria-label="ลบ">✕</button>
        </div>`).join("")}
        <button type="button" class="btn sm" id="cAdd">+ เพิ่มเคมี</button>
      </div>
      <div class="panel"><h2>ไอคอนเว็บ (ทางลัดบนมือถือ)</h2>
        <p class="muted small">ใช้เป็นไอคอนแท็บเบราว์เซอร์ และเป็นไอคอนตอนเพิ่มทางลัดหน้าจอมือถือ เลือกรูปโลโก้ (ระบบตัดกลางภาพเป็นสี่เหลี่ยมจัตุรัสให้) · คนที่เพิ่มทางลัดไว้แล้วต้องลบทางลัดเดิมแล้วเพิ่มใหม่ ไอคอนถึงจะเปลี่ยน</p>
        <div style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap">
          <img id="iconPrev" src="${esc(icon || "icons/icon-192.png")}" width="72" height="72" alt="ไอคอน" style="border-radius:16px;border:1px solid var(--line2)">
          <div style="display:grid;gap:.5rem">
            <input type="file" id="iconFile" aria-label="เลือกรูปไอคอน" accept="image/*">
            <label class="small">สีพื้นหลัง (ใช้เมื่อรูปมีส่วนโปร่งใส) <input type="color" id="iconBg" value="${esc(iconBg)}"></label>
            <label class="small">ชื่อใต้ไอคอน <input type="text" id="appName" maxlength="14" value="${esc(appName)}" placeholder="MTVSCHEM"></label>
            <div><button type="button" class="btn sm" id="iconReset">ใช้ไอคอนเริ่มต้น</button> <span class="muted small" id="iconMsg"></span></div>
          </div>
        </div>
      </div>
      <div class="panel" id="privPanel"><h2>ข้อมูลที่ช่างไม่ควรเห็น</h2><div id="privBox" class="small muted">กำลังตรวจ…</div></div>
      <div class="panel"><h2>เลเวลพนักงาน</h2>
        <p class="muted small">ระบบเก็บยอดวันออกงานของงานที่เก่ากว่า 1 ปีไว้ เพื่อให้หน้าพนักงานแสดงเลเวลได้โดยไม่ต้องโหลดงานเก่าทุกครั้ง (ช่วยประหยัดโควตา Firebase)${state.xpBase ? `<br>คำนวณล่าสุด: ${esc(fmtDate((state.xpBase.updatedAt || "").slice(0, 10)))} · นับงานก่อน ${esc(fmtDate(state.xpBase.cutoff))}` : "<br>ยังไม่เคยคำนวณ — จะคำนวณอัตโนมัติเมื่อแอดมินเปิดหน้าพนักงานครั้งแรก"}</p>
        <button type="button" class="btn" id="rebaseBtn">คำนวณยอดเลเวลของงานเก่าใหม่</button>
        <p class="muted small">กดเมื่อมีการแก้ไขงานเก่า หรือเมื่อผ่านไปนานแล้ว (เพื่อเลื่อนจุดตัดให้เป็น 1 ปีล่าสุด) มีผลกับทุกคนหลังโหลดหน้าเว็บใหม่</p>
      </div>
      <div class="form-actions"><button type="button" class="btn ghost" id="setReset">คืนค่าเริ่มต้น</button><button type="button" class="btn primary" id="setSave2">บันทึก</button></div>`;
    $$("[data-act]").forEach((b) => (b.onclick = async () => {
      sync(); const i = +b.dataset.i, a = b.dataset.act;
      if (a === "stdel") {
        const used = state.jobs.filter((j) => j.status === sts[i].key).length;
        if (!(await confirmBox(`ลบสถานะ "${sts[i].label}"${used ? ` (มี ${used} งานใช้อยู่)` : ""}?`, "ลบสถานะ"))) return;
      }
      if (a === "stup") move(sts, i, -1); else if (a === "stdown") move(sts, i, 1); else if (a === "stdel") sts.splice(i, 1); else
      if (a === "tup") move(types, i, -1); else if (a === "tdown") move(types, i, 1); else if (a === "tdel") types.splice(i, 1);
      else if (a === "sup") move(snips, i, -1); else if (a === "sdown") move(snips, i, 1); else if (a === "sdel") snips.splice(i, 1);
      else if (a === "wup") move(wash, i, -1); else if (a === "wdown") move(wash, i, 1); else if (a === "wdel") wash.splice(i, 1);
      else if (a === "cup") move(chems, i, -1); else if (a === "cdown") move(chems, i, 1); else if (a === "cdel") chems.splice(i, 1);
      draw();
    }));
    $("#stAdd").onclick = () => { sync(); sts.push({ key: "s_" + Math.random().toString(36).slice(2, 8), label: "", color: "#0e7490", emoji: "" }); draw(); $$("[data-sn]").pop().focus(); };
    $("#tAdd").onclick = () => { sync(); types.push({ name: "", color: "#475569", emoji: "" }); draw(); $$("[data-tn]").pop().focus(); };
    $("#cAdd").onclick = () => { sync(); chems.push(""); draw(); $$("[data-ci] input").pop().focus(); };
    $("#wAdd").onclick = () => { sync(); wash.push(""); draw(); $$("[data-wi] input").pop().focus(); };
    $("#sAdd").onclick = () => { sync(); snips.push(""); draw(); $$("[data-si] input").pop().focus(); };
    $("#iconFile").onchange = async (ev) => {
      const f = ev.target.files[0]; ev.target.value = "";
      if (!f) return;
      sync();
      try { const r = await makeIcon(f, iconBg); icon = r.data; iconSize = r.size; draw(); $("#iconMsg").textContent = "เลือกรูปแล้ว กด บันทึก เพื่อใช้งาน"; }
      catch (e) { toast(e.message || "ใช้รูปนี้ไม่ได้", "error"); }
    };
    $("#iconReset").onclick = () => { sync(); icon = ""; draw(); $("#iconMsg").textContent = "จะกลับเป็นไอคอนเริ่มต้นเมื่อกด บันทึก"; };
    $("#rebaseBtn").onclick = async (ev) => {
      const b = ev.target; b.disabled = true; b.textContent = "กำลังคำนวณ…";
      try { await ensureFullJobs(); await buildXpBase(true); toast("คำนวณแล้ว (มีผลเต็มที่หลังโหลดหน้าเว็บใหม่)"); }
      catch (e) { toast("คำนวณไม่สำเร็จ: " + (e.code || e.message)); }
      b.disabled = false; b.textContent = "คำนวณยอดเลเวลของงานเก่าใหม่";
    };
    $("#setReset").onclick = async () => {
      if (!(await confirmBox("คืนรายการทั้งหมดเป็นค่าเริ่มต้น? (ต้องกดบันทึกอีกครั้งจึงจะมีผลจริง)", "คืนค่า"))) return;
      sts = DEFAULT_STATUSES.map((s) => ({ ...s })); types = DEFAULT_JOB_TYPES.map((t) => ({ ...t })); snips = [...DEFAULT_SNIPPETS]; wash = [...DEFAULT_WASH_ITEMS]; chems = []; draw();
    };
    drawPrivBox();
    $$("#setSave, #setSave2").forEach((b) => (b.onclick = () => save(b)));
  }
  async function save(btn) {
    sync();
    const ty = types.map((t) => ({ name: t.name.trim(), color: t.color, emoji: t.emoji || "", hideInList: !!t.hideInList })), sn = snips.map((x) => x.trim()).filter(Boolean), wn = [...new Set(wash.map((x) => x.trim()).filter(Boolean))], cn = [...new Set(chems.map((x) => x.trim()).filter(Boolean))];
    const stv = sts.map((s) => ({ key: s.key, label: s.label.trim(), color: s.color, emoji: s.emoji || "" }));
    if (stv.some((s) => !s.label)) return toast("ชื่อสถานะห้ามว่าง", "error");
    if (new Set(stv.map((s) => s.label)).size !== stv.length) return toast("มีชื่อสถานะซ้ำกัน", "error");
    if (!ty.length || ty.some((t) => !t.name)) return toast("ชื่อประเภทงานห้ามว่าง", "error");
    if (new Set(ty.map((t) => t.name)).size !== ty.length) return toast("มีชื่อประเภทงานซ้ำกัน", "error");
    const names = new Set(ty.map((t) => t.name));
    // ประเภทเดิมที่ถูกลบ/เปลี่ยนชื่อ → เก็บเป็นประเภทเก่า เพื่อให้งานเก่ายังมีสีและกรองได้
    const legacy = [...LEGACY_JOB_TYPES, ...JOB_TYPES].filter((t) => !names.has(t.name)).map((t) => ({ name: t.name, color: t.color, emoji: t.emoji || "" }));
    await busy(btn, async () => {
      const data = { statuses: stv, jobTypes: ty, snippets: sn, washItems: wn, chemicals: cn, legacyTypes: legacy, icon, iconSize, iconBg, appName: appName.trim(), updatedAt: new Date().toISOString(), updatedBy: state.user.name };
      await api.set("settings", "lists", data);
      state.settings = { id: "lists", ...data }; applySettings(state.settings); applyAppIcon(state.settings);
      savedToast("บันทึกการตั้งค่าแล้ว"); location.hash = "#/users";
    });
  }
  draw();
}

/* ย้ายเบอร์โทร/อีเมล/ใบรับรอง และต้นทุนงานของเดิม ออกจากเอกสารที่ช่างอ่านได้ (ทำครั้งเดียว กดซ้ำได้) */
const legacyEmps = () => empBase.filter((e) => PRIV_FIELDS.some((k) => k in e));
const legacyCosts = () => state.jobs.filter((j) => "estCost" in j);
function drawPrivBox() {
  const box = $("#privBox"); if (!box) return;
  if (!state.privOk) { box.innerHTML = `ยังใช้ที่เก็บแบบเดิม: เผยแพร่ไฟล์ <b>firestore.rules</b> ล่าสุดใน Firebase Console แล้วเปิดหน้านี้ใหม่ เพื่อแยกเบอร์โทร อีเมล ใบรับรอง และต้นทุนงาน ไม่ให้บัญชีช่างอ่านได้`; return; }
  const ne = legacyEmps().length;
  box.innerHTML = `เบอร์โทร อีเมล ใบรับรอง และต้นทุนงาน เก็บแยกไว้ให้เฉพาะแอดมินและหัวหน้างานอ่านได้ · พนักงานที่ยังไม่ย้าย <b>${ne}</b> คน<br>งานเก่าที่มีต้นทุน: ระบบจะตรวจให้เมื่อกดปุ่ม
    <div style="margin:.6rem 0"><button type="button" class="btn" id="privGo">ย้ายข้อมูลเดิม</button></div><p id="privProg" role="status"></p>`;
  $("#privGo").onclick = async () => {
    if (navigator.onLine === false) return toast("ต้องมีอินเทอร์เน็ตจึงจะย้ายข้อมูลได้", "error");
    if (!(await confirmBox("ระบบจะดาวน์โหลดไฟล์สำรองให้ก่อน แล้วย้ายข้อมูลไปที่เก็บใหม่ ระหว่างนี้อย่าปิดหน้าเว็บ", "เริ่มย้าย"))) return;
    const b = $("#privGo"), prog = $("#privProg"); b.disabled = true;
    try {
      prog.textContent = "กำลังสำรองข้อมูล…";
      await ensureFullJobs();
      downloadJson(await buildBackup(), "mtvschem-before-move");
      const emps = legacyEmps(), jobs = legacyCosts(), total = emps.length + jobs.length; let n = 0;
      // เขียนที่ใหม่ให้สำเร็จก่อน แล้วค่อยลบจากที่เดิม · ค่าที่ย้ายไปแล้วไม่ถูกทับด้วยค่าเก่า
      for (const e of emps) {
        const old = pickKeys(e, PRIV_FIELDS), have = empPriv.get(e.id) || {};
        await api.merge("employeePrivate", e.id, { ...old, ...pickKeys(have, PRIV_FIELDS) });
        if (api.lastQueued()) throw new Error("สัญญาณขาดระหว่างย้าย กดย้ายอีกครั้งเมื่อมีสัญญาณ");
        await api.dropFields("employees", e.id, Object.keys(old));
        prog.textContent = `กำลังย้าย… ${++n}/${total}`;
      }
      for (const j of jobs) {
        const have = await api.get("jobCosts", j.id);
        if (!have && j.estCost != null) await api.set("jobCosts", j.id, { estCost: j.estCost, updatedAt: new Date().toISOString(), updatedBy: state.user.name });
        if (api.lastQueued()) throw new Error("สัญญาณขาดระหว่างย้าย กดย้ายอีกครั้งเมื่อมีสัญญาณ");
        await api.dropFields("jobs", j.id, ["estCost"]);
        prog.textContent = `กำลังย้าย… ${++n}/${total}`;
      }
      costCache.clear();
      audit("restore", "", `ย้ายข้อมูลส่วนตัว ${emps.length} คน / ต้นทุน ${jobs.length} งาน ไปที่เก็บแยก`, []);
      prog.textContent = total ? `ย้ายเสร็จแล้ว: พนักงาน ${emps.length} คน · ต้นทุน ${jobs.length} งาน` : "ไม่มีข้อมูลที่ต้องย้ายแล้ว";
    } catch (ex) { console.error(ex); prog.textContent = `หยุดกลางคัน: ${errText(ex)} (ข้อมูลไม่หาย กดย้ายอีกครั้งเพื่อทำต่อ)`; }
    b.disabled = false;
  };
}
// สำรองข้อมูลทั้งระบบเป็นไฟล์ JSON ลงเครื่อง (ไม่มีรหัสผ่าน — รหัสผ่านอยู่ที่ระบบล็อกอินของ Firebase ไม่ได้อยู่ในข้อมูลนี้)
async function buildBackup() {
  await ensureFullJobs();
  const users = await api.list("users");
  const costs = state.privOk ? await api.list("jobCosts") : [];
  let logs = [];
  try { logs = await api.logs({ max: 1000 }); } catch (e) { console.warn("backup: logs skipped", e); }
  return {
    app: "mtvschem-sch", version: 2, exportedAt: new Date().toISOString(), exportedBy: state.user.name,
    counts: { jobs: state.jobs.length, jobCosts: costs.length, employees: state.employees.length, announcements: state.announcements.length, users: users.length, auditLogs: logs.length },
    jobs: state.jobs, jobCosts: costs, employees: state.employees, announcements: state.announcements,
    settings: [state.settings, state.xpBase].filter(Boolean),
    users: users.map(({ password, ...u }) => u), auditLogs: logs,   // ตัดรหัสผ่าน (มีเฉพาะโหมดทดลอง) ออก
  };
}
function downloadJson(data, prefix) {
  const d = new Date(), name = `${prefix}-${isoOf(d)}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return name;
}
// ตั้งรหัสผ่านใหม่ให้ผู้ใช้ (แอดมิน) ผ่าน apps-script/notify.gs
async function resetPassword(uid, password) {
  if (MODE === "demo") return api.setPassword(uid, password);
  const res = await fetch(NOTIFY_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "resetPassword", idToken: await api.getIdToken(), uid, password }), redirect: "follow" });
  const r = await res.json();
  if (!r.ok) throw new Error(r.error === "bad job" ? "ยังไม่ได้อัปเดต Apps Script (notify.gs) เป็นเวอร์ชันล่าสุด" : r.error === "unauthorized" ? "บัญชีนี้ไม่มีสิทธิ์" : r.error || "ไม่ทราบสาเหตุ");
}

async function viewUsers() {
  if (!can.admin()) return denied();
  view.innerHTML = `<div class="empty">กำลังโหลด…</div>`;
  let users;
  try { users = await api.list("users"); } catch (e) { view.innerHTML = `<div class="panel empty">โหลดรายชื่อผู้ใช้ไม่สำเร็จ (${esc(e.code || e.message)})</div>`; return; }
  usersCache = users;
  users.sort((a, b) => (a.username || "").localeCompare(b.username || ""));
  const empName = (id) => findEmp(id)?.name || "";
  view.innerHTML = `
    <div class="page-head"><h1>ผู้ใช้งานระบบ</h1><div class="actions"><a class="btn" href="#/settings">ตั้งค่ารายการ</a> <a class="btn" href="#/audit">บันทึกกิจกรรม</a> <button type="button" class="btn" id="backupBtn">สำรองข้อมูล</button> <button type="button" class="btn" id="restoreBtn">กู้คืนจากไฟล์</button><input type="file" id="restoreFile" accept=".json,application/json" hidden> <a class="btn" href="#/import">นำเข้าข้อมูลเก่า</a> <button class="btn primary" id="uAdd">+ เพิ่มผู้ใช้</button></div></div>
    <div class="panel">
      ${users.map((u) => `
        <div class="emp-row" style="justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div><b>${esc(u.name || "-")}</b> <span class="muted">(${esc(u.username || u.id)})</span>
            <div class="muted">${esc(ROLES[u.role] || u.role)}${u.employeeId && empName(u.employeeId) ? " · " + esc(empName(u.employeeId)) : ""}${u.active === false ? ' · <b style="color:var(--bad)">ปิดการใช้งาน</b>' : ""}</div></div>
          <button class="btn sm" data-edit="${esc(u.id)}">แก้ไข</button>
        </div>`).join("") || `<div class="empty">ยังไม่มีผู้ใช้</div>`}
    </div>
    <p class="muted" style="margin-top:10px">ผู้ใช้ลืมรหัสผ่าน: กด แก้ไข ที่ชื่อผู้ใช้ แล้วเลือก "ตั้งรหัสผ่านใหม่"</p>`;
  $("#backupBtn").onclick = (ev) => busy(ev.target, async () => {
    toast("กำลังรวบรวมข้อมูล…");
    const data = await buildBackup();
    const name = downloadJson(data, "mtvschem-backup");
    audit("backup", "", `สำรองข้อมูล ${data.counts.jobs} งาน / ${data.counts.employees} พนักงาน`, []);
    toast(`สำรองข้อมูลแล้ว: ${name}`);
  }, { fail: "สำรองข้อมูลไม่สำเร็จ" });
  // กู้คืนจากไฟล์สำรอง: เขียนเอกสารกลับตามไอดีเดิม (แก้ที่ถูกแก้ผิดกลับ + สร้างงานที่ถูกลบกลับมา) ไม่ลบข้อมูลที่ไม่อยู่ในไฟล์
  $("#restoreBtn").onclick = () => $("#restoreFile").click();
  $("#restoreFile").onchange = async (ev) => {
    const file = ev.target.files[0]; ev.target.value = "";
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { return toast("อ่านไฟล์ไม่ได้ (ต้องเป็นไฟล์ที่สำรองจากระบบนี้)", "error"); }
    if (data?.app !== "mtvschem-sch" || !Array.isArray(data.jobs) || !Array.isArray(data.employees)) return toast("ไฟล์นี้ไม่ใช่ไฟล์สำรองของระบบนี้", "error");
    const groups = [
      ["jobs", "งาน", data.jobs, "jobs"], ["jobCosts", "ต้นทุนงาน", state.privOk ? data.jobCosts || [] : [], "jobCosts"], ["employees", "พนักงาน", data.employees, "employees"],
      ["announcements", "ประกาศ", data.announcements || [], "announcements"], ["settings", "ตั้งค่ารายการ/ยอดเลเวล", data.settings || [], "settings"],
    ];
    const c = openModal(`<h2>กู้คืนจากไฟล์สำรอง</h2>
      <p class="small muted">ไฟล์: ${esc(file.name)}<br>สำรองเมื่อ ${fmtStamp(data.exportedAt)} โดย ${esc(data.exportedBy || "-")}</p>
      <p class="small">เลือกสิ่งที่จะกู้คืน:</p>
      ${groups.map(([k, label, arr]) => `<label class="chk" style="display:block;margin:.3rem 0"><input type="checkbox" data-g="${k}" ${arr.length ? "checked" : "disabled"}> ${label} (${arr.length} รายการ)</label>`).join("")}
      <p class="small" style="color:var(--bad)">รายการที่มีไอดีตรงกัน จะถูกเขียนทับด้วยค่าในไฟล์ · งานที่ถูกลบไปจะถูกสร้างกลับมา · รายการที่ไม่อยู่ในไฟล์จะไม่ถูกลบ · ไม่กู้คืนรายชื่อผู้ใช้/รหัสผ่านและบันทึกกิจกรรม<br>ก่อนกู้คืน ระบบจะดาวน์โหลดไฟล์สำรองของข้อมูลปัจจุบันให้ก่อนอัตโนมัติ</p>
      <p id="restoreProg" class="small muted"></p>
      <div class="form-actions"><button class="btn ghost" data-x>ยกเลิก</button><button class="btn primary" data-ok>กู้คืนเลย</button></div>`);
    $("[data-x]", c).onclick = closeModal;
    $("[data-ok]", c).onclick = async () => {
      const picked = groups.filter(([k]) => $(`[data-g=${k}]`, c)?.checked);
      if (!picked.length) return toast("ยังไม่ได้เลือกรายการ", "error");
      if (navigator.onLine === false) return toast("ต้องมีอินเทอร์เน็ตจึงจะกู้คืนได้", "error");
      const total = picked.reduce((n, g) => n + g[2].length, 0);
      if (!(await confirmBox(`กู้คืน ${total} รายการจากไฟล์นี้? ข้อมูลที่ไอดีตรงกันจะถูกเขียนทับ`, "กู้คืน"))) return;
      // หน้าต่างยืนยันใช้กล่องเดียวกับหน้าต่างเลือกไฟล์ (ของเดิมถูกแทนที่ไปแล้ว) จึงเปิดหน้าต่างความคืบหน้าใหม่
      const pc = openModal(`<h2>กู้คืนข้อมูล</h2><p id="restoreProg" role="status"></p><div class="form-actions" hidden><button type="button" class="btn primary" data-x>ปิด</button></div>`);
      const prog = $("#restoreProg", pc), acts = $(".form-actions", pc);
      $("[data-x]", pc).onclick = closeModal;
      let n = 0;
      try {
        prog.textContent = "กำลังสำรองข้อมูลปัจจุบันก่อนกู้คืน…";
        downloadJson(await buildBackup(), "mtvschem-before-restore");
        for (const [, label, arr, col] of picked) {
          for (let i = 0; i < arr.length; i += 8) {
            await Promise.all(arr.slice(i, i + 8).map(async ({ id, ...rest }) => { if (id) await restoreDoc(col, id, rest); n++; }));
            prog.textContent = `กำลังกู้คืน${label}… ${n}/${total}`;
          }
        }
        audit("restore", "", `กู้คืนจากไฟล์ ${file.name}: ${picked.map(([, l, a]) => `${l} ${a.length}`).join(", ")}`, []);
        prog.textContent = `กู้คืนสำเร็จ ${n} รายการ`; toast(`กู้คืนแล้ว ${n} รายการ`);
      } catch (ex) {
        console.error(ex);
        prog.textContent = "กู้คืนไม่สำเร็จ: " + (ex.code || ex.message) + (n ? ` (เขียนไปแล้ว ${n} จาก ${total} รายการ เลือกไฟล์เดิมแล้วกู้คืนใหม่ได้)` : " (ยังไม่มีข้อมูลถูกเปลี่ยน)");
        toast("กู้คืนไม่สำเร็จ", "error");
      } finally { acts.hidden = false; }
    };
  };
  // พนักงาน: แยกข้อมูลส่วนตัวไปที่เก็บใหม่ถ้าเปิดใช้แล้ว
  async function restoreDoc(col, id, rest) {
    if (col === "employees" && state.privOk) {
      await api.merge("employeePrivate", id, pickKeys(rest, PRIV_FIELDS));
      rest = Object.fromEntries(Object.entries(rest).filter(([k]) => !PRIV_FIELDS.includes(k)));
    }
    await api.set(col, id, rest);
    if (col === "jobCosts" || col === "jobs") costCache.delete(id);
  }
  const roleOpts = (sel) => Object.entries(ROLES).map(([k, v]) => opt(k, v, sel)).join("");
  const empOpts = (sel) => `<option value="">— ไม่ผูกกับพนักงาน —</option>` + activeEmps().map((e) => opt(e.id, e.name, sel)).join("");
  function form(u) {
    const isNew = !u, self = u && u.id === state.user.uid;
    const c = openModal(`<h2>${isNew ? "เพิ่มผู้ใช้" : "แก้ไขผู้ใช้"}</h2>
      <form id="uForm" class="jf" style="max-width:none">
        <label>ชื่อผู้ใช้ (สำหรับล็อกอิน)<input name="username" value="${esc(u?.username || "")}" ${isNew ? "" : "disabled"} required pattern="[A-Za-z0-9._\\-]+" autocapitalize="none" autocomplete="off" placeholder="เช่น somchai"></label>
        ${isNew ? `<label>รหัสผ่าน (อย่างน้อย 6 ตัว)<input name="password" type="text" required minlength="6" autocomplete="off"></label>` : ""}
        <label>ชื่อที่แสดง<input name="name" value="${esc(u?.name || "")}" required></label>
        <label>สิทธิ์ (role)<select name="role" ${self ? "disabled" : ""}>${roleOpts(u?.role || "staff")}</select></label>
        <label>ผูกกับพนักงาน (ใช้กับตัวกรอง "งานของฉัน")<select name="employeeId">${empOpts(u?.employeeId)}</select></label>
        ${isNew || self ? "" : `<label class="chk"><input type="checkbox" name="active" ${u.active === false ? "" : "checked"}> เปิดใช้งานบัญชี</label><button type="button" class="btn" id="uReset">ตั้งรหัสผ่านใหม่</button>`}
        <div class="muted" style="font-size:.85rem">แอดมิน = ทุกอย่าง · หัวหน้างาน = กรอก/แก้แผนงาน · ช่าง = ดูแผนงานอย่างเดียว</div>
        <div class="form-actions"><button type="button" class="btn ghost" data-x>ยกเลิก</button><button class="btn primary" type="submit">บันทึก</button></div>
      </form>`);
    $("[data-x]", c).onclick = closeModal;
    $("#uReset", c)?.addEventListener("click", () => resetForm(u));
    $("#uForm", c).onsubmit = (ev) => {
      ev.preventDefault();
      const f = ev.target, btn = $("button[type=submit]", f);
      busy(btn, async () => {
        const profile = { name: f.name.value.trim(), role: self ? u.role : f.role.value, employeeId: f.employeeId.value || null };
        try {
          if (isNew) await api.createUser(f.username.value.trim().toLowerCase(), f.password.value, profile);
          else await api.update("users", u.id, { ...profile, ...(f.active ? { active: f.active.checked } : {}) });
        } catch (e) { toast("ไม่สำเร็จ: " + userErr(e), "error"); return; }
        closeModal(); savedToast("บันทึกแล้ว"); usersCache = plannerList = null; viewUsers();
      });
    };
  }
  function resetForm(u) {
    const c = openModal(`<h2>ตั้งรหัสผ่านใหม่</h2><p>${esc(u.name || "-")} <span class="muted">(${esc(u.username || u.id)})</span></p>
      <form id="rpForm" class="jf"><label>รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)<input name="pw" type="text" required minlength="6" maxlength="60" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
        <p class="muted small">แจ้งรหัสนี้ให้ผู้ใช้โดยตรง และให้เปลี่ยนเองหลังเข้าระบบ · เครื่องที่ล็อกอินค้างไว้จะต้องล็อกอินใหม่</p>
        <div class="form-actions"><button type="button" class="btn ghost" data-x>ยกเลิก</button><button class="btn primary" type="submit">ตั้งรหัสผ่าน</button></div></form>`);
    $("[data-x]", c).onclick = closeModal;
    $("#rpForm", c).onsubmit = (ev) => {
      ev.preventDefault();
      busy($("button[type=submit]", c), async () => {
        await resetPassword(u.id, ev.target.pw.value);
        audit("password", "", `ตั้งรหัสผ่านใหม่ให้ ${u.name || u.username}`, []);
        closeModal(); toast("ตั้งรหัสผ่านใหม่แล้ว");
      }, { fail: "ตั้งรหัสผ่านไม่สำเร็จ" });
    };
  }
  $("#uAdd").onclick = () => form(null);
  $$("[data-edit]").forEach((b) => (b.onclick = () => form(users.find((x) => x.id === b.dataset.edit))));
}

// เปลี่ยนรหัสผ่านของตัวเอง
function openChangePassword() {
  const c = openModal(`<h2>เปลี่ยนรหัสผ่าน</h2>
    <form id="pwForm" class="jf" style="max-width:none">
      <label>รหัสผ่านเดิม<input name="cur" type="password" required autocomplete="current-password"></label>
      <label>รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)<input name="nw" type="password" required minlength="6" autocomplete="new-password"></label>
      <div class="form-actions"><button type="button" class="btn ghost" data-x>ยกเลิก</button><button class="btn primary" type="submit">เปลี่ยนรหัสผ่าน</button></div>
    </form>`);
  $("[data-x]", c).onclick = closeModal;
  $("#pwForm", c).onsubmit = (ev) => {
    ev.preventDefault();
    const f = ev.target;
    busy($("button[type=submit]", f), async () => {
      try { await api.changePassword(f.cur.value, f.nw.value); } catch (e) { toast("ไม่สำเร็จ: " + userErr(e), "error"); return; }
      closeModal(); toast("เปลี่ยนรหัสผ่านแล้ว");
    });
  };
}
/* ================================================================ 8) นำเข้าข้อมูลเก่า (เฉพาะผู้ดูแลระบบ) */
function viewImport() {
  if (!can.admin()) return denied();
  view.innerHTML = `
    <div class="page-head"><h1>นำเข้าข้อมูลเก่า</h1><a class="btn" href="#/users">กลับ</a></div>
    <div class="panel">
      <p>เลือกไฟล์ <b>mtvschem-import.json</b> (ไฟล์ที่ได้จากการแปลง Excel เดิม) ระบบจะแสดงสรุปก่อน แล้วค่อยกดนำเข้า</p>
      <p class="muted">นำเข้าซ้ำได้ปลอดภัย — งานที่เคยนำเข้าแล้วจะถูกข้าม ไม่เพิ่มซ้ำ</p>
      <input type="file" id="impFile" aria-label="เลือกไฟล์นำเข้า" accept=".json,application/json">
      <div id="impOut" style="margin-top:14px"></div>
    </div>`;
  const out = $("#impOut");
  $("#impFile").onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); if (!Array.isArray(data.jobs) || !Array.isArray(data.employees)) throw new Error("bad"); }
    catch { out.innerHTML = `<p style="color:var(--bad)">ไฟล์ไม่ถูกต้อง (ต้องเป็นไฟล์ mtvschem-import.json)</p>`; return; }
    const nameKey = (n) => String(n || "").replace(/\s+/g, " ").trim();
    const have = new Map(state.employees.map((e) => [nameKey(e.name), e.id]));
    const newEmps = data.employees.filter((e) => !have.has(nameKey(e.name)));
    const doneKeys = new Set(state.jobs.map((j) => j.importKey).filter(Boolean));
    const newJobs = data.jobs.filter((j) => !doneKeys.has(j.importKey));
    const dates = data.jobs.map((j) => j.startDate).sort();
    out.innerHTML = `
      <table class="tbl" style="max-width:420px"><tbody>
        <tr><td>พนักงานที่จะเพิ่ม</td><td><b>${newEmps.length}</b> <span class="muted">(มีในระบบแล้ว ${data.employees.length - newEmps.length})</span></td></tr>
        <tr><td>งานที่จะเพิ่ม</td><td><b>${newJobs.length}</b> <span class="muted">(เคยนำเข้าแล้ว ${data.jobs.length - newJobs.length})</span></td></tr>
        <tr><td>ช่วงวันที่</td><td>${esc(fmtDate(dates[0]))} – ${esc(fmtDate(dates[dates.length - 1]))}</td></tr>
      </tbody></table>
      <div style="margin-top:12px"><button class="btn primary" id="impGo" ${newJobs.length || newEmps.length ? "" : "disabled"}>เริ่มนำเข้า</button></div>
      <div id="impProg" class="muted" style="margin-top:10px"></div>`;
    $("#impGo").onclick = async (e2) => {
      const btn = e2.target, prog = $("#impProg");
      btn.disabled = true; $("#impFile").disabled = true;
      const total = newEmps.length + newJobs.length; let n = 0;
      const tick = () => { prog.textContent = `กำลังนำเข้า… ${n} / ${total}  (อย่าปิดหน้านี้)`; };
      const pool = async (items, fn, size = 8) => { for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(async (x) => { await fn(x); n++; tick(); })); };
      try {
        tick();
        await pool(newEmps, async (e) => {
          const nid = await saveEmp(null, { name: nameKey(e.name), empCode: e.empCode || "", team: e.team || "", phone: e.phone || "", email: "", photoUrl: "", active: e.active !== false, trainings: {} });
          have.set(nameKey(e.name), nid);
        });
        const stamp = new Date().toISOString();
        await pool(newJobs, async (j) => {
          const { employees, ...rest } = j;
          await api.add("jobs", { ...rest, employeeIds: [...new Set((employees || []).map((nm) => have.get(nameKey(nm))).filter(Boolean))], createdAt: stamp, createdBy: "นำเข้าจาก Excel" });
        });
        audit("import", "", `นำเข้า ${newJobs.length} งาน / ${newEmps.length} พนักงาน`, []);
        prog.innerHTML = `<b style="color:var(--ok)">นำเข้าเสร็จแล้ว</b> เพิ่มพนักงาน ${newEmps.length} คน และงาน ${newJobs.length} รายการ · <a href="#/jobs">ดูข้อมูลรวม</a>`;
      } catch (ex) {
        console.error(ex);
        prog.innerHTML = `<b style="color:var(--bad)">หยุดกลางคัน (${esc(ex.code || ex.message)})</b> นำเข้าไปแล้ว ${n} รายการ — เลือกไฟล์ใหม่อีกครั้งแล้วกดนำเข้า ระบบจะทำต่อจากที่ค้างไว้`;
        btn.disabled = false; $("#impFile").disabled = false;
      }
    };
  };
}
/* ================================================================ 6) สถานะการอบรม */
function viewTrainings() {
  const emps = activeEmps();
  const editable = can.admin();
  const passedCount = (k) => emps.filter((e) => e.trainings?.[k]?.status === "passed" && !(e.trainings[k].expireDate && e.trainings[k].expireDate < today())).length;
  const expiring = [];
  emps.forEach((e) => COURSES.forEach((c) => {
    const t = e.trainings?.[c.key];
    if (t?.expireDate) {
      const left = Math.round((parseIso(t.expireDate) - parseIso(today())) / 864e5);
      if (left <= 60) expiring.push({ e, c, left, t });
    }
  }));
  expiring.sort((a, b) => a.left - b.left);
  view.innerHTML = `
    <div class="page-head"><h1>สถานะการอบรม</h1>${editable ? `<span class="muted small">คลิกที่ช่องเพื่อแก้ไข</span>` : ""}</div>
    ${expiring.length ? `<div class="alert" style="margin:0 0 1rem"><b>ใบรับรองหมดอายุ / ใกล้หมดอายุ (60 วัน):</b><br>
      ${expiring.map(({ e, c, left, t }) => `${esc(e.name)} — ${esc(c.name)} (${left < 0 ? "หมดแล้ว" : "เหลือ " + left + " วัน"}, ${fmtDate(t.expireDate)})`).join("<br>")}</div>` : ""}
    <div class="table-wrap" tabindex="0" role="region" aria-label="ตารางสถานะการอบรม"><table class="tr">
      <thead><tr><th>รายชื่อพนักงาน</th>${COURSES.map((c) => `<th>${esc(c.name)}</th>`).join("")}</tr></thead>
      <tbody>${emps.map((e) => `<tr><th><a href="#/employee/${esc(e.id)}">${esc(e.name)}</a></th>${COURSES.map((c) =>
        `<td class="cell ${editable ? "editable" : ""}" data-e="${esc(e.id)}" data-c="${c.key}">${editable ? `<button type="button" class="cell-btn"><span class="sr-only">แก้ไข ${esc(c.name)} ของ ${esc(e.name)}: </span>${trainingCell(e.trainings?.[c.key])}</button>` : trainingCell(e.trainings?.[c.key])}</td>`).join("")}</tr>`).join("")}</tbody>
      <tfoot><tr><th>ผ่าน (ยังไม่หมดอายุ)</th>${COURSES.map((c) => `<td>${passedCount(c.key)} / ${emps.length}</td>`).join("")}</tr></tfoot>
    </table></div>
    <p class="muted small" style="margin-top:.8rem">${Object.values(TRAINING_STATUS).map((s) => `<span class="t-${s.cls}">${s.icon}</span> ${s.label}`).join(" &nbsp; ")}</p>`;
  if (editable) $$("td.cell").forEach((td) => ($("button", td).onclick = () => trainingForm(td.dataset.e, td.dataset.c)));
}
function trainingForm(eid, key) {
  const e = findEmp(eid), course = COURSES.find((c) => c.key === key), t = e.trainings?.[key] || {};
  const c = openModal(`<h2>${esc(course.name)}</h2><p class="muted" style="margin-top:-.6rem">${esc(e.name)}</p>
    <form id="trForm" class="form" novalidate>
      <label class="full">สถานะ<select name="status"><option value="">— ไม่ระบุ —</option>${Object.entries(TRAINING_STATUS).map(([k, s]) => opt(k, s.icon + " " + s.label, t.status)).join("")}</select></label>
      <label>วันที่อบรม/ได้รับ<input type="date" name="date" value="${esc(t.date)}"></label>
      <label>วันหมดอายุ<input type="date" name="expireDate" value="${esc(t.expireDate)}"></label>
      <label class="full">หมายเหตุ<input name="note" value="${esc(t.note)}" placeholder="เช่น อบรมของบริษัท, สายตา"></label>
      <div class="form-actions full"><button type="button" class="btn ghost" data-x>ยกเลิก</button><button class="btn primary">บันทึก</button></div>
    </form>`);
  $("[data-x]", c).onclick = closeModal;
  const f = $("#trForm", c);
  f.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const val = { status: f.status.value, date: f.date.value, expireDate: f.expireDate.value, note: f.note.value.trim() };
    const cur = findEmp(eid) || e, trainings = { ...(cur.trainings || {}), [key]: val };   // ใช้ข้อมูลล่าสุด ไม่ทับหลักสูตรอื่นที่เพิ่งถูกแก้
    await busy($("button.primary", f), async () => {
      await saveEmp(eid, { trainings });
      cur.trainings = trainings; closeModal(); savedToast("บันทึกแล้ว"); viewTrainings();
    });
  });
}
