// Service worker สำหรับรับแจ้งเตือน (Web Push จาก Firebase Cloud Messaging) — ไม่มีการแคชหน้าเว็บ
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = (e.data && e.data.json().data) || {}; } catch (err) { /* ข้อความรูปแบบอื่น ใช้ค่าตั้งต้น */ }
  e.waitUntil(self.registration.showNotification(d.title || "MTVSCHEM SCH", {
    body: d.body || "มีงานรอให้ดำเนินการ",
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: d.jobId || undefined,
    renotify: !!d.jobId,
    data: { jobId: d.jobId || "" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const id = (e.notification.data || {}).jobId;
  // สร้างลิงก์จากที่อยู่ของเว็บเราเองเท่านั้น
  const url = self.registration.scope + (/^[A-Za-z0-9_-]+$/.test(id) ? "#/job/" + id + "/edit" : "#/jobs");
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const win = list.find((c) => c.url.startsWith(self.registration.scope));
    return win ? win.focus().then((w) => w.navigate(url)).catch(() => self.clients.openWindow(url)) : self.clients.openWindow(url);
  }));
});