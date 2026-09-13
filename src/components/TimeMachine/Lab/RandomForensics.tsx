import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScanLine } from 'lucide-react';
import { monobitTest, runsTest, chiSquareBytes, toBits, parseHexLoose } from '@/lib/lab-utils';

interface Report {
  bytes: number;
  monobit: { pValue: number; ones: number; zeros: number };
  runs: { pValue: number; runs: number; applicable: boolean };
  chi: { chi: number; normalized: number };
}

export function RandomForensics() {
  const [input, setInput] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');

  const analyze = (bytes: Uint8Array) => {
    if (bytes.length < 4) {
      setError('Mindestens 4 Bytes nötig.');
      return;
    }
    setError('');
    const bits = toBits(bytes);
    setReport({
      bytes: bytes.length,
      monobit: monobitTest(bits),
      runs: runsTest(bits),
      chi: chiSquareBytes(bytes),
    });
  };

  const run = () => {
    try {
      analyze(parseHexLoose(input));
    } catch {
      setError('Konnte die Eingabe nicht als Hex lesen.');
    }
  };

  const sample = () => {
    const b = crypto.getRandomValues(new Uint8Array(256));
    setInput(Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join(''));
    analyze(b);
  };

  const verdict = (p: number) => (p >= 0.01 ? 'unauffällig' : 'auffällig');
  const tone = (p: number) => (p >= 0.01 ? 'text-crypto-green' : 'text-destructive');

  return (
    <Card className="border-crypto-purple/20 bg-card/60 backdrop-blur-sm">
      <CardHeader>
        <CardTitle className="font-display text-crypto-purple flex items-center gap-2 text-lg">
          <ScanLine className="w-5 h-5" />
          Zufalls-Forensik
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Hex-Daten einfügen (z. B. Schlüsselmaterial)"
          className="font-mono text-xs min-h-24"
        />
        <div className="flex gap-2">
          <Button onClick={run} className="flex-1">
            Prüfen
          </Button>
          <Button onClick={sample} variant="outline" className="flex-1">
            Zufallsprobe
          </Button>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        {report && (
          <div className="space-y-2 text-xs font-mono">
            <Badge variant="outline" className="border-crypto-purple/40 text-crypto-purple">
              {report.bytes} Bytes • {report.bytes * 8} Bit
            </Badge>
            <div className="flex justify-between border-b border-border/20 py-1">
              <span className="text-muted-foreground">Monobit (1/0: {report.monobit.ones}/{report.monobit.zeros})</span>
              <span className={tone(report.monobit.pValue)}>
                p={report.monobit.pValue.toFixed(4)} · {verdict(report.monobit.pValue)}
              </span>
            </div>
            <div className="flex justify-between border-b border-border/20 py-1">
              <span className="text-muted-foreground">Runs ({report.runs.runs})</span>
              <span className={tone(report.runs.pValue)}>
                p={report.runs.pValue.toFixed(4)} · {verdict(report.runs.pValue)}
              </span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-muted-foreground">Chi² Bytes ({report.chi.chi.toFixed(1)})</span>
              <span
                className={
                  report.chi.normalized > 0.7 && report.chi.normalized < 1.4
                    ? 'text-crypto-green'
                    : 'text-destructive'
                }
              >
                χ²/df={report.chi.normalized.toFixed(3)} ·{' '}
                {report.chi.normalized > 0.7 && report.chi.normalized < 1.4 ? 'unauffällig' : 'auffällig'}
              </span>
            </div>
          </div>
        )}
        <p className="text-[10px] text-muted-foreground">
          p &lt; 0,01 heißt: das Material sieht nicht nach echtem Zufall aus — ein Hinweis auf schwache
          Schlüsselerzeugung.
        </p>
      </CardContent>
    </Card>
  );
}
