import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Slider } from '@/components/ui/slider';
import { KeySquare } from 'lucide-react';
import { shamirSplit, shamirCombine, parseHexLoose } from '@/lib/lab-utils';
import { bytesToHex } from '@/lib/crypto-utils';
import { toast } from 'sonner';

export function ShamirVault() {
  const [secret, setSecret] = useState('0000000000000000000000000000000000000000000000000000000000000042');
  const [shares, setShares] = useState(5);
  const [threshold, setThreshold] = useState(3);
  const [parts, setParts] = useState<string[]>([]);
  const [combineIn, setCombineIn] = useState('');
  const [restored, setRestored] = useState('');

  const split = () => {
    try {
      const bytes = parseHexLoose(secret);
      if (!bytes.length) return toast.error('Bitte Hex-Geheimnis eingeben');
      if (threshold > shares) return toast.error('Schwelle darf nicht größer als Anzahl sein');
      const out = shamirSplit(bytes, shares, threshold);
      const lines = out.map((s) => `${s.x.toString(16).padStart(2, '0')}:${bytesToHex(s.y)}`);
      setParts(lines);
      setCombineIn(lines.slice(0, threshold).join('\n'));
      toast.success(`${shares} Shares erzeugt (${threshold} nötig)`);
    } catch {
      toast.error('Split fehlgeschlagen');
    }
  };

  const combine = () => {
    try {
      const rows = combineIn.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const [x, y] = l.split(':');
        return { x: parseInt(x, 16), y: parseHexLoose(y) };
      });
      if (rows.length < 2) return toast.error('Mindestens 2 Shares nötig');
      setRestored(bytesToHex(shamirCombine(rows)));
    } catch {
      toast.error('Format: xx:hexdaten pro Zeile');
    }
  };

  const ok = restored && restored === parseHexLoose(secret) && bytesToHex(parseHexLoose(secret)) === restored;

  return (
    <Card className="border-crypto-gold/30 bg-card/60 backdrop-blur">
      <CardHeader className="pb-3">
        <CardTitle className="font-display text-crypto-gold flex items-center gap-2 text-base">
          <KeySquare className="w-4 h-4" /> Shamir-Vault (GF(256))
        </CardTitle>
        <p className="text-[11px] text-muted-foreground">
          Schlüssel in k-von-n Teile zerlegen — Lagrange-Interpolation über dem Galoisfeld, wie in SLIP-0039.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input value={secret} onChange={(e) => setSecret(e.target.value)} className="font-mono text-[10px]" />
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-[11px] text-muted-foreground mb-1">Shares: <span className="font-mono text-crypto-gold">{shares}</span></div>
            <Slider value={[shares]} onValueChange={(v) => setShares(v[0])} min={2} max={12} step={1} />
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground mb-1">Schwelle: <span className="font-mono text-crypto-gold">{threshold}</span></div>
            <Slider value={[threshold]} onValueChange={(v) => setThreshold(v[0])} min={2} max={12} step={1} />
          </div>
        </div>
        <Button onClick={split} className="w-full bg-crypto-gold/20 text-crypto-gold border border-crypto-gold/40 hover:bg-crypto-gold/30">
          Aufteilen
        </Button>

        {parts.length > 0 && (
          <div className="rounded border border-border/40 bg-muted/10 p-2 space-y-1 max-h-40 overflow-auto">
            {parts.map((p) => (
              <div key={p} className="font-mono text-[9px] break-all text-muted-foreground">{p}</div>
            ))}
          </div>
        )}

        <Textarea value={combineIn} onChange={(e) => setCombineIn(e.target.value)} rows={4}
          className="font-mono text-[9px]" placeholder="01:aabb… (eine Zeile pro Share)" />
        <Button variant="outline" onClick={combine} className="w-full">Rekonstruieren</Button>
        {restored && (
          <div className={`rounded p-2 font-mono text-[10px] break-all border ${ok ? 'border-crypto-green/40 bg-crypto-green/10 text-crypto-green' : 'border-destructive/40 bg-destructive/10'}`}>
            {restored}{ok ? '  ✓ identisch' : '  ✗ weicht ab'}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
