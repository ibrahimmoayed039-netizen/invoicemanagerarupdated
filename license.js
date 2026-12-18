// license.js — نظام تفعيل محلي بالكامل (بدون إنترنت وبدون خادم)
// المفتاح مقفول على عنوان MAC لجهاز المستخدم، ويحمل مدة صلاحية (أو تفعيل دائم)
// موقّعة رقمياً بحيث لا يمكن توليد مفتاح صالح إلا من ملف مولد المفاتيح
// (key-generator.html) الذي يستخدم نفس المفتاح السرّي أدناه.
//
// ⚠️ مهم: SECRET هنا يجب أن يطابق تماماً SECRET الموجود داخل key-generator.html
// غيّره إلى قيمة عشوائية خاصة بك قبل التوزيع النهائي على العملاء، وحافظ على
// تطابق القيمتين معاً (لن تعمل المفاتيح القديمة إذا غيّرته بعد توزيعها).

const os = require('os');
const crypto = require('crypto');
const fs = require('fs');
const { execSync } = require('child_process');

const SECRET = 'K7pXz2Qf9Wm4Rt6Yb1Ln8Vd3Hs5Gc0Ap-InvoiceManagerAR';
const PERMANENT = 0xffffffff; // قيمة خاصة تعني "تفعيل دائم بدون تاريخ انتهاء"
const B32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// ---------------- Base32 (بدون حشو، للأطوال المستخدمة هنا فقط) ----------------
function base32Encode(buffer) {
  let bits = '';
  for (const byte of buffer) bits += byte.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < bits.length; i += 5) {
    out += B32_ALPHABET[parseInt(bits.substr(i, 5).padEnd(5, '0'), 2)];
  }
  return out;
}
function base32Decode(str) {
  let bits = '';
  for (const ch of String(str || '').toUpperCase()) {
    const idx = B32_ALPHABET.indexOf(ch);
    if (idx === -1) continue; // تجاهل الشرطات والمسافات وأي رمز غير صالح
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.substr(i, 8), 2));
  return Buffer.from(bytes);
}
function formatGroups(str, size) {
  const groups = [];
  for (let i = 0; i < str.length; i += size) groups.push(str.slice(i, i + size));
  return groups.join('-');
}

// ---------------- تحديد عنوان MAC الثابت لهذا الحاسوب ----------------
function pickMac() {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (iface.internal) continue;
      if (!iface.mac || iface.mac === '00:00:00:00:00:00') continue;
      candidates.push({ name, mac: iface.mac });
    }
  }
  if (!candidates.length) return null;
  // نفضّل بطاقة الشبكة الفعلية (لان/واي فاي) على أي بطاقة افتراضية (VPN، VMware، إلخ)
  // لأن هذه الأخيرة قد يتغيّر عنوانها أو لا تكون متاحة دائماً
  const isVirtual = (name) => /virtual|vmware|vbox|hyper-v|tap|tailscale|radmin|docker|veth|loopback|wsl|zerotier/i.test(name);
  candidates.sort((a, b) => {
    const av = isVirtual(a.name) ? 1 : 0;
    const bv = isVirtual(b.name) ? 1 : 0;
    if (av !== bv) return av - bv;
    return a.name.localeCompare(b.name);
  });
  return candidates[0].mac.toUpperCase();
}

function hashOfMac(mac) {
  const full = crypto.createHash('sha256').update('InvoiceManagerAR|' + mac).digest();
  return full.subarray(0, 5); // 40 بت — تكفي هذه الفئة من الاستخدام
}

// معرّف الجهاز الثابت من النظام (لا يتأثر بالإنترنت ولا ببطاقات الشبكة)
let _guidCache;
function getMachineGuid() {
  if (_guidCache !== undefined) return _guidCache;
  let g = null;
  try {
    if (process.platform === 'win32') {
      const out = execSync('reg query "HKLM\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid',
        { encoding: 'utf8', timeout: 4000, windowsHide: true });
      const m = out.match(/MachineGuid\s+REG_SZ\s+([^\s]+)/i);
      if (m) g = m[1];
    } else if (process.platform === 'darwin') {
      const out = execSync('ioreg -rd1 -c IOPlatformExpertDevice', { encoding: 'utf8', timeout: 4000 });
      const m = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
      if (m) g = m[1];
    } else {
      for (const f of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
        if (fs.existsSync(f)) { g = fs.readFileSync(f, 'utf8').trim(); break; }
      }
    }
  } catch (e) { g = null; }
  _guidCache = g ? String(g).toUpperCase() : null;
  return _guidCache;
}

function guidHash() {
  const g = getMachineGuid();
  if (!g) return null;
  const full = crypto.createHash('sha256').update('InvoiceManagerAR|GUID|' + g).digest();
  return full.subarray(0, 5);
}

function machineHash5() {
  const g = guidHash();
  if (g) return g;
  const mac = pickMac();
  if (mac) return hashOfMac(mac);
  return hashOfMac('NO-MAC-FOUND');
}

// كل عناوين MAC المتاحة الآن (ويندوز يخفي بطاقة الواي فاي/الشبكة عند فصل الإنترنت،
// فيتغيّر "أول MAC" ويظهر خطأ device_mismatch). لذلك نقبل أي MAC موجود حالياً.
function allMacHashes() {
  const ifaces = os.networkInterfaces();
  const out = [];
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name]) {
      if (!iface.mac || iface.mac === '00:00:00:00:00:00') continue;
      out.push(hashOfMac(iface.mac.toUpperCase()));
    }
  }
  return out;
}

// ربط محلي: عند نجاح التفعيل نحفظ بصمة الجهاز، فيستمر العمل بدون إنترنت
function bindTag(hash5) {
  return crypto.createHmac('sha256', SECRET)
    .update(Buffer.concat([hash5, Buffer.from('|' + os.hostname() + '|' + os.platform())]))
    .digest('hex').slice(0, 16);
}
function getBound(db) {
  try {
    const st = db && db.getSettings && db.getSettings();
    if (!st || !st.licenseBoundHash || !st.licenseBoundTag) return null;
    const h = Buffer.from(String(st.licenseBoundHash), 'hex');
    if (h.length !== 5) return null;
    return bindTag(h) === st.licenseBoundTag ? h : null;
  } catch (e) { return null; }
}

// رمز الجهاز الذي يُعرض للمستخدم ويرسله للمطوّر لتوليد مفتاح خاص بحاسوبه
function getDeviceId(db) {
  const bound = getBound(db);
  return formatGroups(base32Encode(bound || machineHash5()), 4); // مثال: AB3F-9KXQ
}

function sign(hash5, expiryUint32) {
  const expBuf = Buffer.alloc(4);
  expBuf.writeUInt32BE(expiryUint32 >>> 0, 0);
  const h = crypto.createHmac('sha256', SECRET).update(Buffer.concat([hash5, expBuf])).digest();
  return h.subarray(0, 6); // توقيع 48 بت
}

// يفكّك مفتاح التفعيل ويتحقق من: التوقيع، تطابق الجهاز، وتاريخ الانتهاء
function verifyKey(rawKey, db) {
  let result_hash = null;
  const cleaned = String(rawKey || '').replace(/[^A-Za-z2-7]/g, '');
  if (cleaned.length !== 24) return { ok: false, reason: 'format' };
  const bytes = base32Decode(cleaned);
  if (bytes.length !== 15) return { ok: false, reason: 'format' };

  const keyHash5 = bytes.subarray(0, 5);
  const expiry = bytes.readUInt32BE(5);
  const sig = bytes.subarray(9, 15);

  const expected = sign(keyHash5, expiry);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(sig, expected)) {
    return { ok: false, reason: 'invalid' };
  }

  const bound = getBound(db);
  const gh = guidHash();
  const matches = (bound && keyHash5.equals(bound)) ||
    (gh && keyHash5.equals(gh)) ||
    allMacHashes().some((h) => keyHash5.equals(h));
  if (!matches) return { ok: false, reason: 'device_mismatch' };
  result_hash = keyHash5;

  if (expiry !== PERMANENT) {
    const expiryDate = new Date(expiry * 1000);
    if (expiryDate.getTime() < Date.now()) return { ok: false, reason: 'expired', expiryDate };
    return { ok: true, permanent: false, expiryDate, hash: result_hash };
  }
  return { ok: true, permanent: true, expiryDate: null, hash: result_hash };
}

function checkStoredLicense(db) {
  const settings = db.getSettings();
  const key = settings && settings.licenseKey;
  if (!key) return { ok: false, reason: 'missing' };
  const r = verifyKey(key, db);
  // ترقية الأجهزة المفعّلة سابقاً: نحفظ البصمة عند أول تحقق ناجح ليعمل بدون إنترنت
  if (r.ok && r.hash && !getBound(db)) {
    try {
      db.updateSettings({ licenseBoundHash: r.hash.toString('hex'), licenseBoundTag: bindTag(r.hash) });
    } catch (e) {}
  }
  if (r.hash) delete r.hash;
  return r;
}

function activate(db, rawKey) {
  const result = verifyKey(rawKey, db);
  if (result.ok) {
    db.updateSettings({
      licenseKey: String(rawKey || '').trim().toUpperCase(),
      licenseBoundHash: result.hash.toString('hex'),
      licenseBoundTag: bindTag(result.hash),
    });
  }
  if (result.hash) delete result.hash;
  return result;
}

function deactivate(db) {
  db.updateSettings({ licenseKey: '', licenseBoundHash: '', licenseBoundTag: '' });
  return { ok: true };
}

module.exports = { getDeviceId, verifyKey, checkStoredLicense, activate, deactivate };
