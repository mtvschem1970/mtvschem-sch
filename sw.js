// Service worker สำหรับรับแจ้งเตือน (Web Push จาก Firebase Cloud Messaging) — ไม่มีการแคชหน้าเว็บ
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// ตัวเลขบนไอคอน: สถานะชุดเดียวกับ js/badge.js (แก้แล้วต้องแก้ทั้งสองที่)
const BADGE_URL = new URL("__badge", self.registration.scope).href;
// แจ้งเตือนอาจเข้าพร้อมกันหลายอัน: ล็อกให้อ่าน-เขียนทีละอัน (ล็อกชื่อเดียวกับหน้าเว็บ)
let chain = Promise.resolve();
const lockBadge = (fn) => (self.navigator.locks ? self.navigator.locks.request("mtv-badge", fn) : (chain = chain.then(fn, fn)));
const addToBadge = (kind, jobId) => lockBadge(() => updateBadge(kind, jobId));
async function updateBadge(kind, jobId) {
  const c = await caches.open("mtv-badge"), r = await c.match(BADGE_URL);
  const s = { team: [], fresh: [], ...(r ? await r.json().catch(() => ({})) : {}) };
  // เปิดเว็บดูอยู่ = เห็นงานใหม่แล้ว ไม่ต้องนับ (หน้าเว็บนับงานรอจัดทีมเองอยู่แล้ว)
  const seen = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).some((w) => w.visibilityState === "visible");
  const list = kind === "team" ? s.team : seen ? null : s.fresh;
  if (list && jobId && !list.includes(jobId)) list.push(jobId);
  s.fresh = s.fresh.slice(-99);
  await c.put(BADGE_URL, new Response(JSON.stringify(s)));
  const n = new Set([...s.team, ...s.fresh]).size;
  if (n && self.navigator.setAppBadge) await self.navigator.setAppBadge(n);
}

self.addEventListener("push", (e) => {
  let d = {};
  try { d = (e.data && e.data.json().data) || {}; } catch (err) { /* ข้อความรูปแบบอื่น ใช้ค่าตั้งต้น */ }
  e.waitUntil(Promise.all([addToBadge(d.kind || "team", d.jobId).catch(() => {}), self.registration.showNotification(d.title || "MTVSCHEM SCH", {
    body: d.body || "มีงานรอให้ดำเนินการ",
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: d.jobId || undefined,
    renotify: !!d.jobId,
    data: { jobId: d.jobId || "", kind: d.kind || "team" },
  })]));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const { jobId: id, kind } = e.notification.data || {};
  // สร้างลิงก์จากที่อยู่ของเว็บเราเองเท่านั้น
  const url = self.registration.scope + (/^[A-Za-z0-9_-]+$/.test(id) ? "#/job/" + id + (kind === "new" ? "" : "/edit") : "#/jobs");
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const win = list.find((c) => c.url.startsWith(self.registration.scope));
    return win ? win.focus().then((w) => w.navigate(url)).catch(() => self.clients.openWindow(url)) : self.clients.openWindow(url);
  }));
});