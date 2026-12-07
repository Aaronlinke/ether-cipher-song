// APK-Werkstatt: Port der ZipForge Python-Engine (axml, apkzip, signer, builder) in den Browser.
import forge from 'node-forge';
import { deflateSync } from 'fflate';

const enc = new TextEncoder();
const concat = (parts: Uint8Array[]) => {
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
class W {
  b: number[] = [];
  u8(v: number) { this.b.push(v & 255); return this; }
  u16(v: number) { this.u8(v); this.u8(v >>> 8); return this; }
  u32(v: number) { v >>>= 0; this.u16(v & 0xffff); this.u16(v >>> 16); return this; }
  u64(v: number) { this.u32(v % 2 ** 32); this.u32(Math.floor(v / 2 ** 32)); return this; }
  bytes(a: Uint8Array) { for (const x of a) this.b.push(x); return this; }
  out() { return new Uint8Array(this.b); }
}
const u32le = (v: number) => new W().u32(v).out();
const lp = (d: Uint8Array) => concat([u32le(d.length), d]);

// ---------- CRC32
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
export function crc32(d: Uint8Array) { let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// ---------- SHA-256 (WebCrypto)
const sha256 = async (d: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", d as BufferSource));
const b64 = (d: Uint8Array) => { let s = ''; for (const x of d) s += String.fromCharCode(x); return btoa(s); };
const toBin = (d: Uint8Array) => { let s = ''; for (let i = 0; i < d.length; i += 8192) s += String.fromCharCode(...d.subarray(i, i + 8192)); return s; };
const fromBin = (s: string) => { const o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; };

// ---------- Binary XML (AndroidManifest)
const ANDROID_NS = 'http://schemas.android.com/apk/res/android';
const NO = 0xffffffff;
const ATTR_IDS: Record<string, number> = {
  theme: 0x01010000, label: 0x01010001, icon: 0x01010002, name: 0x01010003, debuggable: 0x0101000f,
  exported: 0x01010010, launchMode: 0x0101001d, screenOrientation: 0x0101001e, configChanges: 0x0101001f,
  minSdkVersion: 0x0101020c, versionCode: 0x0101021b, versionName: 0x0101021c, windowSoftInputMode: 0x0101022b,
  targetSdkVersion: 0x01010270, allowBackup: 0x01010280, hardwareAccelerated: 0x010102d3,
  usesCleartextTraffic: 0x010104ec, compileSdkVersion: 0x01010572, compileSdkVersionCodename: 0x01010573,
};
type V = string | boolean | number | { ref: number } | { hex: number };
interface El { tag: string; attrs: Record<string, V>; children: El[] }
const el = (tag: string, attrs: Record<string, V> = {}, ...children: El[]): El => ({ tag, attrs, children });
const chunk = (type: number, hdr: number, body: Uint8Array) => concat([new W().u16(type).u16(hdr).u32(8 + body.length).out(), body]);

function encodeAxml(root: El): Uint8Array {
  const used = new Set<string>();
  const walk = (e: El) => { Object.keys(e.attrs).forEach(k => k.startsWith('android:') && used.add(k.slice(8))); e.children.forEach(walk); };
  walk(root);
  const resNames = [...used].sort((a, b) => ATTR_IDS[a] - ATTR_IDS[b]);
  const strings = [...resNames]; const idx = new Map(strings.map((s, i) => [s, i]));
  const intern = (s: string) => { if (!idx.has(s)) { idx.set(s, strings.length); strings.push(s); } return idx.get(s)!; };
  const pfx = intern('android'), uri = intern(ANDROID_NS);
  const nodes: Uint8Array[] = []; let line = 1;
  const node = (t: number, body: Uint8Array) => nodes.push(chunk(t, 16, concat([new W().u32(line).u32(NO).out(), body])));
  const emit = (e: El) => {
    line++;
    const nm = intern(e.tag);
    const and = Object.keys(e.attrs).filter(k => k.startsWith('android:')).sort((a, b) => ATTR_IDS[a.slice(8)] - ATTR_IDS[b.slice(8)]);
    const plain = Object.keys(e.attrs).filter(k => !k.startsWith('android:'));
    const w = new W();
    for (const k of [...and, ...plain]) {
      const v = e.attrs[k]; const isA = k.startsWith('android:');
      const an = intern(isA ? k.slice(8) : k);
      let raw = NO, t: number, d: number;
      if (typeof v === 'boolean') { t = 0x12; d = v ? NO : 0; }
      else if (typeof v === 'object' && 'ref' in v) { t = 0x01; d = v.ref; }
      else if (typeof v === 'object' && 'hex' in v) { t = 0x11; d = v.hex; }
      else if (typeof v === 'number') { t = 0x10; d = v >>> 0; }
      else { t = 0x03; raw = d = intern(v); }
      w.u32(isA ? uri : NO).u32(an).u32(raw).u16(8).u8(0).u8(t).u32(d);
    }
    node(0x0102, concat([new W().u32(NO).u32(nm).u16(20).u16(20).u16(Object.keys(e.attrs).length).u16(0).u16(0).u16(0).out(), w.out()]));
    e.children.forEach(emit);
    node(0x0103, new W().u32(NO).u32(nm).out());
  };
  node(0x0100, new W().u32(pfx).u32(uri).out());
  emit(root);
  node(0x0101, new W().u32(pfx).u32(uri).out());
  const blobs = strings.map(s => {
    const w = new W(); const n = s.length;
    if (n > 0x7fff) w.u16(0x8000 | (n >> 16)).u16(n & 0xffff); else w.u16(n);
    for (let i = 0; i < n; i++) w.u16(s.charCodeAt(i));
    return w.u16(0).out();
  });
  const offs: number[] = []; let pos = 0; for (const b of blobs) { offs.push(pos); pos += b.length; }
  let data = concat(blobs); if (data.length % 4) data = concat([data, new Uint8Array(4 - (data.length % 4))]);
  const ow = new W(); offs.forEach(o => ow.u32(o));
  const pool = chunk(0x0001, 28, concat([new W().u32(strings.length).u32(0).u32(0).u32(28 + 4 * strings.length).u32(0).out(), ow.out(), data]));
  const rw = new W(); resNames.forEach(n => rw.u32(ATTR_IDS[n]));
  return chunk(0x0003, 8, concat([pool, chunk(0x0180, 8, rw.out()), ...nodes]));
}

// ---------- Config
export type Permission = 'camera' | 'microphone' | 'location';
export interface BuildConfig {
  appName: string; packageId: string; versionName: string; versionCode: number;
  orientation: 'auto' | 'portrait' | 'landscape'; fullscreen: boolean; permissions: Permission[];
  usbDebug: boolean; allowInternet: boolean; cleartext?: boolean; iconText: string; iconBg: string; iconFg: string; iconImage?: Blob | null;
}
const PERMS: Record<Permission, string[]> = {
  camera: ['android.permission.CAMERA'],
  microphone: ['android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS'],
  location: ['android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION'],
};
const STORED = new Set('png jpg jpeg gif webp ico mp3 mp4 m4a m4v ogg oga wav webm mkv aac 3gp woff woff2 zip gz'.split(' '));
export const MAX_ASSET_BYTES = 40 * 1024 * 1024;
export const PACKAGE_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const isLight = (c: string) => { const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16); return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6; };

export function buildManifest(cfg: BuildConfig): Uint8Array {
  const perms = [...(cfg.allowInternet ? ['android.permission.INTERNET'] : []), ...cfg.permissions.flatMap(p => PERMS[p])];
  const activity: Record<string, V> = {
    'android:name': 'forge.shell.MainActivity', 'android:exported': true, 'android:launchMode': 2,
    'android:configChanges': { hex: 0x1fb0 }, 'android:windowSoftInputMode': { hex: 0x10 },
  };
  if (cfg.orientation === 'portrait') activity['android:screenOrientation'] = 1;
  if (cfg.orientation === 'landscape') activity['android:screenOrientation'] = 6;
  const app: Record<string, V> = {
    'android:theme': { ref: isLight(cfg.iconBg) ? 0x0103012c : 0x01030129 }, 'android:label': cfg.appName,
    'android:icon': { ref: 0x7f010000 }, 'android:allowBackup': false, 'android:hardwareAccelerated': true,
    'android:usesCleartextTraffic': !!cfg.cleartext,
  };
  if (cfg.usbDebug) app['android:debuggable'] = true;
  return encodeAxml(el('manifest', {
    'android:versionCode': cfg.versionCode, 'android:versionName': cfg.versionName,
    'android:compileSdkVersion': 34, 'android:compileSdkVersionCodename': '14',
    package: cfg.packageId, platformBuildVersionCode: 34, platformBuildVersionName: 14,
  },
    el('uses-sdk', { 'android:minSdkVersion': 21, 'android:targetSdkVersion': 34 }),
    ...perms.map(p => el('uses-permission', { 'android:name': p })),
    el('application', app, el('activity', activity, el('intent-filter', {},
      el('action', { 'android:name': 'android.intent.action.MAIN' }),
      el('category', { 'android:name': 'android.intent.category.LAUNCHER' })))),
  ));
}

function arscFor(tpl: Uint8Array, pkg: string) {
  const dv = new DataView(tpl.buffer, tpl.byteOffset, tpl.byteLength); let off = 12;
  while (off < tpl.length) {
    const type = dv.getUint16(off, true), size = dv.getUint32(off + 4, true);
    if (type === 0x0200) {
      const out = tpl.slice(); const name = new Uint8Array(256);
      for (let i = 0; i < Math.min(pkg.length, 127); i++) { name[i * 2] = pkg.charCodeAt(i) & 255; name[i * 2 + 1] = pkg.charCodeAt(i) >> 8; }
      out.set(name, off + 12); return out;
    }
    off += size;
  }
  throw new Error('resources.arsc ohne Paket-Chunk');
}

// ---------- Icons (Canvas)
async function canvasPng(c: HTMLCanvasElement) { const b: Blob = await new Promise(r => c.toBlob(x => r(x!), 'image/png')); return new Uint8Array(await b.arrayBuffer()); }
export async function renderIcons(cfg: BuildConfig): Promise<Record<string, Uint8Array>> {
  const A = 432, SAFE = 264, CROP = 288;
  const mk = (s: number) => { const c = document.createElement('canvas'); c.width = c.height = s; return c; };
  const fg = mk(A), fx = fg.getContext('2d')!;
  if (cfg.iconImage) {
    const img = await createImageBitmap(cfg.iconImage); const side = Math.min(img.width, img.height);
    fx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, (A - SAFE) / 2, (A - SAFE) / 2, SAFE, SAFE);
  } else {
    fx.fillStyle = cfg.iconFg; fx.textAlign = 'center'; fx.textBaseline = 'middle';
    let size = 240; fx.font = `bold ${size}px monospace`;
    const m = fx.measureText(cfg.iconText || 'Ω'); size = Math.max(8, Math.floor(size * Math.min(190 / Math.max(m.width, 1), 190 / 240 * 1.3)));
    fx.font = `bold ${size}px monospace`; fx.fillText(cfg.iconText || 'Ω', A / 2, A / 2 + size * 0.05);
  }
  const bg = mk(A), bx = bg.getContext('2d')!; bx.fillStyle = cfg.iconBg; bx.fillRect(0, 0, A, A);
  const flat = mk(CROP), lx = flat.getContext('2d')!;
  lx.beginPath(); (lx as any).roundRect ? (lx as any).roundRect(0, 0, CROP, CROP, CROP * 0.2) : lx.rect(0, 0, CROP, CROP); lx.clip();
  const e = (A - CROP) / 2; lx.drawImage(bg, e, e, CROP, CROP, 0, 0, CROP, CROP); lx.drawImage(fg, e, e, CROP, CROP, 0, 0, CROP, CROP);
  const files: Record<string, Uint8Array> = {
    'res/mipmap-xxxhdpi-v4/ic_launcher_fg.png': await canvasPng(fg),
    'res/mipmap-xxxhdpi-v4/ic_launcher_bg.png': await canvasPng(bg),
  };
  for (const [d, s] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
    const c = mk(s); const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(flat, 0, 0, s, s);
    files[`res/mipmap-${d}-v4/ic_launcher.png`] = await canvasPng(c);
  }
  return files;
}

// ---------- ZIP (4-Byte-Alignment)
function zipWrite(files: [string, Uint8Array, boolean][]) {
  const ent = new W(); const cen = new W(); let len = 0; const parts: Uint8Array[] = [];
  for (const [name, data, store] of files) {
    const nb = enc.encode(name); const flags = /^[\x00-\x7f]*$/.test(name) ? 0 : 0x800;
    const crc = crc32(data); let payload = data, method = 0;
    if (!store) { const p = deflateSync(data, { level: 9 }); if (p.length < data.length) { payload = p; method = 8; } }
    const offset = len; let extra = new Uint8Array(0);
    if (method === 0) { const ds = offset + 30 + nb.length; if (ds % 4) { const pad = ((-(ds + 6)) % 4 + 4) % 4; extra = concat([new W().u16(0xd935).u16(2 + pad).u16(4).out(), new Uint8Array(pad)]); } }
    const ver = method ? 20 : 10;
    const h = new W().u32(0x04034b50).u16(ver).u16(flags).u16(method).u16(0).u16(0x21).u32(crc).u32(payload.length).u32(data.length).u16(nb.length).u16(extra.length).out();
    parts.push(h, nb, extra, payload); len += h.length + nb.length + extra.length + payload.length;
    cen.u32(0x02014b50).u16((3 << 8) | 20).u16(ver).u16(flags).u16(method).u16(0).u16(0x21).u32(crc).u32(payload.length).u32(data.length).u16(nb.length).u16(0).u16(0).u16(0).u16(0).u32(0o100644 << 16 >>> 0).u32(offset).bytes(nb);
  }
  void ent;
  const entries = concat(parts), central = cen.out();
  const eocd = new W().u32(0x06054b50).u16(0).u16(0).u16(files.length).u16(files.length).u32(central.length).u32(entries.length).u16(0).out();
  return { entries, central, eocd };
}

// ---------- Signatur-Identität
export interface Identity { keyPem: string; certPem: string; sha256: string; created: string }
export async function generateIdentity(name = 'Project Omega'): Promise<Identity> {
  const keys: forge.pki.rsa.KeyPair = await new Promise((res, rej) => forge.pki.rsa.generateKeyPair({ bits: 2048, workers: -1 }, (e, k) => e ? rej(e) : res(k)));
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey; cert.serialNumber = '01' + forge.util.bytesToHex(forge.random.getBytesSync(8));
  cert.validity.notBefore = new Date(Date.now() - 864e5); cert.validity.notAfter = new Date(Date.now() + 30 * 365 * 864e5);
  const attrs = [{ name: 'commonName', value: name }, { name: 'organizationName', value: name }];
  cert.setSubject(attrs); cert.setIssuer(attrs); cert.sign(keys.privateKey, forge.md.sha256.create());
  const certPem = forge.pki.certificateToPem(cert);
  return { keyPem: forge.pki.privateKeyToPem(keys.privateKey), certPem, sha256: await certFingerprint(certPem), created: new Date().toISOString() };
}
export async function certFingerprint(certPem: string) {
  const der = fromBin(forge.asn1.toDer(forge.pki.certificateToAsn1(forge.pki.certificateFromPem(certPem))).getBytes());
  return [...await sha256(der)].map(x => x.toString(16).padStart(2, '0')).join('');
}

// ---------- v1 (JAR)
const line = (t: string) => {
  const out: Uint8Array[] = []; let cur: number[] = []; let limit = 70;
  for (const ch of t) { const e = enc.encode(ch); if (cur.length + e.length > limit) { out.push(new Uint8Array(cur), enc.encode('\r\n ')); cur = []; limit = 69; } cur.push(...e); }
  out.push(new Uint8Array(cur), enc.encode('\r\n')); return concat(out);
};
const CRLF = enc.encode('\r\n');
async function v1Files(entries: [string, Uint8Array][], key: forge.pki.rsa.PrivateKey, cert: forge.pki.Certificate): Promise<[string, Uint8Array][]> {
  const BY = 'Project Omega APK-Werkstatt';
  const man: Uint8Array[] = [line('Manifest-Version: 1.0'), line(`Created-By: ${BY}`), CRLF]; const sf: Uint8Array[] = [];
  for (const [n, d] of entries) {
    const sec = concat([line(`Name: ${n}`), line(`SHA-256-Digest: ${b64(await sha256(d))}`), CRLF]);
    man.push(sec); sf.push(line(`Name: ${n}`), line(`SHA-256-Digest: ${b64(await sha256(sec))}`), CRLF);
  }
  const manifest = concat(man);
  const sfb = concat([line('Signature-Version: 1.0'), line(`Created-By: ${BY}`), line(`SHA-256-Digest-Manifest: ${b64(await sha256(manifest))}`), line('X-Android-APK-Signed: 2'), CRLF, ...sf]);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(toBin(sfb));
  p7.addCertificate(cert);
  p7.addSigner({ key, certificate: cert, digestAlgorithm: forge.pki.oids.sha256, authenticatedAttributes: [] } as any);
  p7.sign({ detached: true });
  const rsa = fromBin(forge.asn1.toDer(p7.toAsn1()).getBytes());
  return [['META-INF/MANIFEST.MF', manifest], ['META-INF/CERT.SF', sfb], ['META-INF/CERT.RSA', rsa]];
}

// ---------- v2
async function v2Sign(entries: Uint8Array, central: Uint8Array, eocd: Uint8Array, key: forge.pki.rsa.PrivateKey, cert: forge.pki.Certificate) {
  const CH = 1 << 20; const ds: Uint8Array[] = [];
  for (const s of [entries, central, eocd]) for (let o = 0; o < s.length; o += CH) { const c = s.subarray(o, o + CH); ds.push(await sha256(concat([new Uint8Array([0xa5]), u32le(c.length), c]))); }
  const digest = await sha256(concat([new Uint8Array([0x5a]), u32le(ds.length), ...ds]));
  const certDer = fromBin(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes());
  const signedData = concat([lp(lp(concat([u32le(0x0103), lp(digest)]))), lp(lp(certDer)), lp(new Uint8Array(0))]);
  const md = forge.md.sha256.create(); md.update(toBin(signedData));
  const sig = fromBin(key.sign(md));
  const pub = fromBin(forge.asn1.toDer(forge.pki.publicKeyToAsn1(cert.publicKey)).getBytes());
  const signer = concat([lp(signedData), lp(lp(concat([u32le(0x0103), lp(sig)]))), lp(pub)]);
  const value = lp(lp(signer));
  const pair = concat([new W().u64(4 + value.length).u32(0x7109871a).out(), value]);
  const size = pair.length + 24;
  const block = concat([new W().u64(size).out(), pair, new W().u64(size).out(), enc.encode('APK Sig Block 42')]);
  const fe = eocd.slice(); new DataView(fe.buffer).setUint32(16, entries.length + block.length, true);
  return concat([entries, block, central, fe]);
}

// ---------- Build
export interface ProjectFile { path: string; data: Uint8Array }
export function pickEntry(paths: string[]) {
  const html = paths.filter(p => /\.html?$/i.test(p)); if (!html.length) return null;
  const idx = html.filter(p => p.split('/').pop()!.toLowerCase() === 'index.html');
  return (idx.length ? idx : html).sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length || a.localeCompare(b))[0];
}
export function sanitizePath(p: string) {
  const parts = p.split('/');
  if (!p || p.length > 240 || p.startsWith('/') || p.includes('\\') || p.includes('\0') || /^[A-Za-z]:/.test(p) || parts.some(x => x === '' || x === '.' || x === '..') || parts.includes('__MACOSX')) return false;
  return true;
}
let tplCache: { dex: Uint8Array; arsc: Uint8Array; icon: Uint8Array } | null = null;
async function templates() {
  if (tplCache) return tplCache;
  const get = async (n: string) => { const r = await fetch(`${import.meta.env.BASE_URL}apk-template/${n}`); if (!r.ok) throw new Error(`Vorlage ${n} fehlt`); return new Uint8Array(await r.arrayBuffer()); };
  tplCache = { dex: await get('classes.dex'), arsc: await get('resources.arsc'), icon: await get('ic_launcher.xml') };
  return tplCache;
}
export interface BuildResult { apk: Uint8Array; entry: string; fileCount: number; skipped: string[] }
export async function buildApk(cfg: BuildConfig, files: ProjectFile[], id: Identity): Promise<BuildResult> {
  if (!PACKAGE_RE.test(cfg.packageId)) throw new Error('Ungültige Paket-ID (z. B. app.meinname.projekt)');
  if (!cfg.appName.trim()) throw new Error('App-Name fehlt');
  const skipped: string[] = []; const assets = new Map<string, Uint8Array>();
  for (const f of files) sanitizePath(f.path) ? assets.set(f.path, f.data) : skipped.push(f.path);
  const entry = pickEntry([...assets.keys()]);
  if (!entry) throw new Error('Das Projekt enthält keine HTML-Datei. Eine APK braucht z. B. eine index.html.');
  if ([...assets.values()].reduce((a, d) => a + d.length, 0) > MAX_ASSET_BYTES) throw new Error('Das Projekt ist größer als 40 MB.');
  const t = await templates();
  const key = forge.pki.privateKeyFromPem(id.keyPem) as forge.pki.rsa.PrivateKey;
  const cert = forge.pki.certificateFromPem(id.certPem);
  const archive: [string, Uint8Array, boolean][] = [
    ['AndroidManifest.xml', buildManifest(cfg), false], ['classes.dex', t.dex, false],
    ['resources.arsc', arscFor(t.arsc, cfg.packageId), true], ['res/mipmap-anydpi-v26/ic_launcher.xml', t.icon, false],
  ];
  const icons = await renderIcons(cfg);
  for (const k of Object.keys(icons).sort()) archive.push([k, icons[k], true]);
  archive.push(['assets/forge.json', enc.encode(JSON.stringify({ entry, fullscreen: cfg.fullscreen, background: cfg.iconBg, debug: cfg.usbDebug })), false]);
  for (const p of [...assets.keys()].sort()) { const ext = p.includes('.') ? p.split('.').pop()!.toLowerCase() : ''; archive.push([`assets/www/${p}`, assets.get(p)!, STORED.has(ext)]); }
  for (const [n, d] of await v1Files(archive.map(([n, d]) => [n, d]), key, cert)) archive.push([n, d, false]);
  const z = zipWrite(archive);
  return { apk: await v2Sign(z.entries, z.central, z.eocd, key, cert), entry, fileCount: assets.size, skipped };
}
