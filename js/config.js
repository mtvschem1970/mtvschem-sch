// ใส่ค่าจาก Firebase Console → Project settings → Your apps → Web app (SDK setup and configuration)
// ค่าเหล่านี้ไม่ใช่ความลับ (ใส่ในหน้าเว็บได้) ข้อมูลถูกป้องกันด้วยการล็อกอิน + Firestore Security Rules
//
// ถ้ายังเป็น "YOUR_..." อยู่ เว็บจะทำงานใน "โหมดทดลอง" (เก็บข้อมูลในเบราว์เซอร์เครื่องนี้เท่านั้น)

export const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};
