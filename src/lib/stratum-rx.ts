// Stratum-Client (xmrig/Monero-Protokoll) für RandomX – über WebSocket-Brücke zu rx.unmineable.com:3333.
export interface RxJob {
  jobId: string;
  blob: string;
  target64: bigint;
  seedHash: string;
  height?: number;
  difficulty: number;
}

export interface RxPoolEvents {
  onJob: (job: RxJob) => void;
  onLog: (line: string) => void;
  onAccepted: () => void;
  onRejected: (reason: string) => void;
  onClose: (reason: string) => void;
}

/** Pool-Target (8 Hex = 32 Bit, 16 Hex = 64 Bit, little-endian) → 64-Bit-Zielwert und Schwierigkeit. */
export function parseTarget(hex: string): { target64: bigint; difficulty: number } {
  const MAX64 = (1n << 64n) - 1n;
  const bytes = hex.match(/../g)!.map(h => parseInt(h, 16));
  if (hex.length === 8) {
    const t32 = BigInt((bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0);
    if (t32 === 0n) throw new Error('Ungültiges Pool-Target');
    const diff = 0xffffffffn / t32;
    return { target64: MAX64 / (diff || 1n), difficulty: Number(diff) };
  }
  if (hex.length === 16) {
    let t = 0n;
    for (let i = 7; i >= 0; i--) t = (t << 8n) | BigInt(bytes[i]);
    if (t === 0n) throw new Error('Ungültiges Pool-Target');
    return { target64: t, difficulty: Number(MAX64 / t) };
  }
  throw new Error(`Unbekanntes Target-Format (${hex.length} Zeichen)`);
}

interface RawJob { blob: string; job_id: string; target: string; seed_hash?: string; height?: number }

export class RxPoolClient {
  private ws: WebSocket | null = null;
  private seq = 1;
  private session = '';
  private pending = new Map<number, 'login' | 'submit'>();
  private lastJob: RxJob | null = null;
  private keepalive: ReturnType<typeof setInterval> | null = null;

  constructor(private bridgeUrl: string, private login: string, private ev: RxPoolEvents, private agent = 'omega-rx-web/1.0') {}

  connect() {
    this.ev.onLog(`Verbinde mit Brücke ${this.bridgeUrl} …`);
    const ws = new WebSocket(this.bridgeUrl);
    this.ws = ws;
    ws.onopen = () => {
      this.ev.onLog('Brücke verbunden – Pool-Login …');
      const id = this.seq++;
      this.pending.set(id, 'login');
      ws.send(JSON.stringify({
        id, jsonrpc: '2.0', method: 'login',
        params: { login: this.login, pass: 'x', agent: this.agent, algo: ['rx/0'] },
      }));
    };
    ws.onmessage = ev => {
      for (const line of String(ev.data).split('\n')) {
        if (!line.trim()) continue;
        try { this.handle(JSON.parse(line)); } catch (e) { this.ev.onLog(`Ungültige Pool-Nachricht: ${line.slice(0, 120)}`); }
      }
    };
    ws.onerror = () => this.ev.onLog('WebSocket-Fehler – läuft die Brücke (omega-stratum-bridge.js)?');
    ws.onclose = () => { this.cleanup(); this.ev.onClose('Verbindung beendet'); };
    this.keepalive = setInterval(() => {
      if (this.ws?.readyState === 1 && this.session) {
        this.ws.send(JSON.stringify({ id: this.seq++, jsonrpc: '2.0', method: 'keepalived', params: { id: this.session } }));
      }
    }, 30000);
  }

  private cleanup() {
    if (this.keepalive) clearInterval(this.keepalive);
    this.keepalive = null;
  }

  private toJob(j: RawJob): RxJob {
    if (!j.seed_hash) throw new Error('Pool sendet keinen seed_hash – kein RandomX-Job');
    const { target64, difficulty } = parseTarget(j.target);
    return { jobId: j.job_id, blob: j.blob, target64, seedHash: j.seed_hash, height: j.height, difficulty };
  }

  private handle(m: any) {
    if (m.method === 'job' && m.params) {
      const job = this.toJob(m.params);
      this.lastJob = job;
      this.ev.onLog(`Neuer Job ${job.jobId.slice(0, 8)} · Schwierigkeit ${job.difficulty.toLocaleString('de-DE')}`);
      this.ev.onJob(job);
      return;
    }
    const kind = typeof m.id === 'number' ? this.pending.get(m.id) : undefined;
    if (typeof m.id === 'number') this.pending.delete(m.id);
    if (kind === 'login') {
      if (m.error) { this.ev.onLog(`Pool lehnt Login ab: ${m.error.message ?? JSON.stringify(m.error)}`); this.close(); return; }
      this.session = m.result?.id ?? '';
      this.ev.onLog('Pool-Login akzeptiert.');
      if (m.result?.job) { const job = this.toJob(m.result.job); this.lastJob = job; this.ev.onJob(job); }
    } else if (kind === 'submit') {
      if (m.error) this.ev.onRejected(m.error.message ?? 'abgelehnt');
      else this.ev.onAccepted();
    }
  }

  submit(jobId: string, nonce: string, result: string) {
    if (!this.ws || this.ws.readyState !== 1) return;
    const id = this.seq++;
    this.pending.set(id, 'submit');
    this.ws.send(JSON.stringify({ id, jsonrpc: '2.0', method: 'submit', params: { id: this.session, job_id: jobId, nonce, result } }));
  }

  get current() { return this.lastJob; }

  close() {
    this.cleanup();
    try { this.ws?.close(); } catch { /* bereits geschlossen */ }
    this.ws = null;
  }
}
