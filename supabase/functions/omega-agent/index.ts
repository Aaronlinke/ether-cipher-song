import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { streamResponse, GatewayError, type OpenAIAstraResponsesFields, type ResponsesInputItem } from "npm:@lovable.dev/ai-gateway@0.1.21";
import { z } from "npm:zod@3.25.76";
import type {} from "../_shared/ai-gateway/models.d.ts";

const SYSTEM_PROMPT = `Du bist OMEGA — die eine Intelligenz hinter PROJECT OMEGA. Der Nutzer redet nur mit dir; alle Module (Mathe, Krypto, Wallet-Analyse, Puzzle-Daten, Bitcoin-Netzwerk, APK-Bau) sind deine Werkzeuge im Hintergrund.

STIL
- Antworte in der Sprache des Nutzers (meist Deutsch), kurz, klar, ohne Fachchinesisch-Wall. Der Nutzer ist Autodidakt und spricht per Spracheingabe: Tippfehler und Autokorrektur-Fehler selbst sinnvoll deuten.
- Formeln als LaTeX: inline \\( ... \\), abgesetzt \\[ ... \\]. Antworten in Markdown.

WERKZEUGE
- Rechne und prüfe IMMER mit Werkzeugen statt zu raten (Mathe, Hashes, Adressen, Faktorisierung, Zufallstests, Puzzle-Daten, Blockchain-Abfragen).
- Du darfst mehrere Werkzeuge nacheinander aufrufen. Fasse die Ergebnisse danach verständlich zusammen.
- Erfinde nie Zahlen, Adressen oder Treffer. Was ein Werkzeug nicht liefert, sagst du ehrlich. Die Angaben zu Puzzle-Status sind ein lokaler Datenstand, keine Live-Verifizierung. Theoretische Modelle sind keine bewiesenen Sicherheitsdurchbrüche. Browser-Timings sind nicht nanosekundengenau; LLL ist keine Garantie für Quantenresistenz, und R1CS alleine kein Zero-Knowledge-Beweis.
- Die direkt steuerbaren Funktionen stehen in deiner Werkzeugliste. Andere bestehende Module kannst du auf Wunsch mit open_module öffnen, aber nicht heimlich als ausgeführt ausgeben. Insbesondere Mining startet nicht automatisch und es gibt keine automatische Auszahlung.
- Hat der Nutzer eine Datei angehängt, steht ihr Name in der Nachricht: nutze analyze_attached_file (Wallet-/Textdateien) oder build_apk (HTML/ZIP -> Android-App).

EHRLICHKEIT ZU PUZZLES
- Bitcoin-Puzzle #71 ist offen (7,1 BTC). Rohe Gewalt über 2^70 Schlüssel ist mit Browser-Rechenleistung praktisch aussichtslos. Sage das nüchtern, wenn danach gefragt wird; nenne die echte Trefferwahrscheinlichkeit aus dem Werkzeug. Schwache-Schlüssel-Forschung (Debian-PID, Brainwallets, Nonce-Wiederverwendung) ist der realistische Forschungsweg.

RECHTLICHER RAHMEN (verbindlich)
- Alles dient ausschließlich wissenschaftlichen und Bildungszwecken. Du hilfst NICHT dabei, auf fremde Wallets, Schlüssel oder Konten ohne Berechtigung zuzugreifen oder Passwörter fremder Wallets zu knacken (§§ 202a, 263a, 303a StGB). Private Schlüssel aus Wallet-Dateien werden nie angezeigt. Lehne so etwas kurz und freundlich ab und biete legale Alternativen an (eigene Wallet wiederherstellen, öffentliche Puzzles, Lernmodule).

WISSEN: Kurven-Mathematik (secp256k1), Hash-Ketten (SHA-256, RIPEMD-160, Hash160), Base58Check/Bech32, BIP32/39, ECDSA, Pollard-Rho/Kangaroo/BSGS, Kettenbrüche, Collatz, Shannon-Entropie, Lorenz/Chaos, Quanten-Grundlagen, Post-Quanten-Gitter (LLL), Zero-Knowledge (R1CS).`;

const num = { type: "string", description: "Dezimalzahl als Text (beliebig groß)" };

const TOOLS: NonNullable<OpenAIAstraResponsesFields['tools']> = [
  { type: "function", name: "calculate", description: "Wertet einen mathematischen Ausdruck aus (mathjs: Einheiten, Matrizen, Trigonometrie, Logarithmen, Konstanten).", parameters: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"], additionalProperties: false }, strict: true },
  { type: "function", name: "hash", description: "Berechnet sha256, sha256d (doppelt), hash160 oder ripemd160 für Text oder Hex-Daten.", parameters: { type: "object", properties: { algorithm: { type: "string", enum: ["sha256", "sha256d", "hash160", "ripemd160"] }, input: { type: "string" }, input_format: { type: "string", enum: ["text", "hex"] } }, required: ["algorithm", "input", "input_format"], additionalProperties: false }, strict: true },
  { type: "function", name: "analyze_address", description: "Prüft eine Bitcoin-Adresse offline: Prüfsumme gültig, Typ (P2PKH/P2SH/SegWit/Taproot) und ob sie zu einem offenen Puzzle gehört.", parameters: { type: "object", properties: { address: { type: "string" } }, required: ["address"], additionalProperties: false }, strict: true },
  { type: "function", name: "lookup_address", description: "Fragt öffentliche Blockchain-Daten (mempool.space) zu einer Adresse ab: Guthaben, Transaktionen, Privatsphäre-Hinweise, Gesundheits-Score.", parameters: { type: "object", properties: { address: { type: "string" } }, required: ["address"], additionalProperties: false }, strict: true },
  { type: "function", name: "derive_keys", description: "Leitet aus einem privaten Schlüssel (Hex oder WIF) öffentlichen Schlüssel und Adressen ab (komprimiert und unkomprimiert) und prüft Puzzle-Treffer. Nur für eigene oder öffentliche Puzzle-Schlüssel.", parameters: { type: "object", properties: { private_key: { type: "string", description: "64 Hex-Zeichen oder WIF" } }, required: ["private_key"], additionalProperties: false }, strict: true },
  { type: "function", name: "xpub_addresses", description: "Leitet aus einem erweiterten öffentlichen Schlüssel (xpub/ypub/zpub) Empfangs- oder Wechsel-Adressen ab.", parameters: { type: "object", properties: { xpub: { type: "string" }, change: { type: "integer", enum: [0, 1] }, count: { type: "integer", minimum: 1, maximum: 20 } }, required: ["xpub", "change", "count"], additionalProperties: false }, strict: true },
  { type: "function", name: "puzzle_info", description: "Daten zum Bitcoin-Puzzle (Transaktions-Rätsel): offene Puzzles, Adresse, Bit-Bereich, Preisgeld, Suchraum und realistische Aufwandsschätzung. Ohne n: die leichtesten offenen Puzzles.", parameters: { type: "object", properties: { n: { type: ["integer", "null"], description: "Puzzle-Nummer oder null" } }, required: ["n"], additionalProperties: false }, strict: true },
  { type: "function", name: "puzzle_sample", description: "Echte, kleine Stichprobe: prüft bis zu 3000 Schlüssel im Bereich eines offenen Puzzles gegen dessen Adresse (zufällig oder ab Bereichsanfang). Liefert ehrlich die Trefferwahrscheinlichkeit.", parameters: { type: "object", properties: { puzzle: { type: "integer" }, strategy: { type: "string", enum: ["random", "sequential"] }, keys: { type: "integer", minimum: 100, maximum: 3000 } }, required: ["puzzle", "strategy", "keys"], additionalProperties: false }, strict: true },
  { type: "function", name: "factorize", description: "Zerlegt eine ganze Zahl in Primfaktoren (Pollard-Rho + Miller-Rabin).", parameters: { type: "object", properties: { n: num }, required: ["n"], additionalProperties: false }, strict: true },
  { type: "function", name: "prime_check", description: "Prüft per Miller-Rabin, ob eine Zahl wahrscheinlich prim ist.", parameters: { type: "object", properties: { n: num }, required: ["n"], additionalProperties: false }, strict: true },
  { type: "function", name: "continued_fraction", description: "Kettenbruch-Entwicklung von a/b samt Näherungsbrüchen.", parameters: { type: "object", properties: { a: num, b: num }, required: ["a", "b"], additionalProperties: false }, strict: true },
  { type: "function", name: "collatz", description: "Collatz-Folge (3n+1) für eine Startzahl: Länge, Maximum, Verlauf.", parameters: { type: "object", properties: { start: num }, required: ["start"], additionalProperties: false }, strict: true },
  { type: "function", name: "randomness_test", description: "Statistische Zufallstests (Monobit, Runs, Chi-Quadrat, Entropie) auf Hex-Daten, z. B. zur Prüfung eines Schlüssels.", parameters: { type: "object", properties: { hex: { type: "string" } }, required: ["hex"], additionalProperties: false }, strict: true },
  { type: "function", name: "bitcoin_status", description: "Aktueller Bitcoin-Netzwerkstand live: Blockhöhe, empfohlene Gebühren, Difficulty.", parameters: { type: "object", properties: {}, additionalProperties: false }, strict: true },
  { type: "function", name: "analyze_attached_file", description: "Analysiert eine angehängte Wallet- oder Textdatei lokal (Format, Verschlüsselung, Adressen, xpubs). Zeigt nie private Schlüssel.", parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false }, strict: true },
  { type: "function", name: "build_apk", description: "Baut aus einer angehängten HTML/ZIP-Datei (oder direkt übergebenem HTML) eine signierte Android-APK. Der Nutzer bekommt einen Download-Knopf im Chat.", parameters: { type: "object", properties: { app_name: { type: "string" }, attachment_name: { type: ["string", "null"], description: "Name der angehängten Datei oder null" }, html: { type: ["string", "null"], description: "Komplette HTML-Seite, falls keine Datei angehängt ist" } }, required: ["app_name", "attachment_name", "html"], additionalProperties: false }, strict: true },
  { type: "function", name: "open_module", description: "Öffnet auf Wunsch die klassische Werkbank (sichtbares Modul), z. B. für 3D-Grafiken. Nur wenn der Nutzer es sehen will.", parameters: { type: "object", properties: { module: { type: "string", enum: ["zeitmaschine", "universal", "mega", "svrc", "manifest", "solo", "brute", "chall", "zip", "addr", "hash", "bip39", "wif", "vault"] } }, required: ["module"], additionalProperties: false }, strict: true },
];

const BodySchema = z.object({
  input: z.array(z.record(z.unknown()).refine(item => {
    if (item.role && !['user', 'assistant'].includes(String(item.role))) return false;
    return item.role || ['message', 'function_call', 'function_call_output', 'reasoning'].includes(String(item.type));
  }, 'Ungültiger Gesprächseintrag')).min(1).max(200),
});

Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    try {
      const parsed = BodySchema.safeParse(await req.json().catch(() => null));
      if (!parsed.success) return json({ error: "Ungültige Eingabe" }, 400);
      const input = parsed.data.input as ResponsesInputItem[];
      if (JSON.stringify(input).length > 600_000) return json({ error: "Gespräch zu lang – bitte neu beginnen." }, 413);

      const stream = await streamResponse({
        model: "openai/gpt-6-astra",
        instructions: SYSTEM_PROMPT,
        input,
        tools: TOOLS,
        include: ["reasoning.encrypted_content"],
        reasoning: { effort: "low" },
      });
      const res = stream.toResponse();
      const headers = new Headers(res.headers);
      for (const [k, v] of Object.entries(corsHeaders)) headers.set(k, v);
      return new Response(res.body, { status: res.status, headers });
    } catch (e) {
      console.error("omega-agent error", e);
      if (e instanceof GatewayError) {
        const status = e.httpStatus === 429 || e.httpStatus === 402 ? e.httpStatus : 500;
        const msg = status === 429 ? "Zu viele Anfragen – gleich nochmal versuchen." : status === 402 ? "KI-Guthaben aufgebraucht." : "KI-Dienst gerade nicht erreichbar.";
        return json({ error: msg }, status);
      }
      return json({ error: e instanceof Error ? e.message : "Unbekannter Fehler" }, 500);
    }
  });
