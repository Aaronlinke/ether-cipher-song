import { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import { Smartphone, Upload, Download, KeyRound, Loader2, FileCode, Trash2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { buildApk, generateIdentity, pickEntry, PACKAGE_RE, type BuildConfig, type Identity, type Permission, type ProjectFile } from '@/lib/apk/forge';

const ID_KEY = 'omega-apk-identity';
const fmt = (n: number) => n > 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${(n / 1024).toFixed(1)} KB`;

export function ApkWerkstatt() {
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [identity, setIdentity] = useState<Identity | null>(() => { try { return JSON.parse(localStorage.getItem(ID_KEY) || 'null'); } catch { return null; } });
  const [cfg, setCfg] = useState<BuildConfig>({ appName: 'Project Omega', packageId: 'app.projectomega.lab', versionName: '1.0.0', versionCode: 1, orientation: 'auto', fullscreen: false, permissions: [], usbDebug: false, allowInternet: true, iconText: 'Ω', iconBg: '#050505', iconFg: '#00ff88', iconImage: null });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; name: string; size: number; entry: string; count: number; skipped: string[] } | null>(null);
  const set = <K extends keyof BuildConfig>(k: K, v: BuildConfig[K]) => setCfg(c => ({ ...c, [k]: v }));

  useEffect(() => { if (identity) localStorage.setItem(ID_KEY, JSON.stringify(identity)); }, [identity]);
  const entry = useMemo(() => pickEntry(files.map(f => f.path)), [files]);
  const previewUrl = useMemo(() => {
    if (!entry) return null;
    const f = files.find(x => x.path === entry)!;
    return URL.createObjectURL(new Blob([f.data as BlobPart], { type: 'text/html' }));
  }, [entry, files]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  async function importFiles(list: FileList | null) {
    if (!list?.length) return; setError(null); setResult(null); setBusy('Importiere …');
    try {
      const out: ProjectFile[] = [];
      for (const f of Array.from(list)) {
        if (/\.zip$/i.test(f.name)) {
          const zip = await JSZip.loadAsync(f);
          const names = Object.keys(zip.files).filter(n => !zip.files[n].dir && !n.includes('__MACOSX'));
          // gemeinsamen Ordner-Präfix entfernen
          const first = names[0]?.split('/')[0];
          const strip = names.length && names.every(n => n.startsWith(first + '/')) ? first.length + 1 : 0;
          for (const n of names) out.push({ path: n.slice(strip), data: await zip.files[n].async('uint8array') });
        } else {
          const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath;
          out.push({ path: rel ? rel.split('/').slice(1).join('/') : f.name, data: new Uint8Array(await f.arrayBuffer()) });
        }
      }
      setFiles(prev => { const m = new Map(prev.map(p => [p.path, p])); out.forEach(o => m.set(o.path, o)); return [...m.values()].sort((a, b) => a.path.localeCompare(b.path)); });
    } catch (e) { setError(`Import fehlgeschlagen: ${(e as Error).message}`); } finally { setBusy(null); }
  }

  async function newIdentity() {
    if (identity && !confirm('Neuer Schlüssel = Updates bestehender Installationen sind nicht mehr möglich. Fortfahren?')) return;
    setBusy('Erzeuge RSA-2048-Schlüssel …');
    try { setIdentity(await generateIdentity(cfg.appName || 'Project Omega')); } finally { setBusy(null); }
  }
  function exportIdentity() {
    if (!identity) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(identity, null, 2)], { type: 'application/json' }));
    a.download = 'omega-apk-signatur.json'; a.click();
  }
  async function importIdentity(f: File | undefined) {
    if (!f) return; try { const j = JSON.parse(await f.text()); if (!j.keyPem || !j.certPem) throw new Error(); setIdentity(j); } catch { setError('Keine gültige Signatur-Datei'); }
  }

  async function build() {
    setError(null); setResult(null);
    try {
      let id = identity;
      if (!id) { setBusy('Erzeuge Signatur-Schlüssel …'); id = await generateIdentity(cfg.appName); setIdentity(id); }
      setBusy('Baue und signiere APK …');
      const r = await buildApk(cfg, files, id);
      if (result) URL.revokeObjectURL(result.url);
      const name = `${cfg.appName.replace(/[^\w-]+/g, '-').toLowerCase()}-${cfg.versionName}.apk`;
      setResult({ url: URL.createObjectURL(new Blob([r.apk as BlobPart], { type: 'application/vnd.android.package-archive' })), name, size: r.apk.length, entry: r.entry, count: r.fileCount, skipped: r.skipped });
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }

  const total = files.reduce((a, f) => a + f.data.length, 0);
  const pkgOk = PACKAGE_RE.test(cfg.packageId);
  const togglePerm = (p: Permission) => set('permissions', cfg.permissions.includes(p) ? cfg.permissions.filter(x => x !== p) : [...cfg.permissions, p]);

  return (
    <div className="bg-card/50 border border-crypto-green/30 rounded-lg p-4 space-y-4">
      <div className="flex items-center gap-2">
        <Smartphone className="w-5 h-5 text-crypto-green" />
        <h3 className="font-display text-crypto-green uppercase tracking-wider text-sm">APK-Werkstatt</h3>
        <span className="text-[10px] text-muted-foreground">HTML/ZIP → signierte Android-App, komplett im Browser</span>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        {/* 1 Projekt */}
        <div className="space-y-2">
          <Label className="text-xs">1 · Projekt-Dateien</Label>
          <label className="flex flex-col items-center justify-center gap-1 border border-dashed border-crypto-green/40 rounded p-4 cursor-pointer hover:bg-crypto-green/5 text-xs text-muted-foreground"
            onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); importFiles(e.dataTransfer.files); }}>
            <Upload className="w-5 h-5 text-crypto-green" />
            HTML, ZIP oder Dateien hierher ziehen / tippen
            <input type="file" multiple className="hidden" accept=".html,.htm,.zip,.js,.css,.json,.png,.jpg,.svg,.webp,.woff2,*/*" onChange={e => importFiles(e.target.files)} />
          </label>
          <div className="max-h-48 overflow-auto text-[11px] font-mono space-y-0.5">
            {files.map(f => (
              <div key={f.path} className={`flex justify-between gap-2 ${f.path === entry ? 'text-crypto-green' : ''}`}>
                <span className="truncate flex items-center gap-1"><FileCode className="w-3 h-3 shrink-0" />{f.path}</span>
                <span className="text-muted-foreground shrink-0">{fmt(f.data.length)}</span>
              </div>
            ))}
          </div>
          {files.length > 0 && (
            <div className="flex justify-between items-center text-[11px] text-muted-foreground">
              <span>{files.length} Dateien · {fmt(total)} · Start: {entry ?? '— keine HTML —'}</span>
              <Button size="sm" variant="ghost" onClick={() => { setFiles([]); setResult(null); }}><Trash2 className="w-3 h-3" /></Button>
            </div>
          )}
          {previewUrl && <iframe title="Vorschau" src={previewUrl} sandbox="allow-scripts" className="w-full h-64 rounded border border-border bg-background" />}
        </div>

        {/* 2 Konfiguration */}
        <div className="space-y-2 text-xs">
          <Label className="text-xs">2 · App-Einstellungen</Label>
          <div><Label className="text-[10px]">App-Name</Label><Input value={cfg.appName} onChange={e => set('appName', e.target.value)} /></div>
          <div><Label className="text-[10px]">Paket-ID</Label><Input value={cfg.packageId} onChange={e => set('packageId', e.target.value.toLowerCase())} className={pkgOk ? '' : 'border-destructive'} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><Label className="text-[10px]">Version</Label><Input value={cfg.versionName} onChange={e => set('versionName', e.target.value)} /></div>
            <div><Label className="text-[10px]">Build-Nr.</Label><Input type="number" min={1} value={cfg.versionCode} onChange={e => set('versionCode', Math.max(1, +e.target.value || 1))} /></div>
          </div>
          <div><Label className="text-[10px]">Ausrichtung</Label>
            <select value={cfg.orientation} onChange={e => set('orientation', e.target.value as BuildConfig['orientation'])} className="w-full h-9 rounded-md border border-input bg-background px-2">
              <option value="auto">Automatisch</option><option value="portrait">Hochformat</option><option value="landscape">Querformat</option>
            </select>
          </div>
          {([['allowInternet', 'Internet-Zugriff'], ['fullscreen', 'Vollbild'], ['usbDebug', 'USB-Debugging']] as const).map(([k, l]) => (
            <div key={k} className="flex justify-between items-center"><span>{l}</span><Switch checked={cfg[k]} onCheckedChange={v => set(k, v)} /></div>
          ))}
          <div className="flex gap-3 flex-wrap pt-1">
            {([['camera', 'Kamera'], ['microphone', 'Mikrofon'], ['location', 'Standort']] as const).map(([p, l]) => (
              <label key={p} className="flex items-center gap-1"><input type="checkbox" checked={cfg.permissions.includes(p)} onChange={() => togglePerm(p)} />{l}</label>
            ))}
          </div>
        </div>

        {/* 3 Icon, Signatur, Bauen */}
        <div className="space-y-3 text-xs">
          <Label className="text-xs">3 · Icon & Signatur</Label>
          <div className="flex items-center gap-3">
            <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-3xl font-bold font-mono overflow-hidden border border-border" style={{ background: cfg.iconBg, color: cfg.iconFg }}>
              {cfg.iconImage ? <img src={URL.createObjectURL(cfg.iconImage)} alt="Icon" className="w-full h-full object-cover" /> : cfg.iconText || 'Ω'}
            </div>
            <div className="space-y-1 flex-1">
              <Input value={cfg.iconText} maxLength={2} onChange={e => set('iconText', e.target.value)} placeholder="Zeichen" />
              <div className="flex gap-2 items-center">
                <input type="color" value={cfg.iconBg} onChange={e => set('iconBg', e.target.value)} title="Hintergrund" />
                <input type="color" value={cfg.iconFg} onChange={e => set('iconFg', e.target.value)} title="Zeichen" />
                <label className="cursor-pointer underline text-muted-foreground">Bild<input type="file" accept="image/*" className="hidden" onChange={e => set('iconImage', e.target.files?.[0] ?? null)} /></label>
                {cfg.iconImage && <button className="text-muted-foreground" onClick={() => set('iconImage', null)}>×</button>}
              </div>
            </div>
          </div>
          <div className="border border-border rounded p-2 space-y-1">
            <div className="flex items-center gap-1"><KeyRound className="w-3 h-3 text-crypto-green" /> Signatur-Schlüssel</div>
            <div className="font-mono text-[10px] text-muted-foreground break-all">{identity ? `SHA-256 ${identity.sha256.slice(0, 32)}…` : 'Noch keiner — wird beim ersten Bauen erzeugt'}</div>
            <div className="flex gap-1 flex-wrap">
              <Button size="sm" variant="outline" onClick={newIdentity} disabled={!!busy}>Neu</Button>
              <Button size="sm" variant="outline" onClick={exportIdentity} disabled={!identity}>Sichern</Button>
              <label className="inline-flex"><span className="inline-flex items-center h-9 px-3 rounded-md border border-input text-xs cursor-pointer">Laden</span><input type="file" accept=".json" className="hidden" onChange={e => importIdentity(e.target.files?.[0])} /></label>
            </div>
            <p className="text-[10px] text-muted-foreground">Für Updates immer denselben Schlüssel benutzen — sichere ihn.</p>
          </div>
          <Button className="w-full" onClick={build} disabled={!!busy || !entry || !pkgOk}>
            {busy ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />{busy}</> : <><Smartphone className="w-4 h-4 mr-2" />APK bauen</>}
          </Button>
          {error && <p className="text-destructive text-[11px]">{error}</p>}
          {result && (
            <div className="border border-crypto-green/40 rounded p-2 space-y-1">
              <div className="flex items-center gap-1 text-crypto-green"><ShieldCheck className="w-4 h-4" /> Signiert (v1 + v2)</div>
              <div className="text-[11px] text-muted-foreground">{fmt(result.size)} · {result.count} Dateien · Start {result.entry}{result.skipped.length ? ` · ${result.skipped.length} übersprungen` : ''}</div>
              <a href={result.url} download={result.name}><Button size="sm" className="w-full"><Download className="w-4 h-4 mr-2" />{result.name}</Button></a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
