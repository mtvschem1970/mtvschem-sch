// MTVSCHEM SCH - รับรูปจากหน้าเว็บแล้วเก็บลง Google Drive ของเจ้าของสคริปต์
// ติดตั้ง: script.google.com -> โปรเจกต์ใหม่ -> วางโค้ดนี้ -> Deploy > New deployment > Web app
//          Execute as: Me | Who has access: Anyone  (ใครจะอัปโหลดได้ ต้องล็อกอินระบบและเป็นแอดมินหรือหัวหน้างาน ตามที่ตรวจในโค้ดด้านล่าง)
// โฟลเดอร์หลัก: "รวมรูปงานภายนอก" > โฟลเดอร์ย่อย "<ชื่องาน> <วันที่เริ่มงาน>"

var ROOT_NAME = 'รวมรูปงานภายนอก';
var FIREBASE_API_KEY = 'AIzaSyDkr5201JrD0lTnAMUiYXZ-_aqnN13P3ao';
var FIREBASE_PROJECT = 'mtvschem-sch';

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var uid = verifyUser_(req.idToken);
    if (!uid) return out_({ ok: false, error: 'unauthorized' });
    var lock = LockService.getScriptLock();
    lock.waitLock(25000);
    try {
      if (req.action === 'upload') return out_(upload_(req));
      if (req.action === 'delete') return out_(remove_(req));
      return out_({ ok: false, error: 'bad action' });
    } finally { lock.releaseLock(); }
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  }
}

function doGet() { return out_({ ok: true, service: 'mtvschem-drive-upload' }); }

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ตรวจว่า idToken เป็นของผู้ใช้ Firebase จริง และเป็นแอดมินหรือหัวหน้างานที่ยังเปิดใช้งาน (users/{uid}.role)
function verifyUser_(idToken) {
  if (!idToken) return null;
  var cache = CacheService.getScriptCache();
  var key = 'e' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken));
  var hit = cache.get(key);
  if (hit) return hit;
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true
  });
  if (r.getResponseCode() !== 200) return null;
  var users = JSON.parse(r.getContentText()).users;
  if (!users || !users.length) return null;
  var uid = users[0].localId;
  var d = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/' + FIREBASE_PROJECT + '/databases/(default)/documents/users/' + uid, {
    headers: { Authorization: 'Bearer ' + idToken }, muteHttpExceptions: true
  });
  if (d.getResponseCode() !== 200) return null;
  var f = JSON.parse(d.getContentText()).fields || {};
  if (!f.role || ['admin', 'planner'].indexOf(f.role.stringValue) < 0) return null;
  if (f.active && f.active.booleanValue === false) return null;
  cache.put(key, uid, 300);
  return uid;
}

function clean_(s) { return String(s || '').replace(/[\\\/:*?"<>|#%]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'ไม่มีชื่อ'; }

function child_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function upload_(req) {
  var root = child_(DriveApp.getRootFolder(), ROOT_NAME);
  var job = child_(root, clean_(req.title) + ' ' + clean_(req.startDate));
  var blob = Utilities.newBlob(Utilities.base64Decode(req.data), 'image/jpeg', clean_(req.name) + '.jpg');
  var file = job.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { ok: true, id: file.getId(), folderUrl: job.getUrl() };
}

function remove_(req) {
  var file = DriveApp.getFileById(req.id);
  // ลบได้เฉพาะไฟล์ที่อยู่ใต้โฟลเดอร์หลักของระบบนี้
  var ok = false, parents = file.getParents();
  while (parents.hasNext()) {
    var gp = parents.next().getParents();
    while (gp.hasNext()) if (gp.next().getName() === ROOT_NAME) ok = true;
  }
  if (!ok) return { ok: false, error: 'not allowed' };
  file.setTrashed(true);
  return { ok: true };
}
