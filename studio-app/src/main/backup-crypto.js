// Password protection for the USB backup: a lost USB stick must not expose
// names, phone numbers and payments. Only the copy that leaves the computer is encrypted;
// the data files and daily backups on the studio computer stay as they are.
//
// File format (still a .json file, so it can be chosen in the same "open" window):
//   { kind: 'pilates-studio-backup-encrypted', v: 1, kdf: 'scrypt', N, r, p, salt, iv, tag, data }
// The key comes from the password with scrypt; the content is AES-256-GCM, which also detects
// a wrong password or a damaged file (the tag does not match). Binary fields are base64.
// No Electron dependency: tested with plain Node.
const crypto = require('crypto');

const KIND = 'pilates-studio-backup-encrypted';
const SCRYPT = { N: 16384, r: 8, p: 1 }; // about 16 MB and a fraction of a second

function deriveKey(password, salt, { N, r, p }) {
  return crypto.scryptSync(String(password).normalize('NFC'), salt, 32, { N, r, p, maxmem: 64 * 1024 * 1024 });
}

// text (the backup JSON) -> the encrypted file's text.
// pwDate (optional, 'YYYY-MM-DD'): when this password was chosen. Stored in the clear (it is only
// a date) so a restore on another computer can say which password the backup needs.
function encrypt(text, password, { pwDate } = {}) {
  if (!password) throw new Error('no password');
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(password, salt, SCRYPT);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return JSON.stringify({
    kind: KIND, v: 1, kdf: 'scrypt', ...SCRYPT,
    ...(typeof pwDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(pwDate) ? { pwDate } : {}),
    salt: salt.toString('base64'), iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64'),
  });
}

function isEncrypted(obj) {
  return Boolean(obj) && typeof obj === 'object' && obj.kind === KIND;
}

// The encrypted file's text -> { ok: true, text } | { ok: false, reason: 'wrongPassword' | 'invalid' }
function decrypt(fileText, password) {
  let box;
  try {
    box = typeof fileText === 'string' ? JSON.parse(fileText) : fileText;
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (!isEncrypted(box) || box.v !== 1 || box.kdf !== 'scrypt') return { ok: false, reason: 'invalid' };
  // Base64 decoding quietly skips any other character, so a file someone typed into would still
  // open. Anything outside the alphabet means the file was changed: refuse it.
  const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
  if (![box.salt, box.iv, box.tag, box.data].every((v) => typeof v === 'string' && B64.test(v))) return { ok: false, reason: 'invalid' };
  const params = { N: box.N, r: box.r, p: box.p };
  if (![params.N, params.r, params.p].every(Number.isInteger) || params.N > 1 << 20) return { ok: false, reason: 'invalid' };
  try {
    const key = deriveKey(password, Buffer.from(box.salt, 'base64'), params);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'), { authTagLength: 16 });
    decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
    const text = Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8');
    return { ok: true, text };
  } catch {
    // GCM cannot tell a wrong password from a damaged file; a wrong password is far more likely.
    return { ok: false, reason: 'wrongPassword' };
  }
}

module.exports = { KIND, encrypt, decrypt, isEncrypted };
