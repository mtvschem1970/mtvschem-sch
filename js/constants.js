export const PROVINCES = ["กรุงเทพมหานคร","กระบี่","กาญจนบุรี","กาฬสินธุ์","กำแพงเพชร","ขอนแก่น","จันทบุรี","ฉะเชิงเทรา","ชลบุรี","ชัยนาท","ชัยภูมิ","ชุมพร","เชียงราย","เชียงใหม่","ตรัง","ตราด","ตาก","นครนายก","นครปฐม","นครพนม","นครราชสีมา","นครศรีธรรมราช","นครสวรรค์","นนทบุรี","นราธิวาส","น่าน","บึงกาฬ","บุรีรัมย์","ปทุมธานี","ประจวบคีรีขันธ์","ปราจีนบุรี","ปัตตานี","พะเยา","พระนครศรีอยุธยา","พังงา","พัทลุง","พิจิตร","พิษณุโลก","เพชรบุรี","เพชรบูรณ์","แพร่","ภูเก็ต","มหาสารคาม","มุกดาหาร","แม่ฮ่องสอน","ยโสธร","ยะลา","ร้อยเอ็ด","ระนอง","ระยอง","ราชบุรี","ลพบุรี","ลำปาง","ลำพูน","เลย","ศรีสะเกษ","สกลนคร","สงขลา","สตูล","สมุทรปราการ","สมุทรสงคราม","สมุทรสาคร","สระแก้ว","สระบุรี","สิงห์บุรี","สุโขทัย","สุพรรณบุรี","สุราษฎร์ธานี","สุรินทร์","หนองคาย","หนองบัวลำภู","อ่างทอง","อำนาจเจริญ","อุดรธานี","อุตรดิตถ์","อุทัยธานี","อุบลราชธานี"];

// ประเภทงาน + สีบนปฏิทิน (แก้สีได้ที่นี่)
export const JOB_TYPES = [
  { name: "งานRO (ส่งเสริม)", color: "#1d5fb4" },
  { name: "งานส่งเสริมการขาย", color: "#0e8a9a" },
  { name: "งานโปรเจค", color: "#5b53b8" },
  { name: "งานสัญญาขายเคมี", color: "#1e8a55" },
  { name: "ดูหน้างาน", color: "#b8860b" },
  { name: "อบรมเพื่อเข้าหน้างาน", color: "#b0457a" },
  { name: "งานบ้านเจ้านาย", color: "#c26a1b" },
  { name: "งานวัดเจ้านาย", color: "#8a6a3f" },
  { name: "อบรม", color: "#8e4fa8" },
  { name: "ซื้อของ", color: "#64748b" },
  { name: "วันหยุด", color: "#4f9a5f" },
  { name: "งานอื่นๆ", color: "#475569" },
];
// ประเภทที่ไม่ใช้แล้วในแบบฟอร์มใหม่ แต่มีอยู่ในประวัติงานเก่า — ยังแสดง/กรองได้ แต่ไม่ให้เลือกตอนกรอกงานใหม่
export const LEGACY_JOB_TYPES = [
  { name: "งานRO (จ้างล้าง,ยืม)", color: "#2a78c8" },
  { name: "งานRO (จ้างล้าง)", color: "#3b8fb0" },
  { name: "งานRO (จ้างล้าง,ส่งเสริม)", color: "#2f6fa8" },
  { name: "จ้าง", color: "#7a6a3a" },
  { name: "งานเจ้านาย", color: "#c26a1b" },
];
export const typeEmoji = (name) => ([...JOB_TYPES, ...LEGACY_JOB_TYPES].find((t) => t.name === name) || {}).emoji || "";
// ประเภทที่แอดมินตั้งให้ "ไม่แสดงในข้อมูลรวม" (ยังขึ้นบนปฏิทินตามปกติ)
export const typeHiddenInList = (name) => !!(JOB_TYPES.find((t) => t.name === name) || {}).hideInList;
export const typeColor = (name) => ([...JOB_TYPES, ...LEGACY_JOB_TYPES].find((t) => t.name === name) || {}).color || "#475569";

// สถานะงาน: แอดมินปรับชื่อ/สี/อีโมจิ เพิ่ม-ลดได้ในหน้า ตั้งค่ารายการ (key ไม่เปลี่ยน) · 4 สถานะหลักระบบใช้ในการทำงาน จึงลบไม่ได้
export const DEFAULT_STATUSES = [
  { key: "planned",     label: "วางแผน",   color: "#475569", emoji: "" },
  { key: "booked",      label: "จอง",      color: "#8b5cf6", emoji: "🔖" },
  { key: "in_progress", label: "กำลังทำ",  color: "#1d5fb4", emoji: "" },
  { key: "done",        label: "เสร็จแล้ว", color: "#1e7a45", emoji: "" },
  { key: "postponed",   label: "เลื่อน",    color: "#a8620a", emoji: "" },
  { key: "cancelled",   label: "ยกเลิก",   color: "#c0392b", emoji: "" },
];
export const CORE_STATUS_KEYS = ["planned", "done", "postponed", "cancelled"];
export const STATUSES = Object.fromEntries(DEFAULT_STATUSES.map((s) => [s.key, { label: s.label, color: s.color, emoji: s.emoji }]));
export const statusText = (s) => (s && s.emoji ? s.emoji + " " : "") + (s ? s.label : "");

export const TEAMS = ["ทีมเสาร์ 1-3", "ทีมเสาร์ 2-4", "ทีมโปรเจค"];

export const ROLES = { admin: "ผู้ดูแลระบบ", planner: "หัวหน้างาน", staff: "ช่าง" };

// หลักสูตร/ใบรับรอง (คอลัมน์ในหน้า สถานะการอบรม)
export const COURSES = [
  { key: "fire",       name: "อบรมดับเพลิงขั้นต้น" },
  { key: "medical",    name: "ใบรับรองแพทย์" },
  { key: "confined",   name: "ใบรับรองที่อับอากาศ" },
  { key: "permitter",  name: "ผู้อนุญาต" },
  { key: "supervisor", name: "ผู้ควบคุมงาน" },
  { key: "rescuer",    name: "ผู้ช่วยเหลือ" },
  { key: "worker",     name: "ผู้ปฏิบัติงาน" },
  { key: "safetyLead", name: "จป.หัวหน้างาน" },
];

export const TRAINING_STATUS = {
  passed:  { label: "ผ่าน",          icon: "ผ่าน", cls: "ok" },
  pending: { label: "รอดำเนินการ",   icon: "รอ", cls: "wait" },
  warning: { label: "ต้องติดตาม",    icon: "ติดตาม", cls: "warn" },
  failed:  { label: "ไม่ผ่าน/ไม่มี",  icon: "ไม่ผ่าน", cls: "bad" },
};

// ข้อความลัดในช่อง "รายละเอียดงาน" (__ = ช่องให้พิมพ์ตัวเลข) — แก้/เพิ่มได้ตามงานที่ทำบ่อย
export const DETAIL_SNIPPETS = [
  "ล้าง Cooling",
  "รีเจนเกลือถังกรอง",
  "เปลี่ยนเมมเบรน __ ท่อน",
  "ถอดเมมเบรนลูกค้ากลับมาล้าง __ ท่อน",
  "นำเมมเบรนสำรอง VS ไปใส่ __ ท่อน",
  "นำเมมเบรนที่ล้างแล้วไปใส่คืน __ ท่อน",
  "ติดตั้งชุด Feed เคมี",
  "เปลี่ยนสารกรอง __ ลิตร",
  "ล้างคอนเดนเซอร์ / คูลเลอร์ ด้วยน้ำแรงดันสูง",
  "เตรียมเสื้อผ้าค้างคืน",
];

// ปุ่มลัดเวลานัดออกเดินทาง
export const QUICK_TIMES = ["06:00", "07:00", "07:30", "08:00", "08:30", "09:00", "13:00"];

// ฟิลด์ที่ "ช่าง" แก้ได้เอง (บันทึก Report) — ต้องตรงกับ firestore.rules
export const REPORT_FIELDS = ["status", "statusReason", "gpsLat", "gpsLng", "actualDays", "actualHeadcount", "workStart", "workEnd", "issues", "photos", "driveFolderUrl", "washCounts", "washUse", "reportedAt", "reportedBy"];

// เลเวลพนักงาน: นับจากจำนวนวันที่ออกงานจริง (งานที่จบแล้ว ไม่นับวันหยุด/อบรม/ซื้อของ/งานที่ยกเลิก-เลื่อน)
export const XP_EXCLUDE_TYPES = ["วันหยุด", "อบรม", "อบรมเพื่อเข้าหน้างาน", "ซื้อของ"];
export const LEVELS = [
  { lv: 1,  min: 0,   title: "เหล็ก" },
  { lv: 2,  min: 10,   title: "ทองแดง" },
  { lv: 3,  min: 30,   title: "บรอนซ์" },
  { lv: 4,  min: 70,  title: "เงิน" },
  { lv: 5,  min: 130,  title: "ทอง" },
  { lv: 6,  min: 220,  title: "แพลทินัม" },
  { lv: 7,  min: 350,  title: "ไพลิน" },
  { lv: 8,  min: 550,  title: "มรกต" },
  { lv: 9,  min: 850, title: "ทับทิม" },
  { lv: 10, min: 1300, title: "เพชร" },
];

// ค่าตั้งต้น + ตัวนำค่าที่แอดมินตั้งไว้ (Firestore: settings/lists) มาใช้ — แก้อาร์เรย์เดิมในที่เดิม ทุกหน้าที่อ้างถึงจึงเห็นค่าใหม่ทันที
export const DEFAULT_JOB_TYPES = JOB_TYPES.map((t) => ({ ...t }));
export const DEFAULT_LEGACY_TYPES = LEGACY_JOB_TYPES.map((t) => ({ ...t }));
export const DEFAULT_SNIPPETS = [...DETAIL_SNIPPETS];
// รายการอุปกรณ์ที่ล้าง (สรุปจำนวนตัวในหน้า Report) — แอดมินเพิ่ม/แก้ได้ในหน้าตั้งค่ารายการ
export const WASH_ITEMS = ["Condenser", "Coolgen", "Air Cooler", "Oil Cooler", "Clarify", "Cooling ตึก", "Cooling เหลี่ยม", "Cooling กลม", "Boiler"];
export const DEFAULT_WASH_ITEMS = [...WASH_ITEMS];
export const CHEMICALS = []; // รายชื่อเคมีที่ใช้ล้าง (แอดมินตั้งในหน้า ตั้งค่ารายการ)
export function applySettings(s) {
  let st = s && Array.isArray(s.statuses) && s.statuses.length ? s.statuses.filter((x) => x && x.key && x.label) : DEFAULT_STATUSES;
  for (const c of DEFAULT_STATUSES) if (CORE_STATUS_KEYS.includes(c.key) && !st.some((x) => x.key === c.key)) st = [...st, c];
  if (!(s && Array.isArray(s.statuses) && s.statuses.length)) st = DEFAULT_STATUSES;
  for (const k of Object.keys(STATUSES)) delete STATUSES[k];
  st.forEach((x) => { STATUSES[x.key] = { label: String(x.label), color: x.color || "#475569", emoji: String(x.emoji || "") }; });
  const types = s && Array.isArray(s.jobTypes) && s.jobTypes.length ? s.jobTypes : DEFAULT_JOB_TYPES;
  JOB_TYPES.splice(0, JOB_TYPES.length, ...types.map((t) => ({ name: String(t.name), color: t.color || "#475569", emoji: String(t.emoji || ""), hideInList: t.hideInList === true })));
  const names = new Set(JOB_TYPES.map((t) => t.name));
  const legacy = [...DEFAULT_LEGACY_TYPES, ...((s && s.legacyTypes) || [])];
  const seen = new Set();
  LEGACY_JOB_TYPES.splice(0, LEGACY_JOB_TYPES.length, ...legacy.filter((t) => t && t.name && !names.has(t.name) && !seen.has(t.name) && seen.add(t.name)).map((t) => ({ name: String(t.name), color: t.color || "#475569", emoji: String(t.emoji || "") })));
  const snips = s && Array.isArray(s.snippets) ? s.snippets : DEFAULT_SNIPPETS;
  DETAIL_SNIPPETS.splice(0, DETAIL_SNIPPETS.length, ...snips.map(String));
  const wash = s && Array.isArray(s.washItems) ? s.washItems : DEFAULT_WASH_ITEMS;
  WASH_ITEMS.splice(0, WASH_ITEMS.length, ...wash.map(String));
  CHEMICALS.splice(0, CHEMICALS.length, ...(s && Array.isArray(s.chemicals) ? s.chemicals : []).map(String));
}

// รูปในหน้า Report: 4 ช่วง ช่วงละไม่เกิน 10 รูป
export const PHOTO_PHASES = [
  { key: "before", label: "รูปก่อนเริ่มงาน", file: "ก่อนเริ่มงาน" },
  { key: "during", label: "รูประหว่างทำงาน", file: "ระหว่างทำงาน" },
  { key: "after",  label: "รูปหลังจบงาน", file: "หลังจบงาน" },
  { key: "issues", label: "รูปปัญหาที่พบ", file: "ปัญหาที่พบ" },
];
export const MAX_PHOTOS = 10;
