import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Sigma } from 'lucide-react';
import { factorize, isProbablePrime } from '@/lib/lab-utils';

export function PrimeFactorLab() {
  const [value, setValue] = useState('600851475143');
  const [result, setResult] = useState<{ factors: string[]; prime: boolean; ms: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = () => {
    setError('');
    setResult(null);
    let n: bigint;
    try {
      n = BigInt(value.trim().replace(/[^0-9]/g, '') || '0');
    } catch {
      setError('Bitte eine ganze Zahl eingeben.');
      return;
    }
    if (n < 2n) {
      setError('Zahl muss mindestens 2 sein.');
      return;
    }
    setBusy(true);
    setTimeout(() => {
      const t0 = performance.now();
      const factors = factorize(n);
      const ms = performance.now() - t0;
      setResult({ factors: factors.map((f) => f.toString()), prime: isProbablePrime(n), ms });
      setBusy(false);
    }, 10);
  };

  const grouped = result
    ? Object.entries(
        result.factors.reduce<Record<string, number>>((acc, f) => {
          acc[f] = (acc[f] || 0) + 1;
          return acc;
        }, {}),
      )
    : [];

  return (
    <Card className="border-crypto-gold/20 bg-card/60 backdrop-blur-sm">
      <CardHeader>
        <CardTitle className="font-display text-crypto-gold flex items-center gap-2 text-lg">
          <Sigma className="w-5 h-5" />
          Primfaktor-Zerleger
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Ganze Zahl"
            className="font-mono"
          />
          <Button onClick={run} disabled={busy}>
            {busy ? 'Rechne …' : 'Zerlegen'}
          </Button>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        {result && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-crypto-green/40 text-crypto-green">
                {result.prime ? 'Primzahl' : `${result.factors.length} Faktoren`}
              </Badge>
              <span className="text-[10px] text-muted-foreground font-mono">
                {result.ms.toFixed(1)} ms
              </span>
            </div>
            <div className="rounded-md border border-border/30 bg-muted/10 p-3 font-mono text-sm break-all">
              {grouped.map(([f, c], i) => (
                <span key={f}>
                  {i > 0 && <span className="text-muted-foreground"> × </span>}
                  <span className="text-crypto-gold">{f}</span>
                  {c > 1 && <sup className="text-crypto-blue">{c}</sup>}
                </span>
              ))}
            </div>
          </div>
        )}
        <p className="text-[10px] text-muted-foreground">
          Pollard-Rho + Miller-Rabin. Große RSA-Zahlen bleiben unzerlegbar — das ist Mathematik, keine
          Einstellung.
        </p>
      </CardContent>
    </Card>
  );
}
