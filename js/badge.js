// ตัวเลขบนไอคอนแอป = งานรอจัดทีมของผู้ใช้ + งานใหม่ที่ยังไม่ได้เปิดเว็บดู (งานเดียวกันนับครั้งเดียว)
// เก็บสถานะใน Cache Storage เพราะทั้งหน้าเว็บและ sw.js อ่าน/เขียนได้ (sw.js มีโค้ดชุดเดียวกัน แก้แล้วต้องแก้ทั้งสองที่)
const KEY = "__badge";
const url = () => new URL(KEY, location.origin + location.pathname.replace(/[^/]*$/, "")).href;
// ล็อกร่วมกับ sw.js กันเขียนทับกัน
export const lockBadge = (fn) => (navigator.locks ? navigator.locks.request("mtv-badge", fn) : fn());
export async function readBadge() {
  try { const r = await (await caches.open("mtv-badge")).match(url()); if (r) return { team: [], fresh: [], ...(await r.json()) }; } catch { /* ใช้ค่าว่าง */ }
  return { team: [], fresh: [] };
}
export async function writeBadge(s) {
  try { await (await caches.open("mtv-badge")).put(url(), new Response(JSON.stringify(s))); } catch { /* ignore */ }
  const n = new Set([...s.team, ...s.fresh]).size;
  try { if (n) await navigator.setAppBadge?.(n); else await navigator.clearAppBadge?.(); } catch { /* เครื่องไม่รองรับ */ }
  return n;
}
