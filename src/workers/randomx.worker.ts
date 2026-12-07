// RandomX-Worker: echter Hash (WASM, randomx.js, Light-Modus) – ein Worker = ein Mining-Thread.
import { randomx_create_vm, randomx_init_cache } from 'randomx.js';

type VM = ReturnType<typeof randomx_create_vm>;

interface JobMsg {
  type: 'job';
  blob: string;        // hex
  jobId: string;
  target64: string;    // Dezimal-String, Share gilt wenn letzte 8 Hash-Bytes (LE) < target64
  seedHash: string;    // hex
  nonceBase: number;
  thread: number;
  threads: number;
  duty: number;        // 10..100 %
}

const NONCE_OFFSET = 39;
let vm: VM | null = null;
let seed = '';
let gen = 0;

const hexToBytes = (h: string) => {
  const o = new Uint8Array(h.length / 2);
  for (let i = 0; i < o.length; i++) o[i] = parseInt(h.substr(i * 2, 2), 16);
  return o;
};
const bytesToHex = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0');
  return s;
};

function ensureVm(seedHex: string) {
  if (vm && seedHex === seed) return;
  vm = null;
  const cache = randomx_init_cache(hexToBytes(seedHex));
  vm = randomx_create_vm(cache);
  seed = seedHex;
}

function mine(job: JobMsg, myGen: number) {
  const blob = hexToBytes(job.blob);
  const target = BigInt(job.target64);
  let k = 0;
  const step = Math.max(1, job.threads);
  const slice = () => {
    if (myGen !== gen || !vm) return;
    const t0 = performance.now();
    let hashes = 0;
    // ca. 250 ms Arbeit pro Slice, dann Nachrichten (neuer Job / Stopp) zulassen
    while (performance.now() - t0 < 250) {
      const nonce = (job.nonceBase + job.thread + k * step) >>> 0;
      k++;
      blob[NONCE_OFFSET] = nonce & 0xff;
      blob[NONCE_OFFSET + 1] = (nonce >>> 8) & 0xff;
      blob[NONCE_OFFSET + 2] = (nonce >>> 16) & 0xff;
      blob[NONCE_OFFSET + 3] = (nonce >>> 24) & 0xff;
      const hash = vm.calculate_hash(blob);
      hashes++;
      const tail = new DataView(hash.buffer, hash.byteOffset, hash.byteLength).getBigUint64(24, true);
      if (tail < target) {
        (self as unknown as Worker).postMessage({
          type: 'share', jobId: job.jobId,
          nonce: bytesToHex(blob.subarray(NONCE_OFFSET, NONCE_OFFSET + 4)),
          result: bytesToHex(hash),
        });
      }
    }
    const ms = performance.now() - t0;
    (self as unknown as Worker).postMessage({ type: 'hashrate', hashes, ms });
    const wait = job.duty >= 100 ? 0 : ms * (100 / Math.max(10, job.duty) - 1);
    setTimeout(() => slice(), wait);
  };
  slice();
}

self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  const post = (x: unknown) => (self as unknown as Worker).postMessage(x);
  try {
    if (m.type === 'job') {
      gen++;
      const myGen = gen;
      post({ type: 'status', text: 'init' });
      ensureVm(m.seedHash);
      post({ type: 'status', text: 'mining' });
      mine(m as JobMsg, myGen);
    } else if (m.type === 'stop') {
      gen++;
    } else if (m.type === 'selftest') {
      gen++;
      // Offizieller RandomX-Testvektor (key "test key 000", Eingabe "This is a test")
      const cache = randomx_init_cache('test key 000');
      const hash = randomx_create_vm(cache).calculate_hex_hash('This is a test');
      vm = null; seed = '';
      post({
        type: 'selftest', hash,
        ok: hash === '639183aae1bf4c9a35884cb46b09cad9175f04efd7684e7262a0ac1c2f0b4e3f',
      });
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
