import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Divide } from 'lucide-react';
import { continuedFraction } from '@/lib/lab-utils';

export function ContinuedFractionLab() {
  const [a, setA] = useState('355');
  const [b, setB] = useState('113');
  const [res, setRes] = useState<ReturnType<typeof continuedFraction> | null>(null);
  const [error, setError] = useState('');

  const run = () => {
    setError('');
    try {
      const na = BigInt(a.trim());
      const nb = BigInt(b.trim());
      if (nb === 0n) {
        setError('Nenner darf nicht 0 sein.');
        return;
      }
      setRes(continuedFraction(na, nb));
    } catch {
      setError('Bitte zwei ganze Zahlen eingeben.');
    }
  };

  return (
    <Card className="border-crypto-blue/20 bg-card/60 backdrop-blur-sm">
      <CardHeader>
        <CardTitle className="font-display text-crypto-blue flex items-center gap-2 text-lg">
          <Divide className="w-5 h-5" />
          Kettenbruch-Analyse
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <Input value={a} onChange={(e) => setA(e.target.value)} className="font-mono" placeholder="Zähler" />
          <Input value={b} onChange={(e) => setB(e.target.value)} className="font-mono" placeholder="Nenner" />
        </div>
        <Button onClick={run} className="w-full">
          Entwickeln
        </Button>
        {error && <p className="text-xs text-destructive">{error}</p>}
        {res && (
          <div className="space-y-3">
            <div className="rounded-md border border-border/30 bg-muted/10 p-3 font-mono text-xs break-all">
              [{res.terms.map((t) => t.toString()).join('; ')}]
            </div>
            <div className="space-y-1 max-h-56 overflow-y-auto">
              {res.convergents.map((c, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between text-xs font-mono border-b border-border/20 py-1"
                >
                  <span className="text-muted-foreground">#{i + 1}</span>
                  <span className="text-crypto-blue break-all">
                    {c.n.toString()} / {c.d.toString()}
                  </span>
                  <span className="text-muted-foreground">
                    {(Number(c.n) / Number(c.d)).toPrecision(12)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        <p className="text-[10px] text-muted-foreground">
          Näherungsbrüche (Wiener-Angriff auf RSA nutzt genau diese Folge).
        </p>
      </CardContent>
    </Card>
  );
}
