// ค่าเชื่อมต่อ Firebase (โปรเจกต์ mtvschem-sch)
// ค่าเหล่านี้ไม่ใช่ความลับ (ใส่ในหน้าเว็บได้) ข้อมูลถูกป้องกันด้วยการล็อกอิน + Firestore Security Rules (firestore.rules)
//
// ถ้าเปลี่ยนกลับเป็น "YOUR_..." เว็บจะทำงานใน "โหมดทดลอง" (เก็บข้อมูลในเบราว์เซอร์เครื่องนั้นเท่านั้น)

export const firebaseConfig = {
  apiKey: "AIzaSyDkr5201JrD0lTnAMUiYXZ-_aqnN13P3ao",
  authDomain: "mtvschem-sch.firebaseapp.com",
  projectId: "mtvschem-sch",
  storageBucket: "mtvschem-sch.firebasestorage.app",
  messagingSenderId: "484727775824",
  appId: "1:484727775824:web:5562c48cc8d27db4bf6755",
};

// แจ้งเตือนหัวหน้างานบนมือถือ (ว่างไว้ = ปิด)
// PUSH_VAPID_KEY: Firebase Console → Project settings → Cloud Messaging → Web Push certificates (กุญแจสาธารณะ ใส่ในเว็บได้)
// NOTIFY_URL: ลิงก์ Web App ของ apps-script/notify.gs
export const PUSH_VAPID_KEY = "BLojRhZ5UWPl_IW8MWV0AIA0pVp9xhb-Ibc8szYixZS5sSyFmnb4oBs1sDVuhRoh6Z7KLuC5r-4bYWRU4uLn0k0";
export const NOTIFY_URL = "https://script.google.com/macros/s/AKfycbwAoGflZUmgw_bgt1b4DAnCIGD7zWB4cflouG4b2vs67HTDG8uSAr9yyLSpGE8w70SC/exec";

// ลิงก์ Web App ของ Google Apps Script ที่รับรูปไปเก็บใน Google Drive (ดู apps-script/drive-upload.gs) — ว่างไว้ = ปิดการแนบรูป
export const DRIVE_UPLOAD_URL = "https://script.google.com/macros/s/AKfycbwW1qL2wgq5qWz_NrviKDcUR1wm_-Dmj0b_nsDXpSVhxb1C_CjE6pClsmTdwbMLSnqPdA/exec";
