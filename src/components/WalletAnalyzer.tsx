import { useCallback, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Wallet, FileSearch, Globe, ShieldCheck, Download, Upload, AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  analyzeWalletFile, deriveXpubAddresses, fetchAddressReport, walletHealth, satToBtc, isValidAddress,
  type FileReport, type AddressReport, type ExplorerKey,
} from '@/lib/wallet-analyzer';

const fmtDate = (t?: number) => (t ? new Date(t * 1000).toLocaleDateString('de-DE') : '–');

function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
}

export function WalletAnalyzer() {
  const [file, setFile] = useState<FileReport | null>(null);
  const [busyFile, setBusyFile] = useState(false);
  const [input, setInput] = useState('');
  const [explorer, setExplorer] = useState<ExplorerKey>('mempool');
  const [gap, setGap] = useState(20);
  const [reports, setReports] = useState<AddressReport[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const onFile = useCallback(async (f: File) => {
    if (f.size > 200 * 1024 * 1024) { toast.error('Datei größer als 200 MB'); return; }
    setBusyFile(true);
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      setFile(analyzeWalletFile(f.name, bytes));
    } catch (e) { toast.error(`Analyse fehlgeschlagen: ${(e as Error).message}`); }
    finally { setBusyFile(false); }
  }, []);

  const runOnline = async (list?: string[]) => {
    let addrs: string[] = [];
    const tokens = (list ? list : input.split(/[\s,;]+/)).map(t => t.trim()).filter(Boolean);
    try {
      for (const t of tokens) {
        if (/^[xyz]pub/.test(t)) {
          addrs.push(...deriveXpubAddresses(t, 0, gap).addresses.map(a => a.address));
          addrs.push(...deriveXpubAddresses(t, 1, Math.max(5, Math.floor(gap / 2))).addresses.map(a => a.address));
        } else if (isValidAddress(t)) addrs.push(t);
        else toast.warning(`Übersprungen (ungültig): ${t.slice(0, 20)}…`);
      }
    } catch (e) { toast.error((e as Error).message); return; }
    addrs = [...new Set(addrs)].slice(0, 200);
    if (!addrs.length) { toast.error('Keine gültigen Adressen oder xpubs gefunden'); return; }
    setReports([]); setProgress({ done: 0, total: addrs.length });
    const out: AddressReport[] = [];
    for (let i = 0; i < addrs.length; i++) {
      try { out.push(await fetchAddressReport(addrs[i], explorer)); setReports([...out]); }
      catch (e) { toast.error(`${addrs[i].slice(0, 12)}…: ${(e as Error).message}`); }
      setProgress({ done: i + 1, total: addrs.length });
      await new Promise(r => setTimeout(r, 250));
    }
    setProgress(null);
  };

  const totals = useMemo(() => ({
    balance: reports.reduce((s, r) => s + r.balance, 0),
    received: reports.reduce((s, r) => s + r.received, 0),
    used: reports.filter(r => r.txCount > 0).length,
    health: walletHealth(reports),
  }), [reports]);

  const healthColor = totals.health.score >= 75 ? 'text-crypto-green' : totals.health.score >= 45 ? 'text-crypto-gold' : 'text-destructive';

  return (
    <Card className="border-crypto-cyan/30 bg-card/60 backdrop-blur">
      <CardHeader className="pb-3">
        <CardTitle className="font-display text-crypto-cyan flex items-center gap-2 text-base">
          <Wallet className="w-4 h-4" /> Wallet-Analyse — Bitcoin Core & Blockchain
        </CardTitle>
        <p className="text-[10px] text-muted-foreground">
          Wallet-Dateien werden nur in deinem Browser gelesen und nie hochgeladen. Private Schlüssel werden nie angezeigt.
          Online-Abfragen verraten die Adressen an den gewählten Explorer.
        </p>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="file">
          <TabsList className="grid grid-cols-2 w-full">
            <TabsTrigger value="file"><FileSearch className="w-3 h-3 mr-1" />Wallet-Datei</TabsTrigger>
            <TabsTrigger value="chain"><Globe className="w-3 h-3 mr-1" />Adressen & xpub</TabsTrigger>
          </TabsList>

          {/* ---------- DATEI ---------- */}
          <TabsContent value="file" className="space-y-4 mt-4">
            <label
              className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-crypto-cyan/30 rounded-lg p-6 cursor-pointer hover:bg-crypto-cyan/5"
              onDragOver={e => e.preventDefault()}
              onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
            >
              {busyFile ? <Loader2 className="w-6 h-6 animate-spin text-crypto-cyan" /> : <Upload className="w-6 h-6 text-crypto-cyan" />}
              <span className="text-xs">wallet.dat, SQLite-Wallet oder Export hierher ziehen oder antippen</span>
              <input type="file" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
            </label>

            {file && (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-2 items-center">
                  <Badge variant="outline">{file.name}</Badge>
                  <Badge variant="outline">{(file.size / 1024).toFixed(1)} KB</Badge>
                  <Badge className="bg-crypto-cyan/20 text-crypto-cyan">{file.format}</Badge>
                  <Badge variant={file.encrypted ? 'default' : 'destructive'}>{file.encrypted ? 'Verschlüsselt' : 'Nicht verschlüsselt'}</Badge>
                  <Button size="sm" variant="ghost" className="ml-auto h-7" onClick={() => download('wallet-bericht.json', file)}>
                    <Download className="w-3 h-3 mr-1" />Bericht
                  </Button>
                </div>

                {file.warnings.map(w => (
                  <div key={w} className="flex gap-2 p-2 rounded border border-crypto-gold/30 bg-crypto-gold/5">
                    <AlertTriangle className="w-3 h-3 text-crypto-gold shrink-0 mt-0.5" /><span>{w}</span>
                  </div>
                ))}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    ['Adressen', file.addresses.length],
                    ['xpubs', file.xpubs.length],
                    ['Deskriptoren', file.descriptors.length],
                    ['Schlüssel-Einträge', file.privateMaterial.privateRecords],
                  ].map(([k, v]) => (
                    <div key={k} className="p-2 rounded bg-muted/30 text-center">
                      <div className="text-lg font-display text-crypto-cyan">{v}</div>
                      <div className="text-[10px] text-muted-foreground">{k}</div>
                    </div>
                  ))}
                </div>

                {file.bdb && (
                  <div className="font-mono text-[10px] text-muted-foreground">
                    BDB {file.bdb.magic} · Version {file.bdb.version} · Seite {file.bdb.pageSize} B · {file.bdb.byteOrder}
                  </div>
                )}
                {file.sqlitePageSize && <div className="font-mono text-[10px] text-muted-foreground">SQLite · Seite {file.sqlitePageSize} B</div>}

                {Object.keys(file.records).length > 0 && (
                  <div>
                    <div className="text-[10px] uppercase text-muted-foreground mb-1">Gefundene Eintragstypen (geschätzt)</div>
                    <div className="flex flex-wrap gap-1">
                      {Object.entries(file.records).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                        <Badge key={k} variant="outline" className="font-mono text-[10px]">{k}: {v}</Badge>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <div className="text-[10px] uppercase text-muted-foreground mb-1">
                    Entropie {file.stats.entropy.toFixed(3)} / 8 bit · χ² {file.stats.chi.toFixed(0)} · Nullbytes {(file.stats.zeroRatio * 100).toFixed(1)} %
                  </div>
                  <div className="flex h-5 rounded overflow-hidden">
                    {file.stats.map.map((e, i) => (
                      <div key={i} className="flex-1" style={{ backgroundColor: `hsl(var(--crypto-cyan) / ${Math.max(0.05, e / 8)})` }} title={`${e.toFixed(2)} bit`} />
                    ))}
                  </div>
                </div>

                {file.addresses.length > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase text-muted-foreground">Adressen (Prüfsumme bestätigt)</span>
                      <Button size="sm" className="h-7" disabled={!!progress}
                        onClick={() => runOnline([...file.addresses.map(a => a.address), ...file.xpubs])}>
                        <Globe className="w-3 h-3 mr-1" />Online prüfen
                      </Button>
                    </div>
                    <div className="max-h-48 overflow-auto rounded border border-border/50">
                      {file.addresses.slice(0, 300).map(a => (
                        <div key={a.address} className="flex justify-between gap-2 px-2 py-1 font-mono text-[10px] border-b border-border/30">
                          <span className="break-all">{a.address}</span><Badge variant="outline" className="text-[9px] shrink-0">{a.type}</Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {file.xpubs.map(x => <div key={x} className="font-mono text-[10px] break-all text-crypto-purple">{x}</div>)}
                {file.descriptors.map(d => <div key={d} className="font-mono text-[10px] break-all text-muted-foreground">{d}</div>)}
              </div>
            )}
          </TabsContent>

          {/* ---------- BLOCKCHAIN ---------- */}
          <TabsContent value="chain" className="space-y-4 mt-4">
            <Textarea value={input} onChange={e => setInput(e.target.value)} rows={4} className="font-mono text-xs"
              placeholder="Bitcoin-Adressen und/oder xpub / ypub / zpub, getrennt durch Leerzeichen oder Zeilen" />
            <div className="flex flex-wrap gap-2 items-center text-xs">
              <span className="text-muted-foreground">Explorer:</span>
              {(['mempool', 'blockstream'] as ExplorerKey[]).map(k => (
                <Button key={k} size="sm" variant={explorer === k ? 'default' : 'outline'} className="h-7" onClick={() => setExplorer(k)}>{k}</Button>
              ))}
              <span className="text-muted-foreground ml-2">xpub-Lücke:</span>
              {[10, 20, 50].map(g => (
                <Button key={g} size="sm" variant={gap === g ? 'default' : 'outline'} className="h-7" onClick={() => setGap(g)}>{g}</Button>
              ))}
              <Button size="sm" className="h-7 ml-auto" disabled={!!progress || !input.trim()} onClick={() => runOnline()}>
                {progress ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Globe className="w-3 h-3 mr-1" />}Analysieren
              </Button>
            </div>
            {progress && <Progress value={(progress.done / progress.total) * 100} />}

            {reports.length > 0 && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-2 rounded bg-muted/30"><div className="font-display text-crypto-green">{satToBtc(totals.balance)}</div><div className="text-[10px] text-muted-foreground">Guthaben BTC</div></div>
                  <div className="p-2 rounded bg-muted/30"><div className="font-display text-crypto-cyan">{satToBtc(totals.received)}</div><div className="text-[10px] text-muted-foreground">Empfangen BTC</div></div>
                  <div className="p-2 rounded bg-muted/30"><div className="font-display">{totals.used}/{reports.length}</div><div className="text-[10px] text-muted-foreground">Benutzt</div></div>
                  <div className="p-2 rounded bg-muted/30"><div className={`font-display ${healthColor}`}>{totals.health.score}/100</div><div className="text-[10px] text-muted-foreground">Gesundheit</div></div>
                </div>
                <div className="flex flex-wrap gap-1 items-center">
                  <ShieldCheck className="w-3 h-3 text-crypto-green" />
                  {totals.health.notes.map(n => <Badge key={n} variant="outline" className="text-[10px]">{n}</Badge>)}
                  <Button size="sm" variant="ghost" className="h-7 ml-auto" onClick={() => download('adress-analyse.json', { totals, reports })}>
                    <Download className="w-3 h-3 mr-1" />JSON
                  </Button>
                </div>
                <div className="max-h-96 overflow-auto space-y-2">
                  {reports.filter(r => r.txCount > 0 || reports.length <= 10).map(r => (
                    <div key={r.address} className="p-2 rounded border border-border/50 text-[10px] space-y-1">
                      <div className="flex justify-between gap-2">
                        <a href={`https://mempool.space/address/${r.address}`} target="_blank" rel="noreferrer" className="font-mono break-all text-crypto-cyan hover:underline">{r.address}</a>
                        <Badge variant="outline" className="text-[9px] shrink-0">{r.type}</Badge>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 text-muted-foreground">
                        <span>Guthaben: <b className="text-foreground">{satToBtc(r.balance)}</b></span>
                        <span>Transaktionen: {r.txCount}</span>
                        <span>Offene Beträge: {r.utxos}</span>
                        <span>{fmtDate(r.firstSeen)} → {fmtDate(r.lastSeen)}</span>
                      </div>
                      {r.flags.map(f => <div key={f} className="text-crypto-gold">⚠ {f}</div>)}
                    </div>
                  ))}
                  {reports.length > 10 && reports.every(r => r.txCount === 0) && (
                    <p className="text-xs text-muted-foreground">Keine der {reports.length} Adressen wurde je benutzt.</p>
                  )}
                </div>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
