/**
 * OMEGA-Werkzeugkasten — die Hintergrund-Module, die der Chat-Intelligenz zur Verfügung stehen.
 * Alles läuft lokal im Browser (außer den öffentlichen Blockchain-Abfragen).
 */
import { evaluate, format } from 'mathjs';
import JSZip from 'jszip';
import {
  sha256, doubleSha256, hash160, ripemd160, hexToBytes, bytesToHex,
  privateKeyToPublicKey, privateKeyToAddress, calculateEntropy,
} from '@/lib/crypto-utils';
import {
  classifyAddress, isValidAddress, validBase58Check, fetchAddressReport, walletHealth,
  deriveXpubAddresses, analyzeWalletFile, byteStats, satToBtc,
} from '@/lib/wallet-analyzer';
import { OPEN_PUZZLES, OPEN_PUZZLE_BY_ADDRESS, OPEN_PUZZLE_ADDRESS, isSolved, puzzleRange, puzzleStatusLabel } from '@/lib/puzzles';
import {
  factorize, isProbablePrime, continuedFraction, collatzPath, monobitTest, runsTest, chiSquareBytes, parseHexLoose, toBits,
} from '@/lib/lab-utils';
import { buildApk, generateIdentity, pickEntry, type Identity, type ProjectFile } from '@/lib/apk/forge';

export interface Attachment { name: string; bytes: Uint8Array }
export interface Artifact { kind: 'download'; url: string; filename: string; label: string; size: number }
export interface ToolContext {
  attachments: Map<string, Attachment>;
  openModule: (m: string) => void;
}
export interface ToolResult { output: unknown; artifacts?: Artifact[] }
type Args = Record<string, unknown>;
type Tool = (a: Args, ctx: ToolContext) => Promise<ToolResult | unknown>;

const enc = new TextEncoder();
const big = (s: unknown) => {
  const t = String(s).trim();
  if (!/^-?\d{1,400}$/.test(t)) throw new Error('Bitte eine ganze Zahl angeben (max. 400 Stellen).');
  return BigInt(t);
};
const str = (v: unknown) => String(v ?? '');
const yieldUi = () => new Promise<void>((r) => setTimeout(r, 0));

function randomInRange(min: bigint, max: bigint): bigint {
  const span = max - min + 1n;
  const bytes = new Uint8Array(24 + Math.ceil(Number(span.toString(2).length) / 8));
  crypto.getRandomValues(bytes);
  let v = 0n;
  for (const b of bytes) v = (v << 8n) | BigInt(b);
  return min + (v % span);
}

function parsePrivateKey(input: string): { hex: string; fromWif: boolean } {
  const t = input.trim();
  if (/^(0x)?[0-9a-fA-F]{1,64}$/.test(t)) return { hex: t.replace(/^0x/, '').padStart(64, '0'), fromWif: false };
  const body = validBase58Check(t);
  if (body && body[0] === 0x80 && (body.length === 33 || body.length === 34)) return { hex: bytesToHex(body.slice(1, 33)), fromWif: true };
  throw new Error('Weder gültiger Hex-Schlüssel (64 Zeichen) noch gültiges WIF.');
}

const tools: Record<string, Tool> = {
  async calculate({ expression }) {
    const r = evaluate(str(expression));
    return { ergebnis: typeof r === 'function' ? 'Funktion definiert' : format(r, { precision: 14 }) };
  },

  async hash({ algorithm, input, input_format }) {
    const data = input_format === 'hex' ? hexToBytes(str(input).replace(/^0x/, '')) : enc.encode(str(input));
    switch (algorithm) {
      case 'sha256': return { sha256: bytesToHex(await sha256(data)) };
      case 'sha256d': return { sha256d: bytesToHex(await doubleSha256(data)) };
      case 'hash160': return { hash160: bytesToHex(await hash160(data)) };
      case 'ripemd160': return { ripemd160: bytesToHex(ripemd160(data)) };
      default: throw new Error('Unbekannter Algorithmus');
    }
  },

  async analyze_address({ address }) {
    const a = str(address).trim();
    const valid = isValidAddress(a);
    const n = OPEN_PUZZLE_BY_ADDRESS[a];
    return {
      adresse: a, pruefsumme_gueltig: valid, typ: valid ? classifyAddress(a) : 'ungültig',
      puzzle: n ? { nummer: n, status: puzzleStatusLabel(n) } : null,
    };
  },

  async lookup_address({ address }) {
    const a = str(address).trim();
    if (!isValidAddress(a)) throw new Error('Keine gültige Bitcoin-Adresse.');
    const r = await fetchAddressReport(a);
    const h = walletHealth([r]);
    const n = OPEN_PUZZLE_BY_ADDRESS[a];
    return {
      adresse: r.address, typ: r.type, guthaben_btc: satToBtc(r.balance), empfangen_btc: satToBtc(r.received),
      gesendet_btc: satToBtc(r.sent), transaktionen: r.txCount, utxos: r.utxos,
      erste_aktivitaet: r.firstSeen ? new Date(r.firstSeen * 1000).toISOString() : null,
      letzte_aktivitaet: r.lastSeen ? new Date(r.lastSeen * 1000).toISOString() : null,
      hinweise: r.flags, gesundheit_0_bis_100: h.score, gesundheit_notizen: h.notes,
      puzzle: n ? { nummer: n, status: puzzleStatusLabel(n) } : null,
      quelle: 'mempool.space (öffentlich)',
    };
  },

  async derive_keys({ private_key }) {
    const { hex, fromWif } = parsePrivateKey(str(private_key));
    const out: Record<string, unknown> = { eingabe_format: fromWif ? 'WIF' : 'Hex', private_key_hex: hex };
    const comp = await privateKeyToAddress(hex, true);
    const unc = await privateKeyToAddress(hex, false);
    out.public_key_komprimiert = privateKeyToPublicKey(hex, true);
    out.public_key_unkomprimiert = privateKeyToPublicKey(hex, false);
    out.adresse_komprimiert = comp;
    out.adresse_unkomprimiert = unc;
    const hit = OPEN_PUZZLE_BY_ADDRESS[comp] ?? OPEN_PUZZLE_BY_ADDRESS[unc];
    out.treffer_offenes_puzzle = hit ? `JA — Puzzle #${hit}! Das ist ein echter mathematischer Treffer.` : 'nein';
    return out;
  },

  async xpub_addresses({ xpub, change, count }) {
    const r = deriveXpubAddresses(str(xpub), Number(change) === 1 ? 1 : 0, Math.min(20, Math.max(1, Number(count) || 5)));
    return { typ: r.kind, adressen: r.addresses };
  },

  async puzzle_info({ n }) {
    const describe = (num: number) => {
      const bits = num;
      const { min, max } = puzzleRange(bits);
      const space = 1n << BigInt(bits - 1);
      const rates = { browser_10k_pro_s: 1e4, gpu_1G_pro_s: 1e9, cluster_1T_pro_s: 1e12 };
      const sec = (r: number) => Number(space) / r;
      const years = (s: number) => (s / 31_557_600);
      return {
        nummer: num, status: puzzleStatusLabel(num), adresse: OPEN_PUZZLE_ADDRESS[num] ?? null,
        preisgeld_btc: num / 10, bit_laenge: bits,
        bereich_hex: `0x${min.toString(16)} … 0x${max.toString(16)}`,
        suchraum: `2^${bits - 1} ≈ ${Number(space).toExponential(3)} Schlüssel`,
        jahre_bis_komplett_durchsucht: {
          browser: years(sec(rates.browser_10k_pro_s)).toExponential(2),
          starke_gpu: years(sec(rates.gpu_1G_pro_s)).toExponential(2),
          riesiger_cluster: years(sec(rates.cluster_1T_pro_s)).toExponential(2),
        },
        public_key_sichtbar: num % 5 === 0 ? 'ja (Kangaroo-Verfahren wäre möglich: ~2^(bits/2))' : 'nein (nur Hash160 bekannt)',
      };
    };
    if (n !== null && n !== undefined) {
      const num = Number(n);
      if (isSolved(num)) return { nummer: num, status: puzzleStatusLabel(num) };
      if (!OPEN_PUZZLE_ADDRESS[num]) return { nummer: num, status: puzzleStatusLabel(num) };
      return describe(num);
    }
    return { offene_puzzles_leichteste: OPEN_PUZZLES.slice(0, 6).map((p) => describe(p.n)) };
  },

  async puzzle_sample({ puzzle, strategy, keys }) {
    const num = Number(puzzle);
    const target = OPEN_PUZZLE_ADDRESS[num];
    if (!target) throw new Error(`Puzzle #${num} ist nicht offen oder unbekannt.`);
    const total = Math.min(3000, Math.max(100, Number(keys) || 1000));
    const { min, max } = puzzleRange(num);
    const start = min;
    const t0 = performance.now();
    for (let i = 0; i < total; i++) {
      const k = strategy === 'sequential' ? start + BigInt(i) : randomInRange(min, max);
      const hex = k.toString(16).padStart(64, '0');
      if ((await privateKeyToAddress(hex, true)) === target) {
        return { TREFFER: true, puzzle: num, private_key_hex: hex, hinweis: 'Mathematisch bestätigt: Adresse stimmt überein.' };
      }
      if (i % 100 === 99) await yieldUi();
    }
    const ms = performance.now() - t0;
    const space = Number(1n << BigInt(num - 1));
    return {
      TREFFER: false, geprueft: total, dauer_ms: Math.round(ms), schluessel_pro_sekunde: Math.round(total / (ms / 1000)),
      trefferwahrscheinlichkeit_dieser_stichprobe: (total / space).toExponential(3),
      ehrlich: 'Das ist eine echte Stichprobe, aber der Suchraum ist astronomisch größer.',
    };
  },

  async factorize({ n }) {
    const v = big(n);
    if (v < 2n) throw new Error('Zahl muss ≥ 2 sein.');
    const f = factorize(v);
    const prod = f.reduce((a, b) => a * b, 1n);
    return { faktoren: f.map(String), vollstaendig: prod === v, hinweis: prod === v ? undefined : 'Restfaktor zu groß für Pollard-Rho im Browser.' };
  },

  async prime_check({ n }) {
    const v = big(n);
    return { n: String(v), wahrscheinlich_prim: v >= 2n && isProbablePrime(v, 24), verfahren: 'Miller-Rabin, 24 Runden' };
  },

  async continued_fraction({ a, b }) {
    const { terms, convergents } = continuedFraction(big(a), big(b));
    return { terme: terms.map(String), naeherungsbrueche: convergents.slice(0, 15).map((c) => `${c.p}/${c.q}`) };
  },

  async collatz({ start }) {
    const p = collatzPath(big(start), 5000);
    return { start: String(p[0]), schritte: p.length - 1, erreicht_1: p[p.length - 1] === 1n, maximum: String(p.reduce((m, x) => (x > m ? x : m), 0n)), anfang: p.slice(0, 20).map(String) };
  },

  async randomness_test({ hex }) {
    const bytes = parseHexLoose(str(hex));
    if (bytes.length < 8) throw new Error('Mindestens 8 Byte Hex-Daten nötig.');
    const bits = toBits(bytes);
    const mono = monobitTest(bits), runs = runsTest(bits), chi = chiSquareBytes(bytes), st = byteStats(bytes);
    const ones = bits.split('').filter((c) => c === '1').length;
    return {
      bytes: bytes.length, einsen_anteil: (ones / bits.length).toFixed(3),
      monobit_p: mono.pValue.toFixed(4), runs_p: runs.applicable ? runs.pValue.toFixed(4) : 'nicht anwendbar',
      chi_quadrat_normiert: chi.normalized.toFixed(3), shannon_entropie_bit_pro_byte: st.entropy.toFixed(3),
      entropie_text_bit: calculateEntropy(bytesToHex(bytes)).toFixed(1),
      urteil: mono.pValue < 0.01 || (runs.applicable && runs.pValue < 0.01) ? 'Auffällig – wirkt nicht zufällig.' : 'Unauffällig bei diesen Tests (kleine Stichproben beweisen nichts).',
    };
  },

  async bitcoin_status() {
    const base = 'https://mempool.space/api';
    const [h, f, d] = await Promise.all([
      fetch(`${base}/blocks/tip/height`).then((r) => r.json()),
      fetch(`${base}/v1/fees/recommended`).then((r) => r.json()),
      fetch(`${base}/v1/difficulty-adjustment`).then((r) => r.json()),
    ]);
    return { blockhoehe: h, gebuehren_sat_vb: f, difficulty_anpassung: { fortschritt_prozent: d.progressPercent, aenderung_prozent: d.difficultyChange, verbleibende_bloecke: d.remainingBlocks }, quelle: 'mempool.space' };
  },

  async analyze_attached_file({ name }, ctx) {
    const att = ctx.attachments.get(str(name)) ?? [...ctx.attachments.values()][0];
    if (!att) throw new Error('Keine angehängte Datei gefunden.');
    const r = analyzeWalletFile(att.name, att.bytes);
    return {
      datei: r.name, groesse_bytes: r.size, format: r.format, verschluesselt: r.encrypted,
      private_daten_vorhanden: r.privateMaterial, // nur Anzahl, nie Inhalt
      datensatz_typen: r.records, adressen_gefunden: r.addresses.slice(0, 30), xpubs: r.xpubs.slice(0, 10),
      descriptors: r.descriptors.slice(0, 5), entropie_bit_pro_byte: r.stats.entropy.toFixed(3), warnungen: r.warnings,
    };
  },

  async build_apk({ app_name, attachment_name, html }, ctx) {
    const name = str(app_name).trim() || 'Omega App';
    let files: ProjectFile[] = [];
    const att = attachment_name ? ctx.attachments.get(str(attachment_name)) : undefined;
    if (att && /\.zip$/i.test(att.name)) {
      const zip = await JSZip.loadAsync(att.bytes);
      const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir && !n.includes('__MACOSX'));
      const first = names[0]?.split('/')[0];
      const strip = names.length && names.every((n) => n.startsWith(first + '/')) ? first.length + 1 : 0;
      for (const n of names) files.push({ path: n.slice(strip), data: await zip.files[n].async('uint8array') });
    } else if (att) {
      files = [{ path: /\.html?$/i.test(att.name) ? 'index.html' : att.name, data: att.bytes }];
    } else if (html) {
      files = [{ path: 'index.html', data: enc.encode(str(html)) }];
    } else throw new Error('Keine Datei und kein HTML zum Verpacken.');
    if (!pickEntry(files.map((f) => f.path))) throw new Error('Keine index.html (Startseite) gefunden.');

    let id: Identity | null = null;
    try { id = JSON.parse(localStorage.getItem('omega-apk-identity') || 'null'); } catch { /* neu erzeugen */ }
    if (!id) { id = await generateIdentity(name); localStorage.setItem('omega-apk-identity', JSON.stringify(id)); }

    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'app';
    const r = await buildApk({
      appName: name, packageId: `app.omega.${/^[a-z]/.test(slug) ? slug : 'a' + slug}`, versionName: '1.0.0', versionCode: 1,
      orientation: 'auto', fullscreen: false, permissions: [], usbDebug: false, allowInternet: true,
      iconText: name.slice(0, 1).toUpperCase() || 'Ω', iconBg: '#050505', iconFg: '#00ff88', iconImage: null,
    }, files, id);
    const filename = `${name.replace(/[^\w-]+/g, '-').toLowerCase()}-1.0.0.apk`;
    const url = URL.createObjectURL(new Blob([r.apk as BlobPart], { type: 'application/vnd.android.package-archive' }));
    return {
      output: { ok: true, dateien: r.fileCount, startseite: r.entry, groesse_kb: Math.round(r.apk.length / 1024), signatur: 'v1 + v2 (gemeinsamer Omega-Schlüssel)', uebersprungen: r.skipped, hinweis: 'Auf einem echten Handy noch nicht getestet; alte Version vorher deinstallieren.' },
      artifacts: [{ kind: 'download', url, filename, label: `${filename} herunterladen`, size: r.apk.length }],
    } satisfies ToolResult;
  },

  async open_module({ module }, ctx) {
    ctx.openModule(str(module));
    return { ok: true, geoeffnet: str(module) };
  },
};

export async function runTool(name: string, args: Args, ctx: ToolContext): Promise<ToolResult> {
  const fn = tools[name];
  if (!fn) return { output: { fehler: `Unbekanntes Werkzeug: ${name}` } };
  try {
    const r = await fn(args, ctx);
    if (r && typeof r === 'object' && 'output' in (r as object)) return r as ToolResult;
    return { output: r };
  } catch (e) {
    return { output: { fehler: e instanceof Error ? e.message : String(e) } };
  }
}

export const TOOL_LABELS: Record<string, string> = {
  calculate: 'Rechner', hash: 'Hash-Engine', analyze_address: 'Adress-Prüfung', lookup_address: 'Blockchain-Abfrage',
  derive_keys: 'Schlüssel-Ableitung', xpub_addresses: 'xpub-Ableitung', puzzle_info: 'Puzzle-Datenbank',
  puzzle_sample: 'Puzzle-Stichprobe', factorize: 'Faktorisierung', prime_check: 'Primzahl-Test',
  continued_fraction: 'Kettenbruch', collatz: 'Collatz', randomness_test: 'Zufalls-Forensik',
  bitcoin_status: 'Bitcoin-Netzwerk', analyze_attached_file: 'Wallet-Datei-Analyse', build_apk: 'APK-Werkstatt', open_module: 'Werkbank',
};
