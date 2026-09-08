import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { PenTool } from 'lucide-react';
import * as secp from '@noble/secp256k1';
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { bytesToHex, hexToBytes } from '@/lib/crypto-utils';
import { toast } from 'sonner';

if (!secp.hashes.sha256) {
  secp.hashes.sha256 = sha256;
  secp.hashes.hmacSha256 = (k: Uint8Array, ...m: Uint8Array[]) => hmac(sha256, k, secp.etc.concatBytes(...m));
}

export function SignatureLab() {
  const [msg, setMsg] = useState('PROJECT OMEGA');
  const [priv, setPriv] = useState('0000000000000000000000000000000000000000000000000000000000000001');
  const [sig, setSig] = useState<{ hex: string; r: string; s: string; lowS: boolean; pub: string } | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);

  const doSign = () => {
    try {
      const key = hexToBytes(priv.replace(/[^0-9a-fA-F]/g, '').padStart(64, '0'));
      const hash = sha256(new TextEncoder().encode(msg));
      const s64 = secp.sign(hash, key) as Uint8Array;
      const hex = bytesToHex(s64);
      const sVal = BigInt('0x' + hex.slice(64));
      const half = BigInt('0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0');
      setSig({
        hex,
        r: hex.slice(0, 64),
        s: hex.slice(64),
        lowS: sVal <= half,
        pub: bytesToHex(secp.getPublicKey(key, true)),
      });
      setVerified(null);
    } catch {
      toast.error('Signieren fehlgeschlagen — Schlüssel prüfen');
    }
  };

  const doVerify = () => {
    if (!sig) return;
    try {
      const hash = sha256(new TextEncoder().encode(msg));
      setVerified(secp.verify(hexToBytes(sig.hex), hash, hexToBytes(sig.pub)));
    } catch {
      setVerified(false);
    }
  };

  return (
    <Card className="border-crypto-gold/30 bg-card/60 backdrop-blur">
      <CardHeader className="pb-3">
        <CardTitle className="font-display text-crypto-gold flex items-center gap-2 text-base">
          <PenTool className="w-4 h-4" /> ECDSA-Signatur-Labor
        </CardTitle>
        <p className="text-[11px] text-muted-foreground">
          Deterministisch signieren (RFC 6979), verifizieren und Low-S-Malleability prüfen.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input value={msg} onChange={(e) => setMsg(e.target.value)} className="text-xs" placeholder="Nachricht" />
        <Input value={priv} onChange={(e) => setPriv(e.target.value)} className="font-mono text-[10px]" />
        <div className="flex gap-2">
          <Button onClick={doSign} className="flex-1 bg-crypto-gold/20 text-crypto-gold border border-crypto-gold/40 hover:bg-crypto-gold/30">Signieren</Button>
          <Button onClick={doVerify} variant="outline" className="flex-1" disabled={!sig}>Verifizieren</Button>
        </div>
        {sig && (
          <div className="space-y-2 text-[10px] font-mono">
            <div className="rounded border border-border/40 bg-muted/10 p-2">
              <div className="text-[9px] uppercase text-muted-foreground">r</div>
              <div className="break-all text-crypto-gold">{sig.r}</div>
              <div className="text-[9px] uppercase text-muted-foreground mt-1">s</div>
              <div className="break-all text-crypto-gold">{sig.s}</div>
            </div>
            <div className="flex gap-2 flex-wrap">
              <Badge className={sig.lowS ? 'bg-crypto-green/20 text-crypto-green border-crypto-green/40' : 'bg-destructive/20'}>
                {sig.lowS ? 'Low-S ✓ (BIP62-konform)' : 'High-S ✗ malleable'}
              </Badge>
              {verified !== null && (
                <Badge className={verified ? 'bg-crypto-green/20 text-crypto-green border-crypto-green/40' : 'bg-destructive/20'}>
                  {verified ? 'Signatur gültig' : 'Signatur ungültig'}
                </Badge>
              )}
            </div>
            <div className="text-[9px] text-muted-foreground break-all">pub: {sig.pub}</div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
