import { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Waves } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { collatzPath } from '@/lib/lab-utils';

export function CollatzChronograph() {
  const [seed, setSeed] = useState('27');
  const [path, setPath] = useState<bigint[]>(() => collatzPath(27n));
  const [error, setError] = useState('');

  const run = () => {
    try {
      const n = BigInt(seed.trim());
      if (n < 1n) {
        setError('Startwert muss mindestens 1 sein.');
        return;
      }
      setError('');
      setPath(collatzPath(n));
    } catch {
      setError('Bitte eine ganze Zahl eingeben.');
    }
  };

  const data = useMemo(
    () =>
      path.map((v, i) => ({
        step: i,
        value: Number(v),
        log: Math.log2(Number(v) || 1),
      })),
    [path],
  );

  const peak = useMemo(() => path.reduce((m, v) => (v > m ? v : m), 0n), [path]);

  return (
    <Card className="border-crypto-green/20 bg-card/60 backdrop-blur-sm">
      <CardHeader>
        <CardTitle className="font-display text-crypto-green flex items-center gap-2 text-lg">
          <Waves className="w-5 h-5" />
          Collatz-Chronograph
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input value={seed} onChange={(e) => setSeed(e.target.value)} className="font-mono" />
          <Button onClick={run}>Verfolgen</Button>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline" className="border-crypto-green/40 text-crypto-green">
            {path.length - 1} Schritte
          </Badge>
          <Badge variant="outline" className="border-crypto-gold/40 text-crypto-gold break-all">
            Maximum {peak.toString()}
          </Badge>
        </div>
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data}>
              <XAxis dataKey="step" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
              <Tooltip
                contentStyle={{
                  background: 'hsl(var(--card))',
                  border: '1px solid hsl(var(--border))',
                  fontSize: 11,
                }}
              />
              <Line
                type="monotone"
                dataKey="log"
                name="log₂(n)"
                stroke="hsl(var(--crypto-green, 140 80% 50%))"
                dot={false}
                strokeWidth={2}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="text-[10px] text-muted-foreground">
          Gerade → n/2, ungerade → 3n+1. Dargestellt ist die Bitlänge über die Zeit.
        </p>
      </CardContent>
    </Card>
  );
}
