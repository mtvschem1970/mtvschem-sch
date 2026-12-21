import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// อ่านไฟล์ตรง ๆ เพราะโปรเจกต์ไม่มี package.json ที่ราก (js/*.js เป็น ES module สำหรับเบราว์เซอร์)
const D = await import("data:text/javascript;base64," + readFileSync(new URL("../js/dates.js", import.meta.url)).toString("base64"));
const cross = { startDate: "2026-11-28", endDate: "2026-12-05", employeeIds: ["e1"] };

test("งานข้ามเดือนนับแยกตามเดือน", () => {
  assert.equal(D.empDaysInMonth(cross, "e1", "2026-11"), 3);
  assert.equal(D.empDaysInMonth(cross, "e1", "2026-12"), 5);
  const nov = D.countInRange(cross, { from: "2026-11-01", to: "2026-11-30" }), dec = D.countInRange(cross, { from: "2026-12-01", to: "2026-12-31" }), all = D.countInRange(cross);
  assert.deepEqual([nov.days, dec.days, all.days], [3, 5, 8]);
  assert.equal(nov.nights + dec.nights, all.nights);
});
test("เข้างานเป็นช่วง ๆ นับเฉพาะวันเข้างาน", () => {
  const j = { startDate: "2026-11-20", endDate: "2026-12-20", workDates: ["2026-11-20", "2026-12-19", "2026-12-20"] };
  assert.equal(D.jobDates(j).length, 3);
  assert.equal(D.tripInfo(j).nights, 1);
  assert.equal(D.countInRange(j, { from: "2026-12-01", to: "2026-12-31" }).days, 2);
});
test("คนที่ถูกโอนกลางงานนับเฉพาะช่วงที่อยู่", () => {
  const j = { ...cross, empRanges: { e1: { to: "2026-12-02" } } };
  assert.equal(D.empDaysInMonth(j, "e1", "2026-12"), 2);
});
test("งานชนกัน / ต่อเนื่อง / ไม่ชน", () => {
  const a = { startDate: "2026-12-01", endDate: "2026-12-03" };
  assert.equal(D.clashKind(a, { startDate: "2026-12-03", endDate: "2026-12-05" }), "chain");
  assert.equal(D.clashKind(a, { startDate: "2026-12-02", endDate: "2026-12-05" }), "conflict");
  assert.equal(D.clashKind(a, { startDate: "2026-12-04", endDate: "2026-12-05" }), null);
});
test("หาเฉพาะช่องที่เปลี่ยน: ค่าว่างถือว่าเท่ากัน ไม่สนลำดับคีย์", () => {
  assert.deepEqual(D.changedKeys({ a: null, b: { x: 1, y: 2 }, c: undefined, d: "x" }, { a: "", b: { y: 2, x: 1 }, c: [], d: "y" }), ["d"]);
});
