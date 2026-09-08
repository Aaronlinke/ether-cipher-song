// ============================================================
// LAB-UTILS — echte Mathematik/Krypto-Helfer für die Labor-Module
// ============================================================

/* ---------- BECH32 / BECH32M (BIP173 / BIP350) ---------- */
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const b = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= GEN[i];
  }
  return chk;
}

function hrpExpand(hrp: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

export function bech32Encode(hrp: string, data: number[], spec: 'bech32' | 'bech32m' = 'bech32'): string {
  const constant = spec === 'bech32m' ? 0x2bc830a3 : 1;
  const values = hrpExpand(hrp).concat(data, [0, 0, 0, 0, 0, 0]);
  const mod = polymod(values) ^ constant;
  const checksum: number[] = [];
  for (let i = 0; i < 6; i++) checksum.push((mod >> (5 * (5 - i))) & 31);
  return hrp + '1' + data.concat(checksum).map((d) => CHARSET[d]).join('');
}

export function convertBits(data: number[] | Uint8Array, from: number, to: number, pad = true): number[] {
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  const maxv = (1 << to) - 1;
  for (const value of data) {
    acc = (acc << from) | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
  }
  if (pad && bits > 0) out.push((acc << (to - bits)) & maxv);
  return out;
}

export function segwitAddress(hash: Uint8Array, version = 0, hrp = 'bc'): string {
  const data = [version].concat(convertBits(hash, 8, 5));
  return bech32Encode(hrp, data, version === 0 ? 'bech32' : 'bech32m');
}

/* ---------- SHAMIR SECRET SHARING über GF(256) ---------- */
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x ^= (x << 1) ^ (x & 0x80 ? 0x11b : 0);
    x &= 0xff;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

const gmul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);
const gdiv = (a: number, b: number) => (a === 0 ? 0 : EXP[(LOG[a] - LOG[b] + 255) % 255]);

export function shamirSplit(secret: Uint8Array, shares: number, threshold: number): { x: number; y: Uint8Array }[] {
  const out = Array.from({ length: shares }, (_, i) => ({ x: i + 1, y: new Uint8Array(secret.length) }));
  for (let byteIdx = 0; byteIdx < secret.length; byteIdx++) {
    const coeffs = [secret[byteIdx], ...Array.from(crypto.getRandomValues(new Uint8Array(threshold - 1)))];
    for (const share of out) {
      let acc = 0;
      for (let p = coeffs.length - 1; p >= 0; p--) acc = gmul(acc, share.x) ^ coeffs[p];
      share.y[byteIdx] = acc;
    }
  }
  return out;
}

export function shamirCombine(parts: { x: number; y: Uint8Array }[]): Uint8Array {
  const len = parts[0].y.length;
  const secret = new Uint8Array(len);
  for (let b = 0; b < len; b++) {
    let acc = 0;
    for (let i = 0; i < parts.length; i++) {
      let num = 1;
      let den = 1;
      for (let j = 0; j < parts.length; j++) {
        if (i === j) continue;
        num = gmul(num, parts[j].x);
        den = gmul(den, parts[i].x ^ parts[j].x);
      }
      acc ^= gmul(parts[i].y[b], gdiv(num, den));
    }
    secret[b] = acc;
  }
  return secret;
}

/* ---------- ZAHLENTHEORIE ---------- */
export function bigAbs(a: bigint) { return a < 0n ? -a : a; }
export function bigGcd(a: bigint, b: bigint): bigint {
  a = bigAbs(a); b = bigAbs(b);
  while (b) { [a, b] = [b, a % b]; }
  return a;
}
export function powMod(base: bigint, exp: bigint, m: bigint): bigint {
  let r = 1n; base %= m;
  while (exp > 0n) {
    if (exp & 1n) r = (r * base) % m;
    base = (base * base) % m;
    exp >>= 1n;
  }
  return r;
}

export function isProbablePrime(n: bigint, rounds = 20): boolean {
  if (n < 2n) return false;
  for (const p of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n, r = 0n;
  while (d % 2n === 0n) { d /= 2n; r++; }
  for (let i = 0; i < rounds; i++) {
    const a = 2n + BigInt(Math.floor(Math.random() * 1_000_000)) % (n - 4n);
    let x = powMod(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let ok = false;
    for (let j = 1n; j < r; j++) {
      x = (x * x) % n;
      if (x === n - 1n) { ok = true; break; }
    }
    if (!ok) return false;
  }
  return true;
}

/** Pollard-Rho Faktorisierung (Brent-Variante). */
export function pollardRho(n: bigint): bigint | null {
  if (n % 2n === 0n) return 2n;
  let x = 2n, y = 2n, d = 1n, c = 1n;
  let guard = 0;
  const f = (v: bigint) => (v * v + c) % n;
  while (d === 1n) {
    x = f(x);
    y = f(f(y));
    d = bigGcd(bigAbs(x - y), n);
    if (++guard > 400000) return null;
    if (d === n) { c++; x = 2n; y = 2n; d = 1n; guard = 0; }
  }
  return d === n ? null : d;
}

export function factorize(n: bigint, limit = 24): bigint[] {
  const out: bigint[] = [];
  let rest = n;
  for (const p of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n, 43n, 47n]) {
    while (rest % p === 0n) { out.push(p); rest /= p; }
  }
  while (rest > 1n && out.length < limit) {
    if (isProbablePrime(rest)) { out.push(rest); break; }
    const f = pollardRho(rest);
    if (!f) break;
    const sub = factorize(f, limit);
    out.push(...sub);
    rest /= f;
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Kettenbruch-Entwicklung von a/b + Konvergenten. */
export function continuedFraction(a: bigint, b: bigint, maxTerms = 40) {
  const terms: bigint[] = [];
  let x = a, y = b;
  while (y !== 0n && terms.length < maxTerms) {
    const q = x / y;
    terms.push(q);
    [x, y] = [y, x - q * y];
  }
  const convergents: { p: bigint; q: bigint }[] = [];
  let p0 = 1n, q0 = 0n, p1 = terms[0] ?? 0n, q1 = 1n;
  convergents.push({ p: p1, q: q1 });
  for (let i = 1; i < terms.length; i++) {
    const p2 = terms[i] * p1 + p0;
    const q2 = terms[i] * q1 + q0;
    convergents.push({ p: p2, q: q2 });
    [p0, q0, p1, q1] = [p1, q1, p2, q2];
  }
  return { terms, convergents };
}

/* ---------- STATISTIK (RNG-Forensik) ---------- */
export function monobitTest(bits: string) {
  const ones = [...bits].filter((c) => c === '1').length;
  const n = bits.length;
  const s = Math.abs(ones * 2 - n) / Math.sqrt(n);
  return { ones, zeros: n - ones, statistic: s, pValue: erfc(s / Math.SQRT2) };
}

export function runsTest(bits: string) {
  const n = bits.length;
  const pi = [...bits].filter((c) => c === '1').length / n;
  if (Math.abs(pi - 0.5) >= 2 / Math.sqrt(n)) return { runs: 0, pValue: 0, applicable: false };
  let runs = 1;
  for (let i = 1; i < n; i++) if (bits[i] !== bits[i - 1]) runs++;
  const num = Math.abs(runs - 2 * n * pi * (1 - pi));
  const den = 2 * Math.sqrt(2 * n) * pi * (1 - pi);
  return { runs, pValue: erfc(num / den), applicable: true };
}

export function chiSquareBytes(bytes: Uint8Array) {
  const counts = new Array(256).fill(0);
  bytes.forEach((b) => counts[b]++);
  const expected = bytes.length / 256;
  const chi = counts.reduce((acc, c) => acc + (c - expected) ** 2 / expected, 0);
  return { chi, df: 255, normalized: chi / 255 };
}

export function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + z / 2);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
    t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
    t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}

/* ---------- MERKLE ---------- */
export async function sha256d(data: Uint8Array): Promise<Uint8Array> {
  const a = new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource));
  return new Uint8Array(await crypto.subtle.digest('SHA-256', a as BufferSource));
}

export async function merkleTree(leaves: Uint8Array[]): Promise<Uint8Array[][]> {
  const levels: Uint8Array[][] = [leaves];
  let cur = leaves;
  while (cur.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < cur.length; i += 2) {
      const l = cur[i];
      const r = cur[i + 1] ?? cur[i];
      const buf = new Uint8Array(l.length + r.length);
      buf.set(l, 0); buf.set(r, l.length);
      next.push(await sha256d(buf));
    }
    levels.push(next);
    cur = next;
  }
  return levels;
}

/* ---------- SONSTIGES ---------- */
export function collatzPath(start: bigint, max = 2000): bigint[] {
  const path = [start];
  let n = start;
  while (n !== 1n && path.length < max) {
    n = n % 2n === 0n ? n / 2n : 3n * n + 1n;
    path.push(n);
  }
  return path;
}

export function toBits(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
}

export function parseHexLoose(s: string): Uint8Array {
  const clean = s.replace(/[^0-9a-fA-F]/g, '');
  const even = clean.length % 2 ? '0' + clean : clean;
  const out = new Uint8Array(even.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(even.substr(i * 2, 2), 16);
  return out;
}
