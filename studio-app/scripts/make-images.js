// Draws the app's images. Run: npx electron scripts/make-images.js
//   src/main/app-icon.png  window and taskbar icon
//   build/icon.ico         the exe's icon (used at build time)
//   build/splash.bmp       shown the moment the exe is opened, while it unpacks (5-15 s), so the
//                          teacher sees that it is opening and does not click it again
// Icon: "SD" in Heebo Light on a plum circle, a short antique-rose line under it.
// Re-run only when the images or the colors change; the files are kept in git.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const fontUrl = 'file:///' + path.join(ROOT, 'src', 'renderer', 'fonts', 'Heebo.ttf').replace(/\\/g, '/');
const FONT_CSS = `@font-face { font-family: Heebo; src: url("${fontUrl}"); font-weight: 100 900; }
  body { margin: 0; overflow: hidden; }`;

const ICON = 256;
const icon = `<body style="background:transparent">
<svg xmlns="http://www.w3.org/2000/svg" width="${ICON}" height="${ICON}" viewBox="0 0 256 256">
  <circle cx="128" cy="128" r="120" fill="#6E3F55"/>
  <text x="128" y="150" text-anchor="middle" font-family="Heebo" font-weight="300" font-size="74" letter-spacing="6" fill="#F8F4F2">SD</text>
  <path d="M70 182 L186 182" stroke="#E2B49C" stroke-width="6" stroke-linecap="round"/>
</svg></body>`;

// The splash: the sidebar's logo, large, on cream, and a line saying it is opening.
const SPLASH = [520, 320];
const splash = `<body style="background:#F8F4F2;width:${SPLASH[0]}px;height:${SPLASH[1]}px;font-family:Heebo">
<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:#6E3F55;border:1px solid #EADFDB;box-sizing:border-box">
  <svg width="86" height="48" viewBox="0 0 54 30" fill="none">
    <path d="M4 27 C 14 4, 40 4, 50 27" stroke="#B98A73" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="27" cy="8.2" r="3.2" fill="#6E3F55"/>
  </svg>
  <div style="font-size:14px;letter-spacing:0.42em;margin-left:0.42em;color:#6E6466">STUDIO</div>
  <div style="font-size:38px;font-weight:300;letter-spacing:0.28em;margin-left:0.28em;line-height:1">DEMO</div>
  <div dir="rtl" style="margin-top:26px;font-size:17px;color:#6E6466">התוכנה נפתחת…</div>
</div></body>`;

// .ico with one 256x256 PNG inside (Windows Vista and later read PNG-in-ICO).
function pngToIco(png) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry.writeUInt8(0, 0); entry.writeUInt8(0, 1); // 0 = 256
  entry.writeUInt8(0, 2); entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png.length, 8); entry.writeUInt32LE(6 + 16, 12);
  return Buffer.concat([header, entry, png]);
}

// 24-bit BMP (bottom-up rows, BGR, rows padded to 4 bytes) from Electron's BGRA bitmap.
function toBmp(image) {
  const { width, height } = image.getSize();
  const bgra = image.toBitmap();
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const pixels = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = (height - 1 - y) * rowSize + x * 3;
      pixels[dst] = bgra[src]; pixels[dst + 1] = bgra[src + 1]; pixels[dst + 2] = bgra[src + 2];
    }
  }
  const head = Buffer.alloc(54);
  head.write('BM', 0);
  head.writeUInt32LE(54 + pixels.length, 2);
  head.writeUInt32LE(54, 10);
  head.writeUInt32LE(40, 14);
  head.writeInt32LE(width, 18); head.writeInt32LE(height, 22);
  head.writeUInt16LE(1, 26); head.writeUInt16LE(24, 28);
  head.writeUInt32LE(pixels.length, 34);
  head.writeInt32LE(2835, 38); head.writeInt32LE(2835, 42);
  return Buffer.concat([head, pixels]);
}

async function render(body, width, height, transparent) {
  const win = new BrowserWindow({ width, height, show: false, frame: false, transparent, useContentSize: true, webPreferences: { offscreen: true } });
  // A real file (not a data: URL), so the page may load the font from the app's folder.
  const page = path.join(os.tmpdir(), `pilates-image-${width}x${height}-${Date.now()}.html`);
  fs.writeFileSync(page, `<html><head><meta charset="utf-8"><style>${FONT_CSS}</style></head>${body}</html>`);
  await win.loadFile(page);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  await new Promise((r) => setTimeout(r, 300));
  const img = (await win.webContents.capturePage({ x: 0, y: 0, width, height })).resize({ width, height });
  win.destroy();
  fs.unlinkSync(page);
  return img;
}

// Each image closes its own window; that must not end the script before the next one is drawn.
app.on('window-all-closed', () => {});
app.whenReady().then(() => main().catch((e) => { console.error('FAILED:', e && e.stack); app.exit(1); }));
async function main() {
  fs.mkdirSync(path.join(ROOT, 'build'), { recursive: true });
  const iconPng = (await render(icon, ICON, ICON, true)).toPNG();
  fs.writeFileSync(path.join(ROOT, 'src', 'main', 'app-icon.png'), iconPng);
  fs.writeFileSync(path.join(ROOT, 'build', 'icon.ico'), pngToIco(iconPng));
  const splashImg = await render(splash, SPLASH[0], SPLASH[1], false);
  fs.writeFileSync(path.join(ROOT, 'build', 'splash.bmp'), toBmp(splashImg));
  fs.writeFileSync(path.join(os.tmpdir(), 'pilates-splash-preview.png'), splashImg.toPNG());
  console.log('written: src/main/app-icon.png, build/icon.ico, build/splash.bmp');
  app.quit();
}
