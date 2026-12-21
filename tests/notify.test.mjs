// ทดสอบ apps-script/notify.gs โดยจำลองบริการของ Google (ไม่ส่งอะไรจริง)
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../apps-script/notify.gs", import.meta.url), "utf8");
const enc = (v) => (Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : typeof v === "boolean" ? { booleanValue: v } : { stringValue: v });
const day = (n) => new Date(Date.now() + n * 864e5 + 7 * 36e5).toISOString().slice(0, 10);

function run(req, { caller = "a1", job = {}, usersFail = false } = {}) {
  const users = {
    a1: { role: "admin", name: "แอดมิน", fcmTokens: ["tA"] }, p1: { role: "planner", name: "หัวหน้า 1", fcmTokens: ["tP1", "tP1b"] }, p2: { role: "planner", name: "หัวหน้า 2", fcmTokens: ["tP2"] },
    off: { role: "planner", active: false, fcmTokens: ["tOff"] }, s1: { role: "staff", fcmTokens: ["tS"] }, p3: { role: "planner" },
  };
  const jobs = { j1: { title: "งาน", province: "ระยอง", startDate: day(1), endDate: day(2), createdAt: new Date().toISOString(), leadUid: "", employeeIds: ["e1"], ...job } };
  const sent = [], cache = new Map();
  const R = (code, o) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(o) });
  const F = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));
  const c = {
    console: { log() {}, warn() {}, error() {} },
    ContentService: { createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }), MimeType: {} },
    ScriptApp: { getOAuthToken: () => "OWNER" },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) || null, put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k) }) },
    Utilities: { formatDate: () => day(0) },
    UrlFetchApp: { fetch(u, o) {
      if (u.includes("accounts:lookup")) return caller ? R(200, { users: [{ localId: caller }] }) : R(400, {});
      if (u.includes("messages:send")) { const m = JSON.parse(o.payload).message; sent.push([m.token, m.data.kind]); return R(200, {}); }
      if (u.includes("/documents/users?")) { assert.equal(o.headers.Authorization, "Bearer OWNER"); return usersFail ? R(403, {}) : R(200, { documents: Object.entries(users).map(([id, x]) => ({ name: "x/users/" + id, fields: F(x) })) }); }
      const [col, id] = u.split("/documents/")[1].split("/"), d = (col === "users" ? users : jobs)[id];
      return d ? R(200, { fields: F(d) }) : R(404, {});
    } },
  };
  vm.createContext(c); vm.runInContext(src, c);
  const call = () => c.doPost({ postData: { contents: JSON.stringify({ idToken: "t", ...req }) } });
  return { out: call(), again: call, sent };
}
const req = { action: "newJob", jobId: "j1" };

test("งานใหม่: แจ้งแอดมิน/หัวหน้างานคนอื่น ไม่แจ้งคนเพิ่ม ช่าง หรือบัญชีที่ปิด", () => {
  const r = run(req, { caller: "p1" });
  assert.deepEqual(r.sent, [["tA", "new"], ["tP2", "new"]]);
  r.again(); assert.equal(r.sent.length, 2, "เรียกซ้ำต้องไม่ส่งซ้ำ");
});
test("คนที่ถูกมอบให้จัดทีมได้ข้อความจัดทีมครั้งเดียว", () => {
  const r = run(req, { job: { leadUid: "p1", employeeIds: [] } });
  assert.deepEqual(r.sent, [["tP1", "team"], ["tP1b", "team"], ["tP2", "new"]]);
  assert.equal(r.out.lead, "sent");
  assert.equal(run(req, { job: { leadUid: "p3", employeeIds: [] } }).out.lead, "no device");
});
test("ช่าง บัญชีที่ปิด และคนที่ไม่ได้ล็อกอิน สั่งส่งไม่ได้", () => {
  for (const caller of ["s1", "off", null]) { const r = run(req, { caller }); assert.equal(r.out.error, "unauthorized"); assert.equal(r.sent.length, 0); }
});
test("งานเก่าหรือจบแล้วไม่แจ้ง", () => {
  assert.equal(run(req, { job: { createdAt: new Date(Date.now() - 5 * 864e5).toISOString() } }).out.error, "too old");
  assert.equal(run(req, { job: { startDate: day(-3), endDate: day(-2) } }).out.error, "too old");
});
test("อ่านรายชื่อไม่ได้ → แจ้ง error และลองใหม่ได้", () => {
  const r = run(req, { usersFail: true }); assert.equal(r.out.ok, false); assert.match(r.again().error, /users 403/);
});
test("ปุ่มแจ้งเตือนอีกครั้ง (แบบเดิม) ยังใช้ได้เฉพาะแอดมิน", () => {
  assert.equal(run({ jobId: "j1" }, { job: { leadUid: "p1", employeeIds: [] } }).out.sent, 2);
  assert.equal(run({ jobId: "j1" }, { caller: "p2", job: { leadUid: "p1", employeeIds: [] } }).out.error, "unauthorized");
});
