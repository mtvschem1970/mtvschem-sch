// เปิดแอปจริงในโหมดทดลอง (ไม่แตะ Firebase) แล้วลองเส้นทางสำคัญ
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((q, a) => {
  const p = decodeURIComponent(q.url.split("?")[0]), f = path.join(ROOT, p.endsWith("/") ? p + "index.html" : p);
  if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f)) { a.writeHead(404); return a.end(); }
  a.writeHead(200, { "content-type": (TYPES[path.extname(f)] || "application/octet-stream") + "; charset=utf-8" });
  fs.createReadStream(f).pipe(a);
});
await new Promise((r) => server.listen(0, r));
const URL0 = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const demo = fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8").replace(/apiKey: "[^"]+"/, 'apiKey: "YOUR_KEY"');

async function open(who = "admin", viewport = { width: 390, height: 844 }) {
  const c = await browser.newContext({ viewport, locale: "th-TH", timezoneId: "Asia/Bangkok" });
  if (process.env.WIRE) await (await import(process.env.WIRE)).wire(c);   // เครื่องที่ออกอินเทอร์เน็ตไม่ได้: แทนไฟล์ CDN เอง
  await c.route(/\/js\/config\.js/, (r) => r.fulfill({ body: demo, contentType: "text/javascript" }));
  const p = await c.newPage(); p.errs = [];
  p.on("pageerror", (e) => p.errs.push(e.message));
  await p.goto(URL0);
  await p.click(`[data-demo="${who}@demo.local"]`);
  await p.waitForSelector("#view h1");
  return p;
}
const go = async (p, h) => { await p.evaluate((x) => { location.hash = x; }, h); await p.waitForTimeout(300); };
const db = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("mtvschem_demo_db_v1")));
let failed = 0;
async function check(name, fn) { try { await fn(); console.log("ผ่าน  ", name); } catch (e) { failed++; console.error("ไม่ผ่าน", name, "\n   ", e.message.split("\n").slice(0, 4).join("\n    ")); } }

for (const who of ["admin", "planner", "staff"]) await check(`เปิดทุกหน้าไม่มี error (${who})`, async () => {
  const p = await open(who), id = (await db(p)).jobs[0].id;
  for (const h of ["calendar", "jobs", "job/new", `job/${id}`, `job/${id}/edit`, `job/${id}/report`, `job/${id}/schedule`, "announcements", "employees", "employee/e1", "trainings", "users", "settings", "export", "map", "audit", "import"]) {
    await go(p, "#/" + h);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "ล้นจอที่ " + h);
  }
  assert.deepEqual(p.errs, []);
});
await check("สร้างงานใหม่", async () => {
  const p = await open(); await go(p, "#/job/new");
  await p.fill("input[name=title]", "งานทดสอบ");
  await p.evaluate(() => { const f = document.querySelector("#jobForm"); f.startDate.value = f.endDate.value = "2026-12-28"; f.dispatchEvent(new Event("change")); });
  await p.click("#jobForm button[type=submit]"); await p.waitForTimeout(500);
  assert.equal((await db(p)).jobs.filter((j) => j.title === "งานทดสอบ").length, 1);
});
await check("Report ที่กรอกค้างไว้ไม่หาย", async () => {
  const p = await open(), id = (await db(p)).jobs.find((j) => j.status === "in_progress").id;
  await go(p, `#/job/${id}/report`); await p.fill("textarea[name=issues]", "ปั๊มรั่ว");
  await p.click("#nav [data-nav=jobs]"); await p.waitForTimeout(200);
  await go(p, `#/job/${id}/report`); await p.click("#useDraft"); await p.waitForTimeout(200);
  assert.equal(await p.inputValue("textarea[name=issues]"), "ปั๊มรั่ว");
  await p.click("#repForm button[type=submit]"); await p.waitForTimeout(500);
  assert.equal((await db(p)).jobs.find((j) => j.id === id).issues, "ปั๊มรั่ว");
});
await check("แก้คนละช่องพร้อมกันสองแท็บ ไม่ทับกัน", async () => {
  const a = await open(), id = (await db(a)).jobs.find((j) => j.status === "in_progress").id;
  const b = await a.context().newPage(); await b.goto(URL0); await b.click('[data-demo="planner@demo.local"]'); await b.waitForSelector("#view h1");
  await go(a, `#/job/${id}/edit`); await go(b, `#/job/${id}/edit`);
  await b.fill("textarea[name=detail]", "จาก B"); await b.click("#jobForm button[type=submit]"); await b.waitForTimeout(500);
  await a.evaluate(() => { document.querySelector(".jf-more").open = true; }); await a.fill("input[name=docNo]", "DOC-A"); await a.click("#jobForm button[type=submit]"); await a.waitForTimeout(500);
  const j = (await db(a)).jobs.find((x) => x.id === id);
  assert.deepEqual([j.detail, j.docNo], ["จาก B", "DOC-A"]);
});
await check("กู้คืนจากไฟล์สำรอง", async () => {
  const p = await open("admin", { width: 1280, height: 800 }); await go(p, "#/users"); const d = await db(p);
  await p.setInputFiles("#restoreFile", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ app: "mtvschem-sch", version: 1, exportedAt: new Date().toISOString(), jobs: [{ ...d.jobs[0], title: "กู้คืนแล้ว" }], employees: d.employees })) });
  await p.click("[data-ok]"); await p.waitForTimeout(150); await p.click("[data-ok]"); await p.waitForTimeout(2000);
  assert.equal((await db(p)).jobs.find((j) => j.id === d.jobs[0].id).title, "กู้คืนแล้ว");
});
await browser.close(); server.close();
if (failed) { console.error(`ไม่ผ่าน ${failed} ข้อ`); process.exit(1); }
