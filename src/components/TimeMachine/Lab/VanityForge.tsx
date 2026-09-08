import { useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Sparkles, Play, Square } from 'lucide-react';
import { privateKeyToAddress, bytesToHex, generateRandomBytes } from '@/lib/crypto-utils';
import { emit } from '@/lib/pipeline-bus';
import { toast } from 'sonner';

export function VanityForge() {
  const [prefix, setPrefix] = useState('1Omni');
  const [running, setRunning] = useState(false);
  const [tries, setTries] = useState(0);
  const [rate, setRate] = useState(0);
  const [hit, setHit] = useState<{ key: string; address: string } | null>(null);
  const stop = useRef(false);

  const difficulty = Math.pow(58, Math.max(0, prefix.length - 1));

  const run = async () => {
    if (!/^1[1-9A-HJ-NP-Za-km-z]*$/.test(prefix)) {
      toast.error('Präfix muss mit 1 beginnen und Base58-Zeichen nutzen (kein 0, O, I, l).');
      return;
    }
    stop.current = false;
    setRunning(true);
    setHit(null);
    setTries(0);
    let n = 0;
    const t0 = performance.now();

    const loop = async () => {
      for (let i = 0; i < 250; i++) {
        const key = bytesToHex(generateRandomBytes(32));
        const address = await privateKeyToAddress(key, true);
        n++;
        if (address.startsWith(prefix)) {
          setHit({ key, address });
          setTries(n);
          setRunning(false);
          stop.current = true;
          emit({ kind: 'key', value: key, source: 'Vanity-Forge', target: 'universal', meta: { address } });
          toast.success('Vanity-Adresse gefunden!');
          return;
        }
      }
      setTries(n);
      setRate(n / ((performance.now() - t0) / 1000));
      if (!stop.current) setTimeout(loop, 0);
      else setRunning(false);
    };
    loop();
  };

  return (
    <Card className="border-crypto-gold/30 bg-card/60 backdrop-blur">
      <CardHeader className="pb-3">
        <CardTitle className="font-display text-crypto-gold flex items-center gap-2 text-base">
          <Sparkles className="w-4 h-4" /> Vanity-Forge
        </CardTitle>
        <p className="text-[11px] text-muted-foreground">
          Echte Wunschadressen: Zufallsschlüssel → secp256k1 → HASH160 → Base58, bis das Präfix passt.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-2">
          <Input value={prefix} onChange={(e) => setPrefix(e.target.value)} className="font-mono text-xs" placeholder="1Sat" />
          {running ? (
            <Button variant="destructive" onClick={() => { stop.current = true; }}>
              <Square className="w-4 h-4" />
            </Button>
          ) : (
            <Button onClick={run} className="bg-crypto-gold/20 text-crypto-gold border border-crypto-gold/40 hover:bg-crypto-gold/30">
              <Play className="w-4 h-4 mr-1" /> Forge
            </Button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 text-[11px]">
          <div className="rounded border border-border/40 bg-muted/10 p-2">
            <div className="text-muted-foreground">Ø Versuche</div>
            <div className="font-mono text-crypto-gold">{difficulty.toLocaleString('de-DE', { maximumFractionDigits: 0 })}</div>
          </div>
          <div className="rounded border border-border/40 bg-muted/10 p-2">
            <div className="text-muted-foreground">Getestet</div>
            <div className="font-mono">{tries.toLocaleString('de-DE')}</div>
          </div>
          <div className="rounded border border-border/40 bg-muted/10 p-2">
            <div className="text-muted-foreground">Keys/s</div>
            <div className="font-mono">{rate.toFixed(0)}</div>
          </div>
        </div>

        {hit && (
          <div className="rounded-lg border border-crypto-green/40 bg-crypto-green/10 p-3 space-y-1">
            <Badge className="bg-crypto-green/20 text-crypto-green border-crypto-green/40">TREFFER</Badge>
            <div className="font-mono text-[10px] break-all text-crypto-green">{hit.address}</div>
            <div className="font-mono text-[10px] break-all text-muted-foreground">priv: {hit.key}</div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
