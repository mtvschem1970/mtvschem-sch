// ชั้นข้อมูล: หน้าเว็บเรียกผ่าน `api` อย่างเดียว
// - โหมด firebase : เมื่อกรอก js/config.js แล้ว → Firebase Auth + Cloud Firestore
// - โหมด demo     : ยังไม่กรอก config → เก็บใน localStorage ของเบราว์เซอร์ (ไว้ทดลองหน้าบ้าน)
//
// คอลเลกชันใน Firestore: users, employees, employeePrivate, jobs, jobCosts, announcements, settings, auditLogs

import { firebaseConfig } from "./config.js?v=3";

const configured = !!(firebaseConfig && firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith("YOUR_"));
export const MODE = configured ? "firebase" : "demo";
export const api = configured
  ? await createFirebaseApi(firebaseConfig).catch((e) => { window.bootFail?.(); throw e; })   // โหลด Firebase ไม่ได้ → แจ้งพร้อมปุ่มลองใหม่ (ดู index.html)
  : createDemoApi();

/* ------------------------------------------------------------------ Firebase */
async function createFirebaseApi(cfg) {
  const base = "https://www.gstatic.com/firebasejs/10.12.2";
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);
  const app = appMod.initializeApp(cfg);
  const auth = authMod.getAuth(app);
  // แคชข้อมูลในเครื่อง (IndexedDB, ใช้ร่วมกันได้หลายแท็บ): เปิดเว็บรอบถัดไปอ่านจากเซิร์ฟเวอร์เฉพาะรายการที่เปลี่ยน → ประหยัดโควตา Firestore มาก
  let db;
  try { db = fsMod.initializeFirestore(app, { localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }) }); }
  catch (e) { console.warn("local cache unavailable, using memory only", e); db = fsMod.getFirestore(app); }
  const { collection, getDocs, getDoc, doc, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, limit, serverTimestamp, deleteField } = fsMod;

  /* การเขียนข้อมูล: Firestore ตอบกลับเมื่อเซิร์ฟเวอร์รับแล้วเท่านั้น ถ้าไม่มีเน็ตจะไม่ตอบเลย (แต่เก็บลงเครื่องและส่งให้เองเมื่อมีสัญญาณ)
     ack() จึงรอสั้น ๆ แล้วถือว่า "เข้าคิวแล้ว" (lastQueued = true) เพื่อไม่ให้หน้าจอค้าง ถ้าเซิร์ฟเวอร์ปฏิเสธทีหลังจะแจ้งผ่าน event mtv-write-failed */
  let lastQueued = false, waiting = 0, carried = false;
  const syncCbs = [], emitSync = () => syncCbs.forEach((f) => f(waiting + (carried ? 1 : 0)));
  function ack(write) {
    let settled = false;
    const real = write.then(() => { settled = true; }, (e) => { settled = true; throw e; });
    const slow = new Promise((r) => setTimeout(() => { if (!settled) r(true); }, navigator.onLine === false ? 400 : 8000));
    return Promise.race([real.then(() => false), slow]).then((queued) => {
      lastQueued = queued;
      if (!queued) return;
      waiting++; emitSync();
      real.then(() => { waiting--; emitSync(); }, (e) => { waiting--; emitSync(); window.dispatchEvent(new CustomEvent("mtv-write-failed", { detail: e })); });
    });
  }

  // แจ้งเตือนบนมือถือ: ลงทะเบียนเครื่องนี้ แล้วเก็บ token ไว้ที่บัญชีตัวเอง (users/{uid}.fcmTokens)
  const TOKEN_KEY = "mtvschem_fcm_token";
  // เรียกซ้ำได้: เขียนฐานข้อมูลเฉพาะเมื่อรหัสเครื่องเปลี่ยน
  async function enablePush(vapidKey) {
    const msg = await import(`${base}/firebase-messaging.js`);
    if (!(await msg.isSupported())) throw new Error("unsupported");
    const reg = await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
    const token = await msg.getToken(msg.getMessaging(app), { vapidKey, serviceWorkerRegistration: reg });
    if (!token) throw new Error("no-token");
    if (token === localStorage.getItem(TOKEN_KEY)) return;
    await updateDoc(doc(db, "users", auth.currentUser.uid), { fcmTokens: fsMod.arrayUnion(token) });
    localStorage.setItem(TOKEN_KEY, token);
  }
  // ออกจากระบบแล้วเครื่องนี้ต้องไม่ได้รับแจ้งเตือนของบัญชีเดิมอีก
  async function dropPushToken() {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token || !auth.currentUser) return;
    try { await Promise.race([updateDoc(doc(db, "users", auth.currentUser.uid), { fcmTokens: fsMod.arrayRemove(token) }), new Promise((r) => setTimeout(r, 3000))]); } catch (e) { console.warn(e); }
    localStorage.removeItem(TOKEN_KEY);
  }

  return {
    enablePush,
    hasPushToken: () => !!localStorage.getItem(TOKEN_KEY),
    lastQueued: () => lastQueued,           // การบันทึกครั้งล่าสุดยังรอส่งอยู่หรือไม่
    onSync(cb) {                            // cb(จำนวนรายการที่รอส่ง)
      syncCbs.push(cb);
      carried = true;                       // รายการค้างส่งจากรอบก่อน (ถ้ามี)
      fsMod.waitForPendingWrites(db).catch(() => {}).then(() => { carried = false; emitSync(); });
    },
    hasPending: () => Promise.race([fsMod.waitForPendingWrites(db).then(() => false, () => false), new Promise((r) => setTimeout(() => r(true), 1500))]),
    // cb(user|null, errorMessage?, retry?) — retry = อ่านสิทธิ์ไม่ได้เพราะการเชื่อมต่อ ยังล็อกอินอยู่ ให้ลองใหม่
    onAuthChange(cb) {
      authMod.onAuthStateChanged(auth, async (u) => {
        if (!u) return cb(null);
        let p = {};
        try {
          const snap = await getDoc(doc(db, "users", u.uid));
          if (snap.exists()) p = snap.data();
        } catch (e) {
          console.warn(e);
          // เน็ตมีปัญหา ≠ ไม่มีสิทธิ์: ห้ามออกจากระบบให้ผู้ใช้
          if (e.code !== "permission-denied") return cb(null, "เชื่อมต่อฐานข้อมูลไม่ได้ คุณยังไม่ได้ออกจากระบบ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่", true);
        }
        if (!p.role) {
          await authMod.signOut(auth);
          return cb(null, "บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งาน กรุณาติดต่อผู้ดูแลระบบ");
        }
        if (p.active === false) {
          await authMod.signOut(auth);
          return cb(null, "บัญชีนี้ถูกปิดการใช้งาน กรุณาติดต่อผู้ดูแลระบบ");
        }
        cb({ uid: u.uid, email: u.email, name: p.name || u.email, role: p.role, employeeId: p.employeeId || null, theme: p.theme || null });
      });
    },
    login: (email, pw) => authMod.signInWithEmailAndPassword(auth, email, pw),
    // ออกจากระบบ: ล้างแคชข้อมูลในเครื่องด้วย (กันข้อมูลค้างบนเครื่องร่วม) แล้วโหลดหน้าใหม่
    async logout() {
      await dropPushToken();
      await authMod.signOut(auth);
      try { await fsMod.terminate(db); await fsMod.clearIndexedDbPersistence(db); } catch (e) { console.warn("clear cache failed", e); }
      location.reload();
    },
    resetPassword: (email) => authMod.sendPasswordResetEmail(auth, email),
    getIdToken: () => auth.currentUser.getIdToken(),
    // แอดมินสร้างบัญชีให้คนอื่น: สร้างผู้ใช้ผ่าน REST (ไม่กระทบการล็อกอินของแอดมินที่ใช้อยู่) แล้วบันทึกสิทธิ์ลง users/{uid}
    // ใช้ได้ในแพ็กเกจฟรี ไม่ต้องมี Cloud Functions คนที่มีแค่บัญชีแต่ไม่มีเอกสารสิทธิ์ใน users จะเข้าข้อมูลอะไรไม่ได้
    async createUser(username, password, profile) {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: username + "@mtvschem.local", password, returnSecureToken: true }),
      });
      const j = await res.json();
      if (!res.ok) { const e = new Error(j.error?.message || "signup failed"); e.code = j.error?.message || "signup-failed"; throw e; }
      try { await setDoc(doc(db, "users", j.localId), { ...profile, username, active: true }); }
      catch (e) {   // บันทึกสิทธิ์ไม่สำเร็จ → ลบบัญชีที่เพิ่งสร้าง ไม่ให้ชื่อผู้ใช้ค้างจนสร้างใหม่ไม่ได้
        await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${encodeURIComponent(cfg.apiKey)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken: j.idToken }) }).catch(() => {});
        throw e;
      }
      return { id: j.localId, ...profile, username, active: true };
    },
    // เปลี่ยนรหัสผ่านของตัวเอง (ต้องยืนยันรหัสเดิมก่อน)
    async changePassword(current, next) {
      const u = auth.currentUser;
      await authMod.reauthenticateWithCredential(u, authMod.EmailAuthProvider.credential(u.email, current));
      await authMod.updatePassword(u, next);
    },
    async list(col) {
      const snap = await getDocs(collection(db, col));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    // ติดตามข้อมูลแบบ realtime: cb(รายการทั้งหมด) ถูกเรียกครั้งแรกเมื่อโหลดเสร็จ และทุกครั้งที่ข้อมูลเปลี่ยน; คืนฟังก์ชันยกเลิก
    // opts.where = [field, op, value] → ดึงเฉพาะเอกสารที่ตรงเงื่อนไข (นับค่าอ่านเฉพาะที่ได้กลับมา)
    subscribe(col, cb, onErr, opts) {
      const ref = collection(db, col);
      const q = opts && opts.where ? query(ref, where(...opts.where)) : ref;
      return onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => onErr && onErr(e));
    },
    async add(col, data) {
      const ref = doc(collection(db, col));
      await ack(setDoc(ref, data));
      return { id: ref.id, ...data };
    },
    async get(col, id) { const s = await getDoc(doc(db, col, id)); return s.exists() ? { id: s.id, ...s.data() } : null; },
    update: (col, id, data) => ack(updateDoc(doc(db, col, id), data)),
    set: (col, id, data) => ack(setDoc(doc(db, col, id), data)),
    merge: (col, id, data) => ack(setDoc(doc(db, col, id), data, { merge: true })),
    dropFields: (col, id, fields) => ack(updateDoc(doc(db, col, id), Object.fromEntries(fields.map((f) => [f, deleteField()])))),
    // บันทึกกิจกรรม (เขียนเพิ่มอย่างเดียว อ่านได้เฉพาะแอดมิน — ดู firestore.rules)
    log: (data) => addDoc(collection(db, "auditLogs"), { ...data, uid: auth.currentUser.uid, at: serverTimestamp() }),
    async logs({ jobId, max = 200 } = {}) {
      const ref = collection(db, "auditLogs");
      const snap = await getDocs(jobId ? query(ref, where("jobId", "==", jobId)) : query(ref, orderBy("at", "desc"), limit(max)));
      return snap.docs.map((d) => { const x = d.data(); return { id: d.id, ...x, at: x.at?.toDate ? x.at.toDate().toISOString() : "" }; }).sort((a, b) => b.at.localeCompare(a.at));
    },
    remove: (col, id) => ack(deleteDoc(doc(db, col, id))),
  };
}

/* ------------------------------------------------------------------ Demo (localStorage) */
function createDemoApi() {
  const KEY = "mtvschem_demo_db_v1";
  const SKEY = "mtvschem_demo_session";
  const USERS = [
    { email: "admin@demo.local", password: "demo1234", name: "ผู้ดูแลระบบ (ทดลอง)", role: "admin" },
    { email: "planner@demo.local", password: "demo1234", name: "หัวหน้างาน (ทดลอง)", role: "planner" },
    { email: "staff@demo.local", password: "demo1234", name: "นายสมชาย ใจดี", role: "staff", employeeId: "e1" },
  ];
  let db = null;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { /* ignore */ }
  if (!db) { db = seed(); save(); }
  // บัญชีผู้ใช้ในโหมดทดลอง (เก็บใน localStorage เหมือนข้อมูลอื่น)
  if (!db.users) { db.users = USERS.map((u) => ({ id: u.email, username: u.email.split("@")[0], email: u.email, password: u.password, name: u.name, role: u.role, employeeId: u.employeeId || null, active: true })); save(); }
  const listeners = [];

  const subs = [];
  const pick = (col, opts) => {
    let rows = structuredClone(db[col] || []);
    if (opts && opts.where) {
      const [f, op, v] = opts.where;
      rows = rows.filter((r) => (op === ">=" ? r[f] >= v : op === "<" ? r[f] < v : op === ">" ? r[f] > v : op === "<=" ? r[f] <= v : r[f] === v));
    }
    return rows;
  };
  const notify = (col) => subs.filter((s) => s.col === col).forEach((s) => s.cb(pick(col, s.opts)));
  function save() { localStorage.setItem(KEY, JSON.stringify(db)); }
  // แท็บอื่นของเบราว์เซอร์เดียวกันแก้ข้อมูล → อัปเดตแท็บนี้ทันที (จำลอง realtime ในโหมดทดลอง)
  window.addEventListener("storage", (ev) => {
    if (ev.key !== KEY) return;
    try { db = JSON.parse(ev.newValue) || db; } catch { return; }
    ["jobs", "employees", "employeePrivate", "announcements", "settings"].forEach(notify);
  });
  const later = (v) => new Promise((r) => setTimeout(() => r(v === undefined ? v : structuredClone(v)), 80));
  function current() {
    const u = (db.users || []).find((x) => x.email === sessionStorage.getItem(SKEY) && x.active !== false);
    return u ? { uid: u.email, email: u.email, name: u.name, role: u.role, employeeId: u.employeeId || null, theme: u.theme || null } : null;
  }
  const emit = () => listeners.forEach((f) => f(current()));

  return {
    demoUsers: USERS.map(({ email, role }) => ({ email, role })),
    hasPushToken: () => false, lastQueued: () => false, onSync() {}, hasPending: async () => false,
    onAuthChange(cb) { listeners.push(cb); setTimeout(() => cb(current())); },
    async login(email, pw) {
      const key = email.trim().toLowerCase();
      const u = (db.users || []).find((x) => (x.email === key || x.username + "@mtvschem.local" === key) && x.password === pw);
      await later();
      if (!u) { const e = new Error("invalid"); e.code = "auth/invalid-credential"; throw e; }
      if (u.active === false) { const e = new Error("disabled"); e.code = "auth/user-disabled"; throw e; }
      sessionStorage.setItem(SKEY, u.email);
      emit();
    },
    async logout() { sessionStorage.removeItem(SKEY); emit(); },
    async resetPassword() { await later(); },
    getIdToken: async () => { throw new Error("demo"); },
    async createUser(username, password, profile) {
      const email = username + "@mtvschem.local";
      if ((db.users || []).some((x) => x.email === email)) { const e = new Error("EMAIL_EXISTS"); e.code = "EMAIL_EXISTS"; throw e; }
      const item = { id: email, username, email, password, ...profile, active: true };
      db.users.push(item); save(); await later();
      return structuredClone(item);
    },
    async changePassword(current, next) {
      const u = db.users.find((x) => x.email === sessionStorage.getItem(SKEY));
      await later();
      if (!u || u.password !== current) { const e = new Error("wrong"); e.code = "auth/invalid-credential"; throw e; }
      u.password = next; save();
    },
    async setPassword(uid, next) { const u = db.users.find((x) => x.id === uid); if (!u) throw new Error("not found"); u.password = next; save(); return later(); },
    async get(col, id) { return later((db[col] || []).find((x) => x.id === id) || null); },
    async merge(col, id, data) { const arr = (db[col] ||= []), it = arr.find((x) => x.id === id); if (it) Object.assign(it, data); else arr.push({ id, ...data }); save(); notify(col); return later(); },
    async dropFields(col, id, fields) { const it = (db[col] || []).find((x) => x.id === id); if (it) fields.forEach((f) => delete it[f]); save(); notify(col); return later(); },
    list: (col) => later(db[col] || []),
    async log(data) { const u = current(); (db.auditLogs ||= []).push({ id: crypto.randomUUID().slice(0, 12), ...data, uid: u?.uid || "demo", at: new Date().toISOString() }); save(); return later(); },
    async logs({ jobId, max = 200 } = {}) {
      return later((db.auditLogs || []).filter((x) => !jobId || x.jobId === jobId).sort((a, b) => b.at.localeCompare(a.at)).slice(0, max));
    },
    subscribe(col, cb, onErr, opts) {
      const s = { col, cb, opts };
      subs.push(s);
      setTimeout(() => subs.includes(s) && cb(pick(col, opts)));
      return () => { const i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1); };
    },
    async add(col, data) {
      const item = { id: crypto.randomUUID().slice(0, 12), ...data };
      (db[col] ||= []).push(item); save(); notify(col);
      return later(item);
    },
    async update(col, id, data) {
      const it = (db[col] || []).find((x) => x.id === id);
      if (!it) throw new Error("not found");
      Object.assign(it, data); save(); notify(col);
      return later();
    },
    async set(col, id, data) {
      const arr = (db[col] ||= []), it = arr.find((x) => x.id === id);
      if (it) { for (const k of Object.keys(it)) delete it[k]; Object.assign(it, { id }, data); } else arr.push({ id, ...data });
      save(); notify(col); return later();
    },
    async remove(col, id) { db[col] = (db[col] || []).filter((x) => x.id !== id); save(); notify(col); return later(); },
    resetDemo() { localStorage.removeItem(KEY); location.reload(); },
  };
}

// ข้อมูลตัวอย่าง (สมมติ) — วันที่อิงจากวันนี้ เพื่อให้เห็นในปฏิทินเดือนปัจจุบัน
function seed() {
  const iso = (off) => {
    const d = new Date(); d.setDate(d.getDate() + off);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const now = new Date().toISOString();
  const T = (s, date, exp) => ({ status: s, date: date ? iso(date) : "", expireDate: exp ? iso(exp) : "", note: "" });

  const employees = [
    ["e1", "นายสมชาย ใจดี", "1000001", "ทีมเสาร์ 1-3"],
    ["e2", "นายสมศักดิ์ รักงาน", "1000002", "ทีมเสาร์ 1-3"],
    ["e3", "นายวิชัย มั่นคง", "1000003", "ทีมเสาร์ 1-3"],
    ["e4", "นายประเสริฐ ทองดี", "T1000004", "ทีมเสาร์ 1-3"],
    ["e5", "นายอนุชา แสงทอง", "1000005", "ทีมเสาร์ 2-4"],
    ["e6", "นายสุรชัย บุญมา", "1000006", "ทีมเสาร์ 2-4"],
    ["e7", "นายธนากร ศรีสุข", "T1000007", "ทีมเสาร์ 2-4"],
    ["e8", "นายพงศกร คำดี", "1000008", "ทีมโปรเจค"],
    ["e9", "นางสาวกมลวรรณ ใจงาม", "1000009", "ทีมโปรเจค"],
  ].map(([id, name, empCode, team], i) => ({
    id, name, empCode, team, active: true, email: "", photoUrl: "",
    phone: `080-000-00${String(i + 1).padStart(2, "0")}`,
    trainings: {
      fire: T("passed", -500, i === 3 ? -5 : 230),
      medical: i % 4 === 2 ? T("failed") : T("passed", -300, i === 1 ? 40 : 65),
      confined: i < 6 ? T("passed", -400, 330) : T("pending"),
      permitter: T("passed", -400), supervisor: T("passed", -400), rescuer: T("passed", -400),
      worker: i < 7 ? T("passed", -400) : T("pending"),
      safetyLead: i === 0 || i === 4 ? T("passed", -600) : T("pending"),
    },
  }));

  const J = (title, type, s, e, detail, emps, extra = {}) => ({
    id: crypto.randomUUID().slice(0, 12), title, jobType: type, province: extra.province || "สมุทรปราการ",
    docNo: extra.docNo || "", startDate: iso(s), endDate: iso(e), departTime: "08:30", detail,
    headcount: emps.length, employeeIds: emps, status: extra.status || (e < 0 ? "done" : "planned"),
    statusReason: extra.statusReason || "", createdAt: now, createdBy: "ข้อมูลตัวอย่าง", ...extra.report,
  });
  const jobs = [
    J("โรงไฟฟ้าชีวมวล ตัวอย่าง 1", "งานสัญญาขายเคมี", -12, -10, "ล้าง Cooling + บ่อ", ["e1", "e2", "e3", "e5"], {
      province: "ปราจีนบุรี", report: { gpsLat: 14.0509, gpsLng: 101.3717, actualDays: 3, actualHeadcount: 4, workStart: iso(-12) + "T09:00", workEnd: iso(-10) + "T16:30", issues: "ปั๊มน้ำหมุนเวียนมีเสียงดัง แจ้งลูกค้าแล้ว", estCost: 18500, reportedAt: now, reportedBy: "นายสมชาย ใจดี" } }),
    J("โรงงานอาหาร ตัวอย่าง", "งานRO (ส่งเสริม)", -6, -6, "ถอดเมมเบรนลูกค้า 35 ท่อน และนำเมมเบรนสำรอง VS ไปใส่ 35 ท่อน", ["e5", "e6", "e7"], { province: "สมุทรสาคร" }),
    J("โรงงานกระดาษ ตัวอย่าง", "งานRO (ส่งเสริม)", -6, -6, "ถอดเมมเบรน 15 ท่อนกลับมาล้าง", ["e1", "e4"], { status: "postponed", statusReason: "ผู้คุมงานของลูกค้าไม่อยู่ เลื่อนไปสัปดาห์หน้า", province: "พระนครศรีอยุธยา" }),
    J("ลูกค้าบางพลี (ตัวอย่าง)", "งานสัญญาขายเคมี", -3, -3, "รีเจนเกลือถังกรอง", ["e2"]),
    J("ลูกค้าบางพลี (ตัวอย่าง)", "งานสัญญาขายเคมี", 4, 4, "รีเจนเกลือถังกรอง", ["e2"]),
    J("โรงไฟฟ้าขยะ ตัวอย่าง", "งานโปรเจค", 0, 2, "ติดตั้งชุด Feed เคมี + เดินท่อ\nเตรียมเสื้อผ้าค้าง 2 คืน", ["e8", "e9", "e3"], { province: "กรุงเทพมหานคร", status: "in_progress" }),
    J("ฝึกซ้อมดับเพลิง (โรงงาน)", "อบรม", 3, 3, "อบรมดับเพลิงภายในโรงงาน", ["e1", "e2", "e3", "e4", "e5", "e6", "e7"]),
    J("โรงงานเคมี ตัวอย่าง", "ดูหน้างาน", 6, 6, "ดูหน้างานระบบ Cooling ก่อนเสนอราคา", ["e8"], { province: "ระยอง" }),
    J("โรงไฟฟ้า ตัวอย่าง 2", "งานสัญญาขายเคมี", 9, 14, "ล้างออยคูลเลอร์, คอนเดนเซอร์ ด้วยน้ำแรงดันสูง และขัดทำสี", ["e1", "e2", "e3", "e4", "e5", "e6"], { province: "สงขลา" }),
    J("โรงงานยาง ตัวอย่าง", "งานRO (ส่งเสริม)", 11, 11, "เปลี่ยนสารกรองเรซิ่น 1 ถัง 650 ลิตร", ["e7"], { status: "cancelled", statusReason: "ลูกค้ายกเลิก รออะไหล่จากต่างประเทศ" }),
    { ...J("วันหยุดประเพณี", "วันหยุด", 16, 18, "", []), province: "", departTime: "" },
  ];

  const announcements = [
    { id: "a1", title: "เช็คลิสความปลอดภัยก่อนปฏิบัติงานล้าง Cooling", body: "กรอกก่อนปฏิบัติงานทุกครั้ง", link: "https://example.com/checklist", imageUrl: "", author: "ข้อมูลตัวอย่าง", pinned: true, createdAt: now },
    { id: "a2", title: "วันหยุดประจำปี", body: "ดูรายการวันหยุดประจำปีได้ที่ลิงก์", link: "", imageUrl: "", author: "ข้อมูลตัวอย่าง", pinned: false, createdAt: now },
    { id: "a3", title: "ข้อมูลบริษัท", body: "ที่อยู่สำนักงานใหญ่ / โรงงาน / เบอร์ติดต่อ HR\n(แก้ไขเป็นข้อมูลจริงหลังเชื่อม Firebase)", link: "", imageUrl: "", author: "ข้อมูลตัวอย่าง", pinned: false, createdAt: now },
  ];

  return { employees, jobs, announcements };
}
