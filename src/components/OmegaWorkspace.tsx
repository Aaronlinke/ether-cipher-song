import { lazy, Suspense } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';

// Existing modules stay available, but are loaded only when explicitly requested.
const modules = {
  zeitmaschine: lazy(() => import('./TimeMachine').then(m => ({ default: m.TimeMachine }))),
  universal: lazy(() => import('./UniversalCalculator').then(m => ({ default: m.UniversalCalculator }))),
  mega: lazy(() => import('./MegaSolver').then(m => ({ default: m.MegaSolver }))),
  svrc: lazy(() => import('./SVRCCrypto').then(m => ({ default: m.SVRCCrypto }))),
  manifest: lazy(() => import('./ManifestationEngine').then(m => ({ default: m.ManifestationEngine }))),
  solo: lazy(() => import('./SoloMiner').then(m => ({ default: m.SoloMiner }))),
  rxminer: lazy(() => import('./RandomXMiner').then(m => ({ default: m.RandomXMiner }))),
  brute: lazy(() => import('./BruteForceCalculator').then(m => ({ default: m.BruteForceCalculator }))),
  chall: lazy(() => import('./CryptoChallenges').then(m => ({ default: m.CryptoChallenges }))),
  zip: lazy(() => import('./ZipRunner').then(m => ({ default: m.ZipRunner }))),
  addr: lazy(() => import('./AddressGenerator').then(m => ({ default: m.AddressGenerator }))),
  hash: lazy(() => import('./HashVisualizer').then(m => ({ default: m.HashVisualizer }))),
  bip39: lazy(() => import('./Bip39Generator').then(m => ({ default: m.Bip39Generator }))),
  wif: lazy(() => import('./WifConverter').then(m => ({ default: m.WifConverter }))),
  vault: lazy(() => import('./HitVault').then(m => ({ default: m.HitVault }))),
};

export function OmegaWorkspace({ module, onClose }: { module: string | null; onClose: () => void }) {
  const Module = module ? modules[module as keyof typeof modules] : undefined;
  return <Dialog open={!!Module} onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-w-[96vw] w-[1200px] max-h-[90dvh] overflow-y-auto border-border/20">
      <DialogTitle>PROJECT OMEGA · Werkbank</DialogTitle>
      <DialogDescription className="sr-only">Angefordertes Werkzeug</DialogDescription>
      <Suspense fallback={<Loader2 className="h-6 w-6 animate-spin text-crypto-green mx-auto my-12" />}>
        {Module && <Module />}
      </Suspense>
    </DialogContent>
  </Dialog>;
}