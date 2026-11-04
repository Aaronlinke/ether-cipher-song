// ============================================================
// WALLET-ANALYZER — lokale Wallet-Datei-Analyse + öffentliche Adress-Analyse
// Liest nur öffentliche Strukturen. Private Schlüssel werden nie angezeigt.
// ============================================================
import { Point } from '@noble/secp256k1';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { hmac } from '@noble/hashes/hmac.js';
import { base58Decode, base58Encode, bytesToHex } from '@/lib/crypto-utils';
import { segwitAddress } from '@/lib/lab-utils';

const enc = new TextEncoder();
const h160 = (b: Uint8Array) => ripemd160(sha256(b));
const dsha = (b: Uint8Array) => sha256(sha256(b));

/* ---------- Validierung ---------- */
export function validBase58Check(s: string): Uint8Array | null {
  try {
    const raw = base58Decode(s);
    if (raw.length < 5) return null;
    const body = raw.slice(0, -4);
    const chk = dsha(body).slice(0, 4);
    for (let i = 0; i < 4; i++) if (chk[i] !== raw[raw.length - 4 + i]) return null;
    return body;
  } catch { return null; }
}

const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
function polymod(v: number[]) {
  let c = 1;
  for (const x of v) { const b = c >> 25; c = ((c & 0x1ffffff) << 5) ^ x; for (let i = 0; i < 5; i++) if ((b >> i) & 1) c ^= GEN[i]; }
  return c;
}
export function validBech32(addr: string): boolean {
  const s = addr.toLowerCase();
  const p = s.lastIndexOf('1');
  if (p < 1 || s.length > 90) return false;
  const hrp = s.slice(0, p);
  const data: number[] = [];
  for (const ch of s.slice(p + 1)) { const d = CHARSET.indexOf(ch); if (d < 0) return false; data.push(d); }
  const exp = [...[...hrp].map(c => c.charCodeAt(0) >> 5), 0, ...[...hrp].map(c => c.charCodeAt(0) & 31)];
  const pm = polymod([...exp, ...data]);
  if (data[0] === 0) return pm === 1;
  return pm === 0x2bc830a3;
}

export type AddrType = 'P2PKH' | 'P2SH' | 'P2WPKH' | 'P2WSH' | 'P2TR' | 'Testnet' | 'Unbekannt';
export function classifyAddress(a: string): AddrType {
  if (/^bc1q/i.test(a)) return a.length === 42 ? 'P2WPKH' : 'P2WSH';
  if (/^bc1p/i.test(a)) return 'P2TR';
  if (/^(tb1|[mn2])/.test(a)) return 'Testnet';
  if (a.startsWith('1')) return 'P2PKH';
  if (a.startsWith('3')) return 'P2SH';
  return 'Unbekannt';
}
export function isValidAddress(a: string): boolean {
  if (/^(bc|tb)1/i.test(a)) return validBech32(a);
  const b = validBase58Check(a);
  return !!b && b.length === 21 && [0x00, 0x05, 0x6f, 0xc4].includes(b[0]);
}

/* ---------- Statistik ---------- */
export function byteStats(bytes: Uint8Array) {
  const hist = new Array(256).fill(0);
  for (const b of bytes) hist[b]++;
  let H = 0, chi = 0;
  const exp = bytes.length / 256;
  for (const c of hist) { if (c) { const p = c / bytes.length; H -= p * Math.log2(p); } chi += (c - exp) ** 2 / (exp || 1); }
  const blocks = 48, size = Math.max(1, Math.ceil(bytes.length / blocks));
  const map: number[] = [];
  for (let i = 0; i < bytes.length; i += size) {
    const seg = bytes.subarray(i, i + size); const h = new Array(256).fill(0);
    for (const b of seg) h[b]++;
    let e = 0; for (const c of h) if (c) { const p = c / seg.length; e -= p * Math.log2(p); }
    map.push(e);
  }
  return { entropy: H, chi, map, zeroRatio: hist[0] / (bytes.length || 1) };
}

/* ---------- Datei-Analyse ---------- */
const RECORD_TYPES = ['key', 'ckey', 'mkey', 'keymeta', 'pool', 'name', 'purpose', 'tx', 'defaultkey', 'hdchain',
  'version', 'minversion', 'bestblock', 'bestblock_nomerkle', 'cscript', 'watchs', 'watchmeta', 'walletdescriptor',
  'walletdescriptorcache', 'walletdescriptorkey', 'walletdescriptorckey', 'activeexternalspk', 'activeinternalspk', 'flags', 'orderposnext'];

function countPattern(bytes: Uint8Array, pat: Uint8Array): number {
  let n = 0;
  outer: for (let i = 0; i <= bytes.length - pat.length; i++) {
    for (let j = 0; j < pat.length; j++) if (bytes[i + j] !== pat[j]) continue outer;
    n++;
  }
  return n;
}

export interface FileReport {
  name: string; size: number;
  format: 'Berkeley DB (Legacy)' | 'SQLite (Descriptor)' | 'Text/Export' | 'Unbekannt';
  bdb?: { magic: string; version: number; pageSize: number; byteOrder: 'LE' | 'BE' };
  sqlitePageSize?: number;
  encrypted: boolean;
  privateMaterial: { privateRecords: number; xprv: number; wif: number };
  records: Record<string, number>;
  addresses: { address: string; type: AddrType; label?: string }[];
  xpubs: string[];
  descriptors: string[];
  stats: ReturnType<typeof byteStats>;
  warnings: string[];
}

export function analyzeWalletFile(name: string, bytes: Uint8Array): FileReport {
  const warnings: string[] = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let format: FileReport['format'] = 'Unbekannt';
  let bdb: FileReport['bdb'];
  let sqlitePageSize: number | undefined;
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 16));
  if (head.startsWith('SQLite format 3')) {
    format = 'SQLite (Descriptor)';
    const ps = dv.getUint16(16); sqlitePageSize = ps === 1 ? 65536 : ps;
  } else if (bytes.length >= 24) {
    const le = dv.getUint32(12, true), be = dv.getUint32(12, false);
    if (le === 0x053162 || be === 0x053162) {
      const little = le === 0x053162;
      format = 'Berkeley DB (Legacy)';
      bdb = { magic: '0x00053162 (BTree)', version: dv.getUint32(16, little), pageSize: dv.getUint32(20, little), byteOrder: little ? 'LE' : 'BE' };
    }
  }
  const text = new TextDecoder('latin1').decode(bytes);
  if (format === 'Unbekannt' && /^[\x09\x0a\x0d\x20-\x7e]*$/.test(text.slice(0, 2000))) format = 'Text/Export';

  const records: Record<string, number> = {};
  for (const t of RECORD_TYPES) {
    const pat = new Uint8Array([t.length, ...enc.encode(t)]);
    const n = countPattern(bytes, pat);
    if (n) records[t] = n;
  }
  const encrypted = !!records.mkey || !!records.walletdescriptorckey;

  // Adressen + Labels (name-Records: 04 'name' <len> <addr> ... <len> <label>)
  const seen = new Map<string, { address: string; type: AddrType; label?: string }>();
  const nameRe = /\x04name([\x19-\x5a])([13][1-9A-HJ-NP-Za-km-z]{25,34}|bc1[02-9ac-hj-np-z]{8,87})/g;
  let m: RegExpExecArray | null;
  while ((m = nameRe.exec(text))) if (isValidAddress(m[2])) seen.set(m[2], { address: m[2], type: classifyAddress(m[2]) });
  const addrRe = /(?<![1-9A-HJ-NP-Za-km-z])([13][1-9A-HJ-NP-Za-km-z]{25,34})(?![1-9A-HJ-NP-Za-km-z])|\b(bc1[02-9ac-hj-np-z]{8,87})\b/g;
  while ((m = addrRe.exec(text))) {
    const a = m[1] || m[2];
    if (!seen.has(a) && isValidAddress(a)) seen.set(a, { address: a, type: classifyAddress(a) });
    if (seen.size > 5000) { warnings.push('Mehr als 5000 Adressen – Liste gekürzt.'); break; }
  }

  const xpubs = [...new Set((text.match(/\b[xyzt]pub[1-9A-HJ-NP-Za-km-z]{100,112}\b/g) || []).filter(x => validBase58Check(x)?.length === 78))];
  const xprv = (text.match(/\b[xyzt]prv[1-9A-HJ-NP-Za-km-z]{100,112}\b/g) || []).length;
  const wif = (text.match(/\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/g) || []).filter(w => validBase58Check(w)?.[0] === 0x80).length;
  const descriptors = [...new Set(text.match(/\b(?:pkh|wpkh|sh|wsh|tr|combo|multi|sortedmulti)\([^\s\x00]{10,400}?\)(?:#[a-z0-9]{8})?/g) || [])]
    .filter(d => !/[xyzt]prv/.test(d)).slice(0, 50);

  const privateRecords = (records.key || 0) + (records.ckey || 0) + (records.walletdescriptorkey || 0) + (records.walletdescriptorckey || 0);
  if (xprv || wif || (records.key && !encrypted)) warnings.push('Datei enthält unverschlüsselte private Schlüssel. Sie werden hier bewusst nicht angezeigt – bewahre die Datei offline und sicher auf.');
  if (format === 'Unbekannt') warnings.push('Kein bekanntes Wallet-Format erkannt – Ergebnisse sind heuristisch.');
  if (encrypted) warnings.push('Wallet ist verschlüsselt (Master-Key gefunden). Gut so – Passwort sicher verwahren.');

  return { name, size: bytes.length, format, bdb, sqlitePageSize, encrypted, privateMaterial: { privateRecords, xprv, wif },
    records, addresses: [...seen.values()], xpubs, descriptors, stats: byteStats(bytes), warnings };
}

/* ---------- xpub/ypub/zpub → Adressen (BIP32 öffentliche Ableitung) ---------- */
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const toBig = (b: Uint8Array) => BigInt('0x' + (bytesToHex(b) || '0'));

function ckdPub(key: Uint8Array, chain: Uint8Array, i: number) {
  const data = new Uint8Array(37); data.set(key); new DataView(data.buffer).setUint32(33, i);
  const I = hmac(sha512, chain, data);
  const il = toBig(I.slice(0, 32));
  if (il >= N) throw new Error('ungültiger Index');
  const child = Point.BASE.multiply(il).add(Point.fromBytes(key));
  return { key: child.toBytes(true), chain: I.slice(32) };
}

export type XpubKind = 'P2PKH' | 'P2SH-P2WPKH' | 'P2WPKH';
export function parseXpub(x: string): { kind: XpubKind; depth: number; key: Uint8Array; chain: Uint8Array } {
  const b = validBase58Check(x.trim());
  if (!b || b.length !== 78) throw new Error('Ungültiger erweiterter öffentlicher Schlüssel');
  const ver = bytesToHex(b.slice(0, 4));
  const kind: XpubKind | undefined = ({ '0488b21e': 'P2PKH', '049d7cb2': 'P2SH-P2WPKH', '04b24746': 'P2WPKH' } as Record<string, XpubKind>)[ver];
  if (!kind) throw new Error('Nur Mainnet xpub/ypub/zpub werden unterstützt (keine privaten Schlüssel).');
  return { kind, depth: b[4], chain: b.slice(13, 45), key: b.slice(45, 78) };
}

export function pubToAddress(pub: Uint8Array, kind: XpubKind): string {
  const h = h160(pub);
  if (kind === 'P2WPKH') return segwitAddress(h, 0);
  let payload: Uint8Array;
  if (kind === 'P2PKH') payload = new Uint8Array([0x00, ...h]);
  else payload = new Uint8Array([0x05, ...h160(new Uint8Array([0x00, 0x14, ...h]))]);
  return base58Encode(new Uint8Array([...payload, ...dsha(payload).slice(0, 4)]));
}

export function deriveXpubAddresses(x: string, change: 0 | 1, count: number, start = 0) {
  const p = parseXpub(x);
  const branch = ckdPub(p.key, p.chain, change);
  const out: { path: string; address: string }[] = [];
  for (let i = start; i < start + count; i++) out.push({ path: `${change}/${i}`, address: pubToAddress(ckdPub(branch.key, branch.chain, i).key, p.kind) });
  return { kind: p.kind, addresses: out };
}

/* ---------- Öffentliche Blockchain-Daten (Esplora-API) ---------- */
export const EXPLORERS = { mempool: 'https://mempool.space/api', blockstream: 'https://blockstream.info/api' } as const;
export type ExplorerKey = keyof typeof EXPLORERS;

export interface AddressReport {
  address: string; type: AddrType; balance: number; received: number; sent: number;
  txCount: number; fundedOutputs: number; unconfirmed: number; firstSeen?: number; lastSeen?: number;
  utxos: number; dustUtxos: number; flags: string[];
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function getJson(url: string, tries = 3): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  for (let t = 0; t < tries; t++) {
    const r = await fetch(url);
    if (r.ok) return r.json();
    if (r.status === 429) { await sleep(1200 * (t + 1)); continue; }
    throw new Error(`Abfrage fehlgeschlagen (${r.status})`);
  }
  throw new Error('Zu viele Abfragen – kurz warten.');
}

export async function fetchAddressReport(address: string, explorer: ExplorerKey = 'mempool'): Promise<AddressReport> {
  const base = EXPLORERS[explorer];
  const info = await getJson(`${base}/address/${address}`);
  const c = info.chain_stats, mp = info.mempool_stats;
  const received = c.funded_txo_sum, sent = c.spent_txo_sum;
  const txCount = c.tx_count + mp.tx_count;
  let firstSeen: number | undefined, lastSeen: number | undefined, utxos = 0, dustUtxos = 0;
  if (txCount > 0) {
    const txs = await getJson(`${base}/address/${address}/txs`);
    const times = txs.map((t: { status: { block_time?: number } }) => t.status.block_time).filter(Boolean);
    if (times.length) { lastSeen = Math.max(...times); firstSeen = Math.min(...times); }
    try {
      const u = await getJson(`${base}/address/${address}/utxo`);
      utxos = u.length; dustUtxos = u.filter((x: { value: number }) => x.value < 1000).length;
    } catch { /* große Adressen liefern evtl. keine UTXO-Liste */ }
  }
  const balance = received - sent + (mp.funded_txo_sum - mp.spent_txo_sum);
  const flags: string[] = [];
  if (c.funded_txo_count > 1) flags.push('Adresse mehrfach benutzt (schlecht für Privatsphäre)');
  if (dustUtxos) flags.push(`${dustUtxos} Staub-Beträge (< 1000 sat) – evtl. Tracking-Versuch`);
  if (balance > 0 && sent > 0 && classifyAddress(address) === 'P2PKH') flags.push('Öffentlicher Schlüssel durch Ausgabe sichtbar, Restguthaben liegt noch drauf');
  if (mp.tx_count) flags.push(`${mp.tx_count} unbestätigte Transaktion(en)`);
  if (balance > 0 && balance % 1_000_000 === 0) flags.push('Runder Betrag – leicht zuzuordnen');
  return { address, type: classifyAddress(address), balance, received, sent, txCount, fundedOutputs: c.funded_txo_count,
    unconfirmed: mp.funded_txo_sum - mp.spent_txo_sum, firstSeen, lastSeen, utxos, dustUtxos, flags };
}

/** Gesundheits-Score 0–100 (höher = besser) aus mehreren Adressberichten. */
export function walletHealth(reports: AddressReport[]) {
  if (!reports.length) return { score: 0, notes: [] as string[] };
  let score = 100; const notes: string[] = [];
  const used = reports.filter(r => r.txCount > 0);
  const reused = used.filter(r => r.fundedOutputs > 1).length;
  if (reused) { score -= Math.min(35, reused * 7); notes.push(`${reused} Adresse(n) wiederverwendet`); }
  const dust = reports.reduce((s, r) => s + r.dustUtxos, 0);
  if (dust) { score -= Math.min(15, dust * 3); notes.push(`${dust} Staub-Beträge`); }
  const legacy = used.filter(r => r.type === 'P2PKH').length;
  if (legacy) { score -= Math.min(15, legacy * 3); notes.push(`${legacy} alte Adressen (höhere Gebühren)`); }
  const exposed = used.filter(r => r.balance > 0 && r.sent > 0).length;
  if (exposed) { score -= Math.min(20, exposed * 5); notes.push(`${exposed} Adresse(n) mit Restguthaben nach Ausgabe`); }
  const types = new Set(used.map(r => r.type));
  if (types.size > 2) { score -= 5; notes.push('Viele Adresstypen gemischt – leichter zuzuordnen'); }
  if (!notes.length) notes.push('Keine Auffälligkeiten gefunden');
  return { score: Math.max(0, score), notes };
}

export const satToBtc = (s: number) => (s / 1e8).toFixed(8);
