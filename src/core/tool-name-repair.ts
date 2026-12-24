import { NoSuchToolError } from 'ai';

/**
 * Resolve a tool name emitted by a model to a locally registered tool.
 *
 * Some gateways and models namespace function calls (`api:save_entity`,
 * `default_api:write_document`, `functions.write_document`) or pad the name
 * with whitespace, while this app registers bare names. Only an unambiguous
 * match against the tools actually offered in this request is accepted; an
 * unknown tool still fails loudly.
 * @param emittedName - tool name exactly as returned by the model.
 * @param availableNames - names of the tools registered for this request.
 * @returns the registered name, or null when no offered tool matches.
 */
export function resolveAvailableToolName(
  emittedName: string,
  availableNames: Iterable<string>,
): string | null {
  const available = availableNames instanceof Set ? availableNames : new Set(availableNames);
  const trimmed = emittedName.trim();
  if (available.has(trimmed)) return trimmed;
  const separatorIndex = Math.max(trimmed.lastIndexOf(':'), trimmed.lastIndexOf('.'));
  if (separatorIndex <= 0 || separatorIndex >= trimmed.length - 1) return null;
  const bareName = trimmed.slice(separatorIndex + 1).trim();
  if (bareName === '') return null;
  return available.has(bareName) ? bareName : null;
}

/**
 * Repair the tool name of a model-issued call when a gateway/model namespaced
 * it and the bare suffix names a tool offered in this request. Input and other
 * fields are preserved; any other error or unknown name returns null so the
 * SDK reports it as before.
 * @param toolCall - the streamed tool call to repair.
 * @param availableNames - names of the tools registered for this request.
 * @param error - the parse error supplied by the SDK's repair hook.
 * @returns the repaired tool call, or null to keep the original error.
 */
export function repairNamespacedToolCall<T extends { readonly toolName: string }>(
  toolCall: T,
  availableNames: Iterable<string>,
  error: unknown,
): T | null {
  if (!NoSuchToolError.isInstance(error)) return null;
  const toolName = resolveAvailableToolName(toolCall.toolName, availableNames);
  return toolName === null ? null : { ...toolCall, toolName };
}
