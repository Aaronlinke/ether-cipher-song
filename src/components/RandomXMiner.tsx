import { useCallback, useEffect, useRef, useState } from 'react';
import { Cpu, Play, Square, ShieldCheck, Plug, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CryptoPanel } from './CryptoPanel';
import { RxPoolClient, type RxJob } from '@/lib/stratum-rx';
import RxWorker from '@/workers/randomx.worker?worker&inline';

const POOL = 'rx.unmineable.com:3333';
const COINS = ['TRX', 'DOGE', 'SHIB', 'LTC', 'BTC', 'ETH', 'XMR', 'SOL'];
const LS = 'omega.rxminer.v1';

interface Settings { bridge: string; coin: string; address: string; worker: string; threads: number; duty: number }
const defaults: Settings = { bridge: 'ws://127.0.0.1:8081', coin: 'TRX', address: '', worker: 'omega', threads: 2, duty: 100 };

function loadSettings(): Settings {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(LS) || '{}') }; } catch { return defaults; }
}

const fmtH = (h: number) => h >= 1000 ? `${(h / 1000).toFixed(2)} kH/s` : `${h.toFixed(1)} H/s`;

export function RandomXMiner() {
  const [s, setS] = useState<Settings>(loadSettings);
  const [running, setRunning] = useState(false);
  const [connected, setConnected] = useState(false);
  const [hashrate, setHashrate] = useState(0);
  const [totalHashes, setTotalHashes] = useState(0);
  const [accepted, setAccepted] = useState(0);
  const [rejected, setRejected] = useState(0);
  const [job, setJob] = useState<RxJob | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [selftest, setSelftest] = useState<string>('');
  const workers = useRef<Worker[]>([]);
  const client = useRef<RxPoolClient | null>(null);
  const jobRef = useRef<RxJob | null>(null);
  const rates = useRef<Map<number, number>>(new Map());
  const settings = useRef(s);
  settings.current = s;

  const addLog = useCallback((line: string) => {
    setLog(l => [`${new Date().toLocaleTimeString('de-DE')}  ${line}`, ...l].slice(0, 80));
  }, []);

  useEffect(() => { localStorage.setItem(LS, JSON.stringify(s)); }, [s]);

  const stopWorkers = () => { workers.current.forEach(w => { w.postMessage({ type: 'stop' }); w.terminate(); }); workers.current = []; rates.current.clear(); };

  const stop = useCallback(() => {
    client.current?.close(); client.current = null;
    stopWorkers();
    jobRef.current = null; setJob(null); setHashrate(0); setConnected(false); setRunning(false);
    addLog('Gestoppt.');
  }, [addLog]);

  useEffect(() => () => { client.current?.close(); stopWorkers(); }, []);

  const dispatchJob = useCallback((j: RxJob) => {
    jobRef.current = j; setJob(j);
    const cfg = settings.current;
    const base = Math.floor(Math.random() * 0xffffffff) >>> 0;
    workers.current.forEach((w, i) => w.postMessage({
      type: 'job', blob: j.blob, jobId: j.jobId, target64: j.target64.toString(), seedHash: j.seedHash,
      nonceBase: base, thread: i, threads: cfg.threads, duty: cfg.duty,
    }));
  }, []);

  const start = () => {
    const cfg = settings.current;
    const addr = cfg.address.trim();
    if (addr.length < 20 || /\s/.test(addr)) { addLog('Bitte zuerst deine eigene Wallet-Adresse eintragen (ohne Leerzeichen).'); return; }
    const threads = Math.max(2, Math.min(32, Math.floor(cfg.threads)));
    const login = `${cfg.coin}:${addr}.${cfg.worker.trim() || 'omega'}`;
    setAccepted(0); setRejected(0); setTotalHashes(0); setRunning(true);
    addLog(`Starte ${threads} Threads · RandomX (rx/0) · Pool ${POOL}`);

    const ws: Worker[] = [];
    for (let i = 0; i < threads; i++) {
      const w = new RxWorker();
      w.onmessage = (e: MessageEvent) => {
        const m = e.data;
        if (m.type === 'hashrate') {
          rates.current.set(i, m.hashes / (m.ms / 1000));
          setTotalHashes(t => t + m.hashes);
          let sum = 0; rates.current.forEach(v => { sum += v; }); setHashrate(sum);
        } else if (m.type === 'share') {
          if (jobRef.current && m.jobId === jobRef.current.jobId) {
            addLog(`Share gefunden (Thread ${i + 1}) → sende an Pool`);
            client.current?.submit(m.jobId, m.nonce, m.result);
          }
        } else if (m.type === 'status' && m.text === 'init') {
          addLog(`Thread ${i + 1}: RandomX-Cache wird aufgebaut (≈ 256 MB, einige Sekunden) …`);
        } else if (m.type === 'error') {
          addLog(`Thread ${i + 1} Fehler: ${m.message}`);
        }
      };
      ws.push(w);
    }
    workers.current = ws;

    const c = new RxPoolClient(cfg.bridge.trim(), login, {
      onJob: dispatchJob,
      onLog: addLog,
      onAccepted: () => { setAccepted(a => a + 1); addLog('Share vom Pool akzeptiert ✔'); },
      onRejected: r => { setRejected(a => a + 1); addLog(`Share abgelehnt: ${r}`); },
      onClose: reason => { addLog(reason); setConnected(false); if (client.current === c) { stopWorkers(); setRunning(false); setHashrate(0); client.current = null; } },
    });
    client.current = c;
    c.connect();
    setConnected(true);
  };

  const runSelftest = () => {
    setSelftest('läuft …');
    const w = new RxWorker();
    w.onmessage = (e: MessageEvent) => {
      if (e.data.type === 'selftest') {
        setSelftest(e.data.ok ? `✔ RandomX-Hash stimmt mit dem offiziellen Testvektor überein (${e.data.hash.slice(0, 16)}…)` : `✘ Abweichung: ${e.data.hash}`);
        w.terminate();
      } else if (e.data.type === 'error') { setSelftest(`Fehler: ${e.data.message}`); w.terminate(); }
    };
    w.postMessage({ type: 'selftest' });
  };

  const upd = <K extends keyof Settings>(k: K, v: Settings[K]) => setS(p => ({ ...p, [k]: v }));
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;

  return (
    <div className="space-y-4">
      <CryptoPanel title="RandomX-Miner · rx.unmineable.com:3333" icon={<Cpu className="h-4 w-4" />} glowColor="green">
        <div className="space-y-4 text-sm">
          <div className="flex gap-2 rounded border border-crypto-gold/30 bg-crypto-gold/5 p-3 text-xs text-muted-foreground">
            <AlertTriangle className="h-4 w-4 shrink-0 text-crypto-gold" />
            <p>
              Läuft nur, wenn du auf Start drückst, und nur auf diesem Gerät mit deiner eigenen Wallet. Echter RandomX-Hash
              im Browser schafft etwa 8–12 H/s pro Thread und braucht je Thread ≈ 256 MB Speicher – der Ertrag ist praktisch
              minimal und Handy-Akku und Hitze leiden. Der Pool ist reines TCP; dein Browser erreicht ihn nur über die
              Brücke <code>omega-stratum-bridge.js</code> (auf deinem PC oder in Termux).
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="rx-bridge">Brücke (WebSocket → {POOL})</Label>
              <Input id="rx-bridge" value={s.bridge} disabled={running} onChange={e => upd('bridge', e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rx-coin">Auszahlungs-Coin</Label>
              <Input id="rx-coin" list="rx-coins" value={s.coin} disabled={running} onChange={e => upd('coin', e.target.value.toUpperCase())} />
              <datalist id="rx-coins">{COINS.map(c => <option key={c} value={c} />)}</datalist>
            </div>
            <div className="space-y-1">
              <Label htmlFor="rx-worker">Worker-Name</Label>
              <Input id="rx-worker" value={s.worker} disabled={running} onChange={e => upd('worker', e.target.value.replace(/[^\w-]/g, ''))} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="rx-address">Deine Wallet-Adresse für {s.coin || 'den Coin'}</Label>
              <Input id="rx-address" placeholder="eigene Adresse einfügen" value={s.address} disabled={running} onChange={e => upd('address', e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rx-threads">Threads (mindestens 2, dein Gerät meldet {cores} Kerne)</Label>
              <Input id="rx-threads" type="number" min={2} max={32} value={s.threads} disabled={running}
                onChange={e => upd('threads', Math.max(2, Math.min(32, Number(e.target.value) || 2)))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rx-duty">Auslastung: {s.duty} %</Label>
              <input id="rx-duty" type="range" min={10} max={100} step={5} value={s.duty} disabled={running}
                onChange={e => upd('duty', Number(e.target.value))} className="w-full accent-[hsl(var(--crypto-green))]" />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {!running
              ? <Button onClick={start}><Play className="mr-2 h-4 w-4" />Mining starten</Button>
              : <Button variant="destructive" onClick={stop}><Square className="mr-2 h-4 w-4" />Stoppen</Button>}
            <Button variant="outline" onClick={runSelftest} disabled={running}><ShieldCheck className="mr-2 h-4 w-4" />Hash-Selbsttest</Button>
          </div>
          {selftest && <p className="text-xs text-crypto-green">{selftest}</p>}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ['Hashrate', fmtH(hashrate)],
              ['Hashes gesamt', totalHashes.toLocaleString('de-DE')],
              ['Shares ✔ / ✘', `${accepted} / ${rejected}`],
              ['Schwierigkeit', job ? job.difficulty.toLocaleString('de-DE') : '–'],
            ].map(([k, v]) => (
              <div key={k} className="rounded border border-border/30 bg-background/40 p-2">
                <div className="text-[10px] uppercase text-muted-foreground">{k}</div>
                <div className="font-mono text-base text-crypto-green">{v}</div>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Plug className={`h-3 w-3 ${connected ? 'text-crypto-green' : ''}`} />
            {connected ? `verbunden${job ? ` · Job ${job.jobId.slice(0, 8)}${job.height ? ` · Höhe ${job.height}` : ''}` : ' · warte auf Job'}` : 'nicht verbunden'}
          </div>
          <pre className="max-h-48 overflow-auto rounded border border-border/30 bg-background/60 p-2 text-[11px] leading-relaxed">
            {log.length ? log.join('\n') : 'Noch keine Ereignisse.'}
          </pre>
        </div>
      </CryptoPanel>
    </div>
  );
}
