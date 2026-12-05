import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, Check, Copy, Download, Loader2, Paperclip, Plus, ShieldCheck, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { LegalDisclaimer } from './LegalDisclaimer';
import { OmegaWorkspace } from './OmegaWorkspace';
import { requestAgent, type AgentItem } from '@/lib/omega-stream';
import { runTool, TOOL_LABELS, type Artifact, type Attachment } from '@/lib/omega-tools';

type Message = { id: string; role: 'user' | 'assistant'; text: string; tools?: string[]; artifacts?: Artifact[]; error?: boolean };

export function OmegaChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [module, setModule] = useState<string | null>(null);
  const [legal, setLegal] = useState(() => sessionStorage.getItem('omega-legal-accepted') !== 'yes');
  const [pending, setPending] = useState<Attachment[]>([]);
  const [fileError, setFileError] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const history = useRef<AgentItem[]>([]);
  const attachments = useRef(new Map<string, Attachment>());
  const controller = useRef<AbortController | null>(null);
  const uploads = useRef<HTMLInputElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const draft = useRef<HTMLTextAreaElement>(null);
  const artifacts = useRef<string[]>([]);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, status]);
  useEffect(() => () => { controller.current?.abort(); artifacts.current.forEach(url => URL.revokeObjectURL(url)); }, []);

  function reset() {
    if (busy) return;
    artifacts.current.forEach(url => URL.revokeObjectURL(url));
    artifacts.current = []; history.current = []; attachments.current.clear();
    setMessages([]); setPending([]); setInput(''); setFileError(''); draft.current?.focus();
  }

  async function importFiles(files: FileList | null) {
    if (!files) return;
    setFileError('');
    const out: Attachment[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 40 * 1024 * 1024) { setFileError(`${file.name}: maximal 40 MB.`); continue; }
      out.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    }
    setPending(prev => [...prev.filter(a => !out.some(b => b.name === a.name)), ...out]);
    if (uploads.current) uploads.current.value = '';
  }

  async function send(text = input) {
    if (busy || legal || (!text.trim() && !pending.length)) return;
    const fileNote = pending.length ? `\n\nAngehängte Dateien (lokal verfügbar): ${pending.map(a => a.name).join(', ')}` : '';
    const prompt = (text.trim() || 'Analysiere die angehängte Datei.') + fileNote;
    pending.forEach(a => attachments.current.set(a.name, a));
    setPending([]); setInput(''); setBusy(true); setStatus('OMEGA denkt …');
    const id = crypto.randomUUID();
    setMessages(prev => [...prev, { id: crypto.randomUUID(), role: 'user', text: prompt }, { id, role: 'assistant', text: '' }]);
    history.current.push({ role: 'user', content: prompt });
    const abort = new AbortController(); controller.current = abort;
    let textOut = '';
    const update = (patch: Partial<Message>) => setMessages(prev => prev.map(m => m.id === id ? { ...m, ...patch } : m));
    try {
      for (let round = 0; round < 8; round++) {
        const result = await requestAgent(history.current, abort.signal, delta => {
          textOut += delta; update({ text: textOut });
        });
        history.current.push(...result.output);
        if (!result.calls.length) break;
        for (const call of result.calls) {
          if (abort.signal.aborted) throw new DOMException('Abgebrochen', 'AbortError');
          const label = TOOL_LABELS[call.name] ?? call.name;
          setStatus(`${label} arbeitet …`);
          let args: Record<string, unknown>;
          try { args = JSON.parse(call.arguments); } catch { args = {}; }
          const r = await runTool(call.name, args, { attachments: attachments.current, openModule: setModule });
          history.current.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(r.output, (_, v) => typeof v === 'bigint' ? String(v) : v) });
          if (r.artifacts) artifacts.current.push(...r.artifacts.map(a => a.url));
          setMessages(prev => prev.map(m => m.id === id ? { ...m, tools: [...(m.tools ?? []), label], artifacts: [...(m.artifacts ?? []), ...(r.artifacts ?? [])] } : m));
        }
        textOut += textOut ? '\n\n' : '';
        setStatus('OMEGA fasst zusammen …');
        if (round === 7) throw new Error('Die Bearbeitung ist noch nicht abgeschlossen. Frage nach dem bisherigen Ergebnis.');
      }
      if (!textOut.trim()) update({ text: 'Bearbeitung abgeschlossen.' });
    } catch (e) {
      const cancelled = abort.signal.aborted;
      update({ text: `${textOut}${textOut ? '\n\n' : ''}${cancelled ? 'Bearbeitung gestoppt.' : e instanceof Error ? e.message : 'Anfrage fehlgeschlagen.'}`, error: !cancelled });
      // A stopped turn may have incomplete function calls; do not replay them later.
      if (cancelled) history.current = history.current.filter(item => !['function_call', 'function_call_output'].includes(String(item.type)));
    } finally { setBusy(false); setStatus(''); controller.current = null; draft.current?.focus(); }
  }

  const examples = ['Berechne 2^71 und erkläre mir das Ergebnis', 'Analysiere Bitcoin-Puzzle 71', 'Baue eine Taschenrechner-APK'];
  return <div className="flex h-dvh flex-col bg-background text-foreground overflow-hidden">
    <header className="flex shrink-0 items-center justify-between border-b border-border/15 px-4 py-4 sm:px-8">
      <div className="flex items-center gap-3 min-w-0">
        <img src="/favicon.png" alt="" className="h-9 w-9 rounded" />
        <div><p className="font-display text-sm sm:text-base">PROJECT OMEGA</p><p className="text-[10px] text-crypto-green">VENOM · COLLECTIVE INTELLIGENCE</p></div>
      </div>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" title="Rechtlicher Hinweis" aria-label="Rechtlicher Hinweis" onClick={() => setLegal(true)}><ShieldCheck className="h-4 w-4 text-muted-foreground" /></Button>
        <Button variant="ghost" size="icon" disabled={busy} title="Neues Gespräch" aria-label="Neues Gespräch" onClick={reset}><Plus className="h-5 w-5" /></Button>
      </div>
    </header>

    <main className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-8" aria-label="Gespräch">
      <div className="mx-auto max-w-3xl">
        {!messages.length ? <div className="flex min-h-[50dvh] flex-col items-center justify-center py-10 text-center">
          <span className="text-crypto-green font-mono text-xs mb-6">Ω / VENOM</span>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight">Was nehmen wir uns vor?</h1>
          <p className="mt-4 text-muted-foreground text-sm">Ich bin da.</p>
          <div className="mt-10 flex flex-col items-start gap-2 w-full max-w-lg">
            {examples.map((example, i) => <Button key={example} variant="ghost" className="h-auto w-full justify-between text-left whitespace-normal py-3 text-sm text-muted-foreground hover:text-crypto-green border-b border-border/10" disabled={legal || busy} onClick={() => void send(example)}><span className="min-w-0">{example}</span><ArrowUp className={`ml-4 h-4 w-4 shrink-0 ${i === 0 ? 'text-crypto-gold' : i === 1 ? 'text-crypto-blue' : 'text-crypto-green'}`} /></Button>)}
          </div>
        </div> : <div className="space-y-8 py-8">
          {messages.map(m => <article key={m.id} className={m.role === 'user' ? 'ml-auto w-fit max-w-[90%] rounded-lg bg-muted/60 px-4 py-3' : 'min-w-0'} aria-label={m.role === 'user' ? 'Deine Nachricht' : 'OMEGA Antwort'}>
            {m.role === 'assistant' && <p className="mb-3 text-xs text-crypto-green font-semibold">OMEGA</p>}
            {m.tools?.length ? <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1">{m.tools.map((t, i) => <span key={`${t}-${i}`} className="text-[11px] text-muted-foreground inline-flex items-center gap-1"><Check className="h-3 w-3 text-crypto-green" />{t}</span>)}</div> : null}
            <div className={`prose prose-sm prose-invert max-w-none break-words prose-p:leading-relaxed prose-p:text-foreground/90 prose-headings:text-foreground prose-code:text-crypto-green prose-pre:bg-muted/60 prose-pre:max-w-full prose-pre:overflow-x-auto prose-a:text-crypto-blue prose-strong:text-foreground ${m.error ? 'text-destructive' : ''}`}>
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.text}</ReactMarkdown>
            </div>
            {m.artifacts?.map(a => <Button key={a.url} asChild variant="outline" className="mt-4 max-w-full h-auto whitespace-normal py-3 text-left border-crypto-green/30 text-crypto-green"><a href={a.url} download={a.filename}><Download className="mr-2 h-4 w-4 shrink-0" /><span className="break-all">{a.filename} · {(a.size / 1024).toFixed(0)} KB</span></a></Button>)}
            {m.role === 'assistant' && m.text && <Button variant="ghost" size="icon" title="Antwort kopieren" aria-label="Antwort kopieren" className="mt-2 h-7 w-7 text-muted-foreground" onClick={() => { void navigator.clipboard.writeText(m.text).then(() => { setCopied(m.id); setTimeout(() => setCopied(null), 1500); }); }}>{copied === m.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}</Button>}
          </article>)}
        </div>}
        {busy && <p className="flex items-center gap-2 pb-6 text-xs text-crypto-green" role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" />{status}</p>}
        <div ref={bottom} />
      </div>
    </main>

    <div className="shrink-0 px-4 pb-4 sm:px-8 sm:pb-6">
      <form className="mx-auto max-w-3xl rounded-lg border border-border/20 bg-card p-3 focus-within:border-crypto-green/50 transition-colors" onSubmit={e => { e.preventDefault(); void send(); }}>
        {pending.length > 0 && <div className="flex flex-wrap gap-2 pb-2">{pending.map(a => <span key={a.name} className="inline-flex max-w-full items-center gap-1 text-xs text-crypto-blue"><Paperclip className="h-3 w-3 shrink-0" /><span className="truncate">{a.name}</span><Button type="button" variant="ghost" size="icon" className="h-5 w-5" aria-label={`${a.name} entfernen`} onClick={() => setPending(p => p.filter(f => f.name !== a.name))}><X className="h-3 w-3" /></Button></span>)}</div>}
        <Textarea ref={draft} value={input} onChange={e => setInput(e.target.value)} aria-label="Nachricht an OMEGA" placeholder="Sprich mit OMEGA …" disabled={legal} className="min-h-[64px] max-h-[180px] resize-y border-0 bg-transparent p-1 shadow-none focus-visible:ring-0 text-sm" onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
        <div className="flex items-center justify-between mt-2">
          <input type="file" ref={uploads} multiple className="hidden" onChange={e => void importFiles(e.target.files)} />
          <Button type="button" variant="ghost" size="icon" disabled={busy || legal} aria-label="Datei anhängen" title="Datei anhängen" onClick={() => uploads.current?.click()} className="text-muted-foreground"><Paperclip className="h-5 w-5" /></Button>
          {busy ? <Button type="button" size="icon" variant="outline" aria-label="Bearbeitung stoppen" title="Stoppen" onClick={() => controller.current?.abort()}><Square className="h-4 w-4" /></Button> : <Button type="submit" size="icon" aria-label="Nachricht senden" title="Senden" disabled={legal || (!input.trim() && !pending.length)} className="bg-crypto-green text-background hover:bg-crypto-green/80"><ArrowUp className="h-5 w-5" /></Button>}
        </div>
        {fileError && <p role="alert" className="text-xs text-destructive px-1">{fileError}</p>}
      </form>
      <p className="mx-auto max-w-3xl text-center text-[10px] text-muted-foreground mt-3">KI-Antworten können Fehler enthalten. Keine privaten Schlüssel im Chat teilen.</p>
    </div>

    <Dialog open={legal} onOpenChange={open => { if (!open && sessionStorage.getItem('omega-legal-accepted') === 'yes') setLegal(false); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto max-w-2xl border-border/20">
        <DialogTitle>Willkommen bei PROJECT OMEGA</DialogTitle>
        <DialogDescription>Forschung · Bildung · autorisierte Nutzung</DialogDescription>
        <LegalDisclaimer />
        <Button className="bg-crypto-green text-background hover:bg-crypto-green/80" onClick={() => { sessionStorage.setItem('omega-legal-accepted', 'yes'); setLegal(false); }}>Verstanden, weiter zu OMEGA</Button>
      </DialogContent>
    </Dialog>
    <OmegaWorkspace module={module} onClose={() => setModule(null)} />
  </div>;
}