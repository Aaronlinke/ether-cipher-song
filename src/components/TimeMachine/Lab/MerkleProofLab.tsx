import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { GitBranch } from 'lucide-react';
import { merkleTree, sha256d } from '@/lib/lab-utils';
import { bytesToHex } from '@/lib/crypto-utils';

export function MerkleProofLab() {
  const [input, setInput] = useState('tx-alpha\ntx-beta\ntx-gamma\ntx-delta\ntx-epsilon');
  const [levels, setLevels] = useState<string[][]>([]);
  const [proof, setProof] = useState<{ leaf: string; path: { side: string; hash: string }[]; valid: boolean } | null>(null);

  const build = async () => {
    const items = input.split('\n').map((s) => s.trim()).filter(Boolean);
    const enc = new TextEncoder();
    const leaves = await Promise.all(items.map((t) => sha256d(enc.encode(t))));
    const tree = await merkleTree(leaves);
    setLevels(tree.map((lv) => lv.map(bytesToHex)));

    // Proof für Blatt 0
    let idx = 0;
    const path: { side: string; hash: string }[] = [];
    for (let l = 0; l < tree.length - 1; l++) {
      const sib = idx % 2 === 0 ? Math.min(idx + 1, tree[l].length - 1) : idx - 1;
      path.push({ side: idx % 2 === 0 ? 'rechts' : 'links', hash: bytesToHex(tree[l][sib]) });
      idx = Math.floor(idx / 2);
    }
    // Proof verifizieren
    let cur = leaves[0];
    let i = 0;
    for (let l = 0; l < tree.length - 1; l++) {
      const sibBytes = tree[l][i % 2 === 0 ? Math.min(i + 1, tree[l].length - 1) : i - 1];
      const [a, b] = i % 2 === 0 ? [cur, sibBytes] : [sibBytes, cur];
      const buf = new Uint8Array(64);
      buf.set(a, 0); buf.set(b, 32);
      cur = await sha256d(buf);
      i = Math.floor(i / 2);
    }
    setProof({
      leaf: items[0] ?? '',
      path,
      valid: bytesToHex(cur) === bytesToHex(tree[tree.length - 1][0]),
    });
  };

  return (
    <Card className="border-crypto-purple/30 bg-card/60 backdrop-blur">
      <CardHeader className="pb-3">
        <CardTitle className="font-display text-crypto-purple flex items-center gap-2 text-base">
          <GitBranch className="w-4 h-4" /> Merkle-Proof-Labor
        </CardTitle>
        <p className="text-[11px] text-muted-foreground">
          Bitcoin-Merkle-Baum (SHA-256d, Duplikat bei ungerader Zahl) inklusive Inklusionsbeweis für Blatt 1.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <Textarea value={input} onChange={(e) => setInput(e.target.value)} rows={5} className="font-mono text-[10px]" />
        <Button onClick={build} className="w-full bg-crypto-purple/20 text-crypto-purple border border-crypto-purple/40 hover:bg-crypto-purple/30">
          Baum bauen
        </Button>
        {levels.length > 0 && (
          <div className="space-y-2">
            <div className="rounded border border-crypto-gold/40 bg-crypto-gold/5 p-2">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Merkle-Root</div>
              <div className="font-mono text-[10px] break-all text-crypto-gold">{levels[levels.length - 1][0]}</div>
            </div>
            <div className="max-h-40 overflow-auto space-y-1">
              {levels.map((lv, i) => (
                <div key={i} className="text-[9px] font-mono text-muted-foreground">
                  <span className="text-crypto-purple">L{i}</span> ({lv.length}) {lv.map((h) => h.slice(0, 10)).join(' · ')}
                </div>
              ))}
            </div>
            {proof && (
              <div className="rounded border border-border/40 bg-muted/10 p-2 space-y-1">
                <div className="flex items-center gap-2">
                  <Badge className={proof.valid ? 'bg-crypto-green/20 text-crypto-green border-crypto-green/40' : ''}>
                    {proof.valid ? 'Proof gültig' : 'Proof ungültig'}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground">Blatt: {proof.leaf}</span>
                </div>
                {proof.path.map((p, i) => (
                  <div key={i} className="font-mono text-[9px] text-muted-foreground break-all">
                    {i}. Geschwister {p.side}: {p.hash.slice(0, 32)}…
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
