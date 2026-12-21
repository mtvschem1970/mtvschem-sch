// MTVSCHEM SCH - ส่งแจ้งเตือนเข้ามือถือหัวหน้างาน (Firebase Cloud Messaging ใช้ได้ฟรี)
//
// ติดตั้ง
//  1) script.google.com -> โปรเจกต์ใหม่ -> วางโค้ดนี้
//  2) Project Settings (รูปเฟือง) -> ติ๊ก Show appsscript.json แล้ววางเนื้อหาจาก apps-script/notify.appsscript.json
//     ไม่ต้องใช้กุญแจลับ: สคริปต์ส่งด้วยสิทธิ์บัญชี Google ของผู้ Deploy (ต้องเป็นเจ้าของโปรเจกต์ Firebase)
//     จากนั้นกด Run ฟังก์ชัน testSend หนึ่งครั้งเพื่อให้สิทธิ์และตรวจว่าเรียก FCM ได้
//  3) Deploy -> New deployment -> Web app -> Execute as: Me | Who has access: Anyone
//  4) คัดลอกลิงก์ /exec ไปใส่ NOTIFY_URL ใน js/config.js
//
// ทำได้ 3 อย่าง: แจ้งหัวหน้างานที่ถูกมอบให้จัดทีม · แจ้งงานใหม่ (action = newJob) · ตั้งรหัสผ่านใหม่ให้ผู้ใช้ (action = resetPassword)
// ใครเรียกได้: แอดมินที่ล็อกอินอยู่ (newJob เรียกได้ทั้งแอดมินและหัวหน้างาน) · ข้อความสร้างจากข้อมูลงานในฐานข้อมูลเท่านั้น (ส่งข้อความเองไม่ได้)

var FIREBASE_API_KEY = 'AIzaSyDkr5201JrD0lTnAMUiYXZ-_aqnN13P3ao';
var FIREBASE_PROJECT = 'mtvschem-sch';

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    if (req.action === 'resetPassword') return out_(resetPassword_(req));
    if (req.action === 'newJob') return out_(newJob_(req));
    if (!/^[A-Za-z0-9_-]+$/.test(String(req.jobId || ''))) return out_({ ok: false, error: 'bad job' });
    var uid = uidFromToken_(req.idToken);
    if (!uid) return out_({ ok: false, error: 'unauthorized' });
    var me = getDoc_('users/' + uid, req.idToken);
    if (!me || me.role !== 'admin' || me.active === false) return out_({ ok: false, error: 'unauthorized' });

    var job = getDoc_('jobs/' + req.jobId, req.idToken);
    if (!job || !/^[A-Za-z0-9_-]+$/.test(String(job.leadUid || ''))) return out_({ ok: false, error: 'no lead' });
    var lead = getDoc_('users/' + job.leadUid, req.idToken);
    if (!lead || lead.active === false) return out_({ ok: false, error: 'no lead' });
    var tokens = lead.fcmTokens || [];
    if (!tokens.length) return out_({ ok: false, error: 'no device' });

    var date = thDate_(job.startDate) + (job.endDate && job.endDate !== job.startDate ? ' - ' + thDate_(job.endDate) : '');
    var data = {
      title: 'มีงานรอคุณจัดทีม',
      body: date + ' · ' + String(job.title || '').slice(0, 80) + '\nแตะเพื่อเลือกรายชื่อพนักงาน',
      jobId: String(req.jobId), kind: 'team'
    };
    var sent = pushAll_(tokens, data);
    return out_(sent ? { ok: true, sent: sent } : { ok: false, error: 'send failed' });
  } catch (err) {
    console.error(err);
    return out_({ ok: false, error: String(err) });
  }
}

// ส่งให้ทุกเครื่องของผู้ใช้หนึ่งคน (5 เครื่องล่าสุด) คืนจำนวนที่ส่งได้
function pushAll_(tokens, data) {
  var sent = 0;
  tokens.slice(-5).forEach(function (t) {
    var r = fcmSend_({ message: { token: t, data: data, webpush: { headers: { Urgency: 'high', TTL: '86400' } } } });
    if (r.getResponseCode() === 200) sent++;
    else console.warn(r.getResponseCode() + ' ' + r.getContentText().slice(0, 300));
  });
  return sent;
}

// มีงานใหม่: แจ้งแอดมินและหัวหน้างานทุกคนที่เปิดรับแจ้งเตือน ยกเว้นคนที่เพิ่ม · คนที่ถูกมอบให้จัดทีมได้ข้อความ "รอคุณจัดทีม" แทน
// กันส่งซ้ำ/ส่งรัว: งานละครั้งเดียว และต้องเป็นงานที่เพิ่งสร้างไม่เกิน 2 วันและยังไม่จบ
function newJob_(req) {
  var id = String(req.jobId || '');
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return { ok: false, error: 'bad job' };
  var uid = uidFromToken_(req.idToken);
  if (!uid) return { ok: false, error: 'unauthorized' };
  var me = getDoc_('users/' + uid, req.idToken);
  if (!me || ['admin', 'planner'].indexOf(me.role) < 0 || me.active === false) return { ok: false, error: 'unauthorized' };
  var job = getDoc_('jobs/' + id, req.idToken);
  if (!job) return { ok: false, error: 'no job' };
  var today = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd');
  if (!(new Date() - new Date(job.createdAt) < 2 * 864e5) || String(job.endDate || job.startDate) < today) return { ok: false, error: 'too old' };
  var cache = CacheService.getScriptCache();
  if (cache.get('new_' + id)) return { ok: true, sent: 0, lead: 'sent' };
  cache.put('new_' + id, '1', 21600);

  var date = thDate_(job.startDate) + (job.endDate && job.endDate !== job.startDate ? ' - ' + thDate_(job.endDate) : '');
  var line = date + ' · ' + String(job.title || '').slice(0, 80);
  var leadUid = job.leadUid && !(job.employeeIds || []).length ? job.leadUid : '';
  var sent = 0, lead = leadUid ? 'no device' : '';
  var users;
  try { users = listUsers_(); } catch (err) { cache.remove('new_' + id); throw err; }
  users.forEach(function (u) {
    if (u.id === uid || u.active === false || ['admin', 'planner'].indexOf(u.role) < 0 || !(u.fcmTokens || []).length) return;
    var isLead = u.id === leadUid;
    var n = pushAll_(u.fcmTokens, isLead
      ? { title: 'มีงานรอคุณจัดทีม', body: line + '\nแตะเพื่อเลือกรายชื่อพนักงาน', jobId: id, kind: 'team' }
      : { title: 'มีงานใหม่', body: line + (job.province ? ' · ' + job.province : '') + '\nเพิ่มโดย ' + String(me.name || '-').slice(0, 60), jobId: id, kind: 'new' });
    sent += n;
    if (isLead) lead = n ? 'sent' : 'send failed';
  });
  return { ok: true, sent: sent, lead: lead };
}

// รายชื่อผู้ใช้ทั้งหมด อ่านด้วยสิทธิ์เจ้าของโปรเจกต์ (หัวหน้างานอ่านรายชื่อเองไม่ได้ตาม Rules) — ไม่ส่งรายชื่อกลับไปให้ผู้เรียก
function listUsers_() {
  var r = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/databases/(default)/documents/users?pageSize=300', {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': FIREBASE_PROJECT }, muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) throw new Error('users ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200));
  return (JSON.parse(r.getContentText()).documents || []).map(function (d) {
    var o = { id: d.name.split('/').pop() }, f = d.fields || {};
    Object.keys(f).forEach(function (k) { o[k] = val_(f[k]); });
    return o;
  });
}

// แอดมินตั้งรหัสผ่านใหม่ให้ผู้ใช้ที่ลืมรหัส (บัญชีใช้ชื่อผู้ใช้ ไม่มีอีเมลจริง จึงส่งลิงก์รีเซ็ตไม่ได้)
// ใช้สิทธิ์เจ้าของโปรเจกต์ (scope identitytoolkit) · ผู้เรียกต้องเป็นแอดมินที่ยังเปิดใช้งาน และตั้งให้ได้เฉพาะบัญชีที่มีใน users
function resetPassword_(req) {
  var pw = String(req.password || ''), target = String(req.uid || '');
  if (!/^[A-Za-z0-9_-]+$/.test(target)) return { ok: false, error: 'bad user' };
  if (pw.length < 6 || pw.length > 60) return { ok: false, error: 'รหัสผ่านต้องยาว 6-60 ตัว' };
  var uid = uidFromToken_(req.idToken);
  if (!uid) return { ok: false, error: 'unauthorized' };
  var me = getDoc_('users/' + uid, req.idToken);
  if (!me || me.role !== 'admin' || me.active === false) return { ok: false, error: 'unauthorized' };
  var user = getDoc_('users/' + target, req.idToken);
  if (!user || !user.role) return { ok: false, error: 'ไม่พบผู้ใช้นี้' };
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/accounts:update', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': FIREBASE_PROJECT },
    payload: JSON.stringify({ localId: target, password: pw })
  });
  if (r.getResponseCode() === 200) return { ok: true };
  console.error(r.getResponseCode() + ' ' + r.getContentText().slice(0, 300));
  return { ok: false, error: 'ระบบล็อกอินไม่ยอมรับ (' + r.getResponseCode() + ')' };
}

function doGet() { return out_({ ok: true, service: 'mtvschem-notify' }); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function thDate_(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? Number(p[2]) + '/' + Number(p[1]) + '/' + (Number(p[0]) + 543) : ''; }

function uidFromToken_(idToken) {
  if (!idToken) return null;
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) return null;
  var users = JSON.parse(r.getContentText()).users;
  return users && users.length ? users[0].localId : null;
}

// อ่านเอกสาร Firestore ด้วยสิทธิ์ของผู้เรียก (ถูกคุมด้วย Security Rules)
function getDoc_(path, idToken) {
  var r = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/databases/(default)/documents/' + path, {
    headers: { Authorization: 'Bearer ' + idToken }, muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) return null;
  var f = JSON.parse(r.getContentText()).fields || {}, o = {};
  Object.keys(f).forEach(function (k) { o[k] = val_(f[k]); });
  return o;
}
function val_(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(val_);
  return null;
}

// เรียก FCM ด้วยสิทธิ์ของเจ้าของสคริปต์ (scope firebase.messaging) คิดโควตาที่โปรเจกต์ Firebase ของเรา
function fcmSend_(payload) {
  return UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/messages:send', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': FIREBASE_PROJECT },
    payload: JSON.stringify(payload)
  });
}

// กด Run เพื่อตรวจสิทธิ์: ไม่ส่งอะไรจริง · ผลที่ถูกต้องคือ 400 INVALID_ARGUMENT (เพราะ token ปลอม) · 401/403 = สิทธิ์ยังไม่ได้
function testSend() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL); // ถ้ายังให้สิทธิ์ไม่ครบ จะเด้งขอสิทธิ์ใหม่
  console.log('สิทธิ์ที่ได้รับ: ' + ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL).getAuthorizedScopes().join(' '));
  var r = fcmSend_({ validate_only: true, message: { token: 'test', data: { title: 'test' } } });
  console.log(r.getResponseCode() + ' ' + r.getContentText());
  var us = listUsers_();
  console.log('อ่านรายชื่อผู้ใช้ได้ ' + us.length + ' บัญชี · เปิดรับแจ้งเตือนแล้ว ' + us.filter(function (u) { return (u.fcmTokens || []).length; }).length + ' บัญชี');
}