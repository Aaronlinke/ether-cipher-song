# Architecture

- Use `OmegaChat` as the primary surface; retain existing modules behind lazy on-demand dialogs so unused engines do not execute on page load.
- Keep agent prompts and model calls in the Cloud function; execute the allowlisted local tools through `omega-tools` and return actual results, never claimed execution.
- Preserve native Responses output items and function results in conversational history so multi-step tool calls retain their context.