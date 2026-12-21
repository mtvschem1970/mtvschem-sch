// MTVSCHEM SCH - ส่งแจ้งเตือนเข้ามือถือหัวหน้างาน (Firebase Cloud Messaging ใช้ได้ฟรี)
//
// ติดตั้ง
//  1) script.google.com -> โปรเจกต์ใหม่ -> วางโค้ดนี้
//  2) Project Settings (รูปเฟือง) -> Script Properties -> Add: ชื่อ SERVICE_ACCOUNT
//     ค่า = เนื้อหาทั้งไฟล์ JSON ที่ได้จาก Firebase Console -> Project settings -> Service accounts -> Generate new private key
//     *** ไฟล์นี้เป็นความลับ ห้ามใส่ในโค้ด ห้ามอัปขึ้น GitHub ***
//  3) Deploy -> New deployment -> Web app -> Execute as: Me | Who has access: Anyone
//  4) คัดลอกลิงก์ /exec ไปใส่ NOTIFY_URL ใน js/config.js
//
// ใครเรียกได้: เฉพาะผู้ที่ล็อกอินระบบและเป็นแอดมิน · ข้อความสร้างจากข้อมูลงานในฐานข้อมูลเท่านั้น (ส่งข้อความเองไม่ได้)

var FIREBASE_API_KEY = 'AIzaSyDkr5201JrD0lTnAMUiYXZ-_aqnN13P3ao';
var FIREBASE_PROJECT = 'mtvschem-sch';

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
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
      jobId: String(req.jobId)
    };
    var access = accessToken_();
    var sent = 0;
    tokens.slice(-5).forEach(function (t) {
      var r = UrlFetchApp.fetch('https://fcm.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/messages:send', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + access },
        payload: JSON.stringify({ message: { token: t, data: data, webpush: { headers: { Urgency: 'high', TTL: '86400' } } } })
      });
      if (r.getResponseCode() === 200) sent++;
      else console.warn(r.getResponseCode() + ' ' + r.getContentText());
    });
    return out_(sent ? { ok: true, sent: sent } : { ok: false, error: 'send failed' });
  } catch (err) {
    console.error(err);
    return out_({ ok: false, error: String(err) });
  }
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

// ขอ access token จาก service account (JWT RS256)
function accessToken_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('fcm_access');
  if (hit) return hit;
  var sa = JSON.parse(PropertiesService.getScriptProperties().getProperty('SERVICE_ACCOUNT'));
  var b64 = function (x) { return Utilities.base64EncodeWebSafe(x).replace(/=+$/, ''); };
  var now = Math.floor(Date.now() / 1000);
  var input = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
  }));
  var jwt = input + '.' + b64(Utilities.computeRsaSha256Signature(input, sa.private_key));
  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post', payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }
  });
  var token = JSON.parse(r.getContentText()).access_token;
  cache.put('fcm_access', token, 3000);
  return token;
}