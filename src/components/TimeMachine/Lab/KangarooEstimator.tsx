import { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Slider } from '@/components/ui/slider';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Rabbit } from 'lucide-react';
import { OPEN_PUZZLES, hasPublicKey } from '@/lib/puzzles';

const SECONDS_PER_YEAR = 31_557_600;

function fmt(x: number) {
  if (!isFinite(x)) return '∞';
  if (x < 1000) return x.toFixed(2);
  const e = Math.floor(Math.log10(x));
  return `${(x / 10 ** e).toFixed(3)} × 10^${e}`;
}

function human(seconds: number) {
  if (!isFinite(seconds)) return '∞';
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)} min`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)} h`;
  if (seconds < SECONDS_PER_YEAR) return `${(seconds / 86400).toFixed(1)} Tage`;
  const y = seconds / SECONDS_PER_YEAR;
  if (y < 1e6) return `${fmt(y)} Jahre`;
  return `${fmt(y)} Jahre (≫ Alter des Universums: 1.38 × 10^10)`;
}

export function KangarooEstimator() {
  const [bits, setBits] = useState(71);
  const [rate, setRate] = useState('1e9');

  const r = Math.max(1, Number(rate) || 1);

  const res = useMemo(() => {
    const space = 2 ** bits;
    const brute = space / 2;
    // Pollard-Kangaroo im Intervall N: ~2·sqrt(N) Gruppenoperationen
    const kangaroo = 2 * Math.sqrt(space);
    // BSGS: sqrt(N) Ops, aber sqrt(N) Speicher (32 Byte/Eintrag)
    const bsgs = Math.sqrt(space);
    const memBytes = bsgs * 32;
    return { space, brute, kangaroo, bsgs, memBytes };
  }, [bits]);

  const pk = hasPublicKey(bits);
  const puzzle = OPEN_PUZZLES.find((p) => p.n === bits);

  return (
    <Card className="border-crypto-purple/30 bg-card/60 backdrop-blur">
      <CardHeader className="pb-3">
        <CardTitle className="font-display text-crypto-purple flex items-center gap-2 text-base">
          <Rabbit className="w-4 h-4" /> Kangaroo-Estimator
        </CardTitle>
        <p className="text-[11px] text-muted-foreground">
          Pollard-Kangaroo vs. BSGS vs. Brute-Force — realistische Aufwandsrechnung pro Puzzle-Bitbreite.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <div className="flex justify-between text-xs mb-2">
            <span className="text-muted-foreground">Bitbreite</span>
            <span className="font-mono text-crypto-gold">#{bits}</span>
          </div>
          <Slider value={[bits]} onValueChange={(v) => setBits(v[0])} min={20} max={160} step={1} />
        </div>

        <div>
          <label className="text-xs text-muted-foreground">Ops/Sekunde (Hardware)</label>
          <Input value={rate} onChange={(e) => setRate(e.target.value)} className="font-mono text-xs mt-1" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          {[
            { label: 'Brute-Force', ops: res.brute },
            { label: 'BSGS (√N)', ops: res.bsgs },
            { label: 'Kangaroo (2√N)', ops: res.kangaroo },
          ].map((m) => (
            <div key={m.label} className="rounded-lg border border-border/40 bg-muted/10 p-3">
              <div className="text-muted-foreground">{m.label}</div>
              <div className="font-mono text-crypto-gold text-[11px] mt-1">{fmt(m.ops)} Ops</div>
              <div className="font-mono text-[11px] text-foreground/80">{human(m.ops / r)}</div>
            </div>
          ))}
        </div>

        <div className="rounded-lg border border-border/40 bg-muted/10 p-3 text-[11px] space-y-1">
          <div className="flex justify-between">
            <span className="text-muted-foreground">BSGS-Speicherbedarf</span>
            <span className="font-mono text-crypto-gold">{fmt(res.memBytes / 1e9)} GB</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Suchraum</span>
            <span className="font-mono">2^{bits} = {fmt(res.space)}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-muted-foreground">Public Key bekannt?</span>
            {pk ? (
              <Badge className="bg-crypto-green/20 text-crypto-green border-crypto-green/40">ja — Kangaroo möglich</Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground">nein — nur Brute-Force</Badge>
            )}
          </div>
          {puzzle && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Offenes Puzzle</span>
              <span className="font-mono text-crypto-gold">{puzzle.reward} BTC · {puzzle.address.slice(0, 12)}…</span>
            </div>
          )}
        </div>

        <p className="text-[10px] text-muted-foreground leading-relaxed">
          Kangaroo braucht zwingend den öffentlichen Schlüssel. Ohne ihn bleibt nur die Adress-Suche mit vollem
          Suchraum — dafür ist der Balken oben die ehrliche Antwort.
        </p>
      </CardContent>
    </Card>
  );
}
