# MTVSCHEM SCH — ระบบแผนงานทีมช่าง

หน้าเว็บแบบ static (HTML/CSS/JS ล้วน ไม่ต้อง build) วางบน **GitHub Pages** และเก็บข้อมูลใน **Firebase** (Authentication + Cloud Firestore) ต้องล็อกอินก่อนถึงจะเห็นข้อมูล

```
index.html          หน้าเว็บ (ล็อกอิน + แอป)
css/style.css       หน้าตา
js/config.js        ← ใส่ค่า Firebase ตรงนี้
js/constants.js     จังหวัด, ประเภทงาน+สี, ทีม, หลักสูตรอบรม
js/badge.js         ตัวเลขบนไอคอนแอป (คู่กับ sw.js)
js/dates.js         คำนวณวันที่/จำนวนวัน (มีชุดทดสอบ)
js/data.js          ชั้นข้อมูล (โหมดทดลอง / Firebase)
js/app.js           หน้าจอทั้งหมด
firestore.rules     กฎความปลอดภัยของฐานข้อมูล
tests/              ชุดทดสอบอัตโนมัติ
```

## เมนู
| เมนู | ทำอะไรได้ |
|---|---|
| ข้อมูลรวม | รายการงาน ค้นหา กรองตามประเภท/สถานะ/เดือน/งานของฉัน |
| แผนงาน | ปฏิทินรายเดือน สีตามประเภทงาน (มือถือแสดงเป็นรายการ) |
| กรอกแผนงาน | ออกแบบให้ใช้บนมือถือ: ทุกช่องแตะแล้วเปิดหน้าต่างย่อยให้เลือก (จังหวัด, ประเภทงาน, วันไป-กลับจากปฏิทินแผนงาน, พนักงาน, ข้อความรายละเอียดที่ใช้บ่อย), แสดงงานที่ติด/ต่อเนื่องใต้ชื่อพนักงาน + เตือนติดงานซ้อน, ปุ่ม "ใช้ทีมเดิม" เมื่อเลือกลูกค้าเดิม, บันทึกแบบร่างอัตโนมัติ, ปุ่มบันทึกติดล่างจอ |
| รายละเอียดงาน | ปุ่ม **คัดลอกไปวางใน LINE** (รูปแบบ "ประกาศงาน") |
| บันทึก Report | GPS จากมือถือ, วันทำงานจริง, จำนวนคน, เวลาเริ่ม-จบ, ปัญหาที่พบ, ต้นทุน (เฉพาะหัวหน้า) |
| ประกาศ | เพิ่ม/แก้/ลบ, ปักหมุด, คัดลอก |
| พนักงาน | ตามทีม, โทร/SMS, ประวัติงาน, วันออกงานเดือนนี้, **เลเวล/แรงค์** (นับจากวันออกงานที่ผ่านมาแล้วจริง, ปุ่มจัดอันดับ) |
| สถานะการอบรม | ตารางใบรับรอง, วันหมดอายุ, แจ้งเตือนใกล้หมดอายุ 60 วัน |

## สิทธิ์ผู้ใช้
| role | สิทธิ์ |
|---|---|
| `admin` | ทุกอย่าง รวมถึงพนักงานและสถานะการอบรม |
| `planner` | สร้าง/แก้/ลบ งานและประกาศ |
| `staff` | ดูแผนงานอย่างเดียว (ปฏิทิน ข้อมูลรวม รายละเอียดงาน) |

---

## 1) ลองใช้ในเครื่อง (โหมดทดลอง)

ยังไม่ต้องตั้ง Firebase — ถ้า `js/config.js` ยังเป็น `YOUR_...` เว็บจะใช้ข้อมูลตัวอย่างที่เก็บในเบราว์เซอร์

เปิดผ่าน web server (เปิดไฟล์ตรง ๆ ด้วยดับเบิลคลิกไม่ได้ เพราะใช้ ES modules) เช่น

```powershell
npx serve .
```

บัญชีทดลอง (รหัส `demo1234`): `admin@demo.local`, `planner@demo.local`, `staff@demo.local`

## 2) วางบน GitHub Pages

1. สร้าง repository ใหม่บน GitHub (แนะนำ **Private** ถ้าใช้ GitHub Pro/Team ได้ — ถ้า Public ก็ได้ เพราะข้อมูลอยู่ใน Firebase ไม่ได้อยู่ในโค้ด)
2. อัปโหลดไฟล์ทั้งหมดในโฟลเดอร์นี้ขึ้นไป (`index.html` ต้องอยู่ชั้นบนสุด)
3. Settings → Pages → Source: **Deploy from a branch** → Branch `main` / `/ (root)` → Save
4. รอ 1–2 นาที จะได้ลิงก์ `https://<ชื่อผู้ใช้>.github.io/<ชื่อ repo>/`

## 3) ตั้งค่า Firebase

1. https://console.firebase.google.com → Add project
2. **Authentication** → Get started → Sign-in method → เปิด **Email/Password**
   - Settings → **Authorized domains** → Add domain → `<ชื่อผู้ใช้>.github.io`
   - ระบบนี้ **ไม่มีปุ่มสมัครเอง** — ผู้ดูแลเพิ่มผู้ใช้ที่ Authentication → Users → Add user
3. **Firestore Database** → Create database → (Production mode) → เลือก location `asia-southeast1` (สิงคโปร์)
   - แท็บ **Rules** → วางเนื้อหาไฟล์ `firestore.rules` → Publish
4. Project settings (⚙️) → Your apps → `</>` Web → Register app → คัดลอก `firebaseConfig` มาใส่ `js/config.js` แล้ว push ขึ้น GitHub

### เพิ่มผู้ใช้ (ทำครั้งแรกด้วยมือใน Console)
ทุกคนที่ล็อกอินต้องมีเอกสารใน collection **`users`** ไม่งั้นจะเข้าไม่ได้

1. Authentication → Users → Add user (อีเมล + รหัสผ่าน) → คัดลอก **User UID**
2. Firestore → Start collection `users` → Document ID = **UID ที่คัดลอกมา** → ฟิลด์:
   | field | type | ตัวอย่าง |
   |---|---|---|
   | `role` | string | `admin` / `planner` / `staff` |
   | `name` | string | `นายสมชาย ใจดี` |
   | `employeeId` | string | (ไม่บังคับ) ID เอกสารพนักงานใน `employees` — ใช้กับตัวกรอง "งานของฉัน" |

> เริ่มจากสร้าง admin ของตัวเอง 1 คน แล้วเข้าเว็บไปเพิ่มพนักงานในหน้า "พนักงาน" ได้เลย

## โครงสร้างข้อมูลใน Firestore

**jobs**: `title, province, jobType, docNo, startDate (YYYY-MM-DD), endDate, departTime (HH:MM), detail, headcount, employeeIds[], status (planned|in_progress|done|postponed|cancelled), statusReason, gpsLat, gpsLng, actualDays, actualHeadcount, workStart, workEnd, issues, reportedAt, reportedBy, createdAt, createdBy, updatedAt, updatedBy`

**jobCosts/{jobId}**: `estCost` (อ่านได้เฉพาะแอดมิน/หัวหน้างาน)

**employees**: `name, empCode, team, photoUrl, active`

**employeePrivate/{empId}** (อ่านได้เฉพาะแอดมิน/หัวหน้างาน): `phone, email, trainings{ fire|medical|confined|permitter|supervisor|rescuer|worker|safetyLead: {status, date, expireDate, note} }`

**announcements**: `title, body, link, imageUrl, pinned, author, createdAt`

**users/{uid}**: `role, name, employeeId`

## ก่อนอัปขึ้น GitHub (เช็คลิสต์)
- [ ] ใส่ค่า `firebaseConfig` ใน `js/config.js` แล้ว (ถ้ายังเป็น `YOUR_...` เว็บจะเข้าโหมดทดลอง ซึ่งใครก็ล็อกอินด้วยบัญชีตัวอย่างได้ — **อย่าเปิดใช้งานจริงในโหมดนี้**) ค่า `apiKey` ของ Firebase ไม่ใช่ความลับ ความปลอดภัยอยู่ที่ Authentication + `firestore.rules`
- [ ] Publish `firestore.rules` แล้ว และทดสอบว่าคนที่ไม่ได้ล็อกอินอ่านข้อมูลไม่ได้
- [ ] เพิ่ม `<ชื่อผู้ใช้>.github.io` ใน Authentication → Authorized domains
- [ ] สร้างผู้ใช้ admin คนแรก + เอกสาร `users/{UID}`
- [ ] ห้ามอัปไฟล์ข้อมูลจริง (CSV/Excel จาก Glide) ขึ้น repo — `.gitignore` กันไว้ให้แล้ว
- [ ] ปรับค่าเลเวลใน `LEVELS` (js/constants.js) ถ้าต้องการ

## แก้โค้ดแล้วต้องทำ
- เปลี่ยนเลข `?v=` ใน `index.html` และในบรรทัด `import` ของ `js/app.js`, `js/data.js` ให้ตรงกันทุกจุด เครื่องผู้ใช้จะได้ไฟล์ใหม่ครบชุดทันที
- รันชุดทดสอบ: `node --test tests/*.test.mjs` (คำนวณวันที่) และ `cd tests && npm install && npx playwright install chromium && npm run smoke` (เปิดแอปจริงในโหมดทดลอง) — GitHub รันให้อัตโนมัติทุกครั้งที่ push

## ขั้นต่อไป
- สคริปต์ย้ายข้อมูลจาก Glide (export CSV → นำเข้า Firestore, แปลง `(❌)` เป็น status)
- ลดจำนวนปุ่มในหน้ารายละเอียดงานบนมือถือ
