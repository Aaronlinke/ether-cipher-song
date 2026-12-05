/** Native Responses SSE adapter; preserves all output items for subsequent tool turns. */
export type AgentItem = Record<string, unknown>;
export type FunctionCall = AgentItem & { type: 'function_call'; name: string; call_id: string; arguments: string };

export async function requestAgent(input: AgentItem[], signal: AbortSignal, onText: (delta: string) => void) {
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/omega-agent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
    body: JSON.stringify({ input }), signal,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Anfrage fehlgeschlagen (${response.status})`);
  }
  if (!response.body) throw new Error('Keine Antwort empfangen.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let completed = false;
  let output: AgentItem[] = [];
  const doneItems: AgentItem[] = [];
  const consume = (line: string) => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let event: AgentItem;
    try { event = JSON.parse(data); } catch { return; }
    if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') onText(event.delta);
    if (event.type === 'response.output_item.done' && event.item && typeof event.item === 'object') doneItems.push(event.item as AgentItem);
    if (event.type === 'response.completed') {
      const res = event.response as AgentItem;
      output = Array.isArray(res?.output) ? res.output : doneItems;
      completed = true;
    }
    if (['error', 'response.failed', 'response.incomplete'].includes(String(event.type))) {
      throw new Error('Die KI konnte die Antwort nicht abschließen. Deine Eingabe bleibt im Gespräch.');
    }
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      lines.forEach(consume);
      if (done) { if (buffer) consume(buffer); break; }
    }
  } finally { reader.releaseLock(); }
  if (!completed) throw new Error('Verbindung unterbrochen. Die Antwort wurde nicht vollständig empfangen.');
  return {
    output,
    calls: output.filter((item): item is FunctionCall => item.type === 'function_call' && typeof item.name === 'string' && typeof item.call_id === 'string' && typeof item.arguments === 'string'),
  };
}