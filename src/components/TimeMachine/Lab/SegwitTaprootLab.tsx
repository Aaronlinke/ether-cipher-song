import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Layers } from 'lucide-react';
import { privateKeyToPublicKey, privateKeyToAddress, hexToBytes, hash160, bytesToHex, base58Encode } from '@/lib/crypto-utils';
import { segwitAddress } from '@/lib/lab-utils';
import { toast } from 'sonner';

interface Result {
  p2pkh: string;
  p2sh: string;
  p2wpkh: string;
  p2tr: string;
  pub: string;
}

export function SegwitTaprootLab() {
  const [key, setKey] = useState('0000000000000000000000000000000000000000000000000000000000000001');
  const [res, setRes] = useState<Result | null>(null);

  const derive = async () => {
    try {
      const clean = key.replace(/[^0-9a-fA-F]/g, '').padStart(64, '0');
      const pub = privateKeyToPublicKey(clean, true);
      const pubBytes = hexToBytes(pub);
      const h160 = await hash160(pubBytes);

      // P2WPKH (bech32, v0)
      const p2wpkh = segwitAddress(h160, 0);
      // P2TR (bech32m, v1) — key-path: x-only Pubkey (ohne Tweak-Script-Tree)
      const xonly = pubBytes.slice(1);
      const p2tr = segwitAddress(xonly, 1);
      // P2SH-P2WPKH: redeem script 0014<h160>
      const redeem = new Uint8Array(22);
      redeem[0] = 0x00; redeem[1] = 0x14; redeem.set(h160, 2);
      const scriptHash = await hash160(redeem);
      const p2shPayload = new Uint8Array(21);
      p2shPayload[0] = 0x05; p2shPayload.set(scriptHash, 1);
      const chk = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(await crypto.subtle.digest('SHA-256', p2shPayload as BufferSource)) as BufferSource));
      const full = new Uint8Array(25);
      full.set(p2shPayload, 0); full.set(chk.slice(0, 4), 21);

      setRes({
        p2pkh: await privateKeyToAddress(clean, true),
        p2sh: base58Encode(full),
        p2wpkh,
        p2tr,
        pub,
      });
    } catch (e) {
      toast.error('Ungültiger Schlüssel');
    }
  };

  return (
    <Card className="border-crypto-purple/30 bg-card/60 backdrop-blur">
      <CardHeader className="pb-3">
        <CardTitle className="font-display text-crypto-purple flex items-center gap-2 text-base">
          <Layers className="w-4 h-4" /> SegWit- & Taproot-Labor
        </CardTitle>
        <p className="text-[11px] text-muted-foreground">
          Ein Schlüssel — vier Adressformate: Legacy, Nested-SegWit, Bech32 (BIP173), Taproot (BIP350).
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-2">
          <Input value={key} onChange={(e) => setKey(e.target.value)} className="font-mono text-[10px]" />
          <Button onClick={derive} className="bg-crypto-purple/20 text-crypto-purple border border-crypto-purple/40 hover:bg-crypto-purple/30">
            Ableiten
          </Button>
        </div>
        {res && (
          <div className="space-y-2 text-[10px] font-mono">
            {[
              ['P2PKH (1…)', res.p2pkh],
              ['P2SH-P2WPKH (3…)', res.p2sh],
              ['P2WPKH (bc1q…)', res.p2wpkh],
              ['P2TR (bc1p…)', res.p2tr],
              ['Public Key', res.pub],
            ].map(([l, v]) => (
              <div key={l} className="rounded border border-border/40 bg-muted/10 p-2">
                <div className="text-muted-foreground text-[9px] uppercase tracking-wider">{l}</div>
                <div className="break-all text-crypto-gold">{v}</div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
