/**
 * VoiceOS hooks without the SDK.
 *
 * hooks.md says hooks are "ordinary MCP tools with reserved names (voiceos_hook_*)" registered by
 * `defineHooks(server, {...})`. The SDK is in developer preview and was not on npm when this was built, and the
 * docs do not list the exact reserved names. So: if the real SDK can be imported we hand over to its defineHooks;
 * otherwise we register the names below. THE FALLBACK NAMES ARE AN INFERENCE — see DECISIONS.md (V2).
 * Hooks fail open, so a wrong name costs the context hint and nothing else.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export interface HookResult {
  decision?: 'continue' | 'block' | 'handled'; updatedText?: string; updatedArgs?: object; updatedResult?: unknown;
  additionalContext?: string; requireConfirmation?: true; responseText?: string; view?: { blocks: unknown[] }; reason?: string;
}
export interface HookHandlers {
  transcript?: (i: { transcript: string; frontmostApp?: unknown }) => Promise<HookResult | void> | HookResult | void;
  preToolUse?: (i: { toolName: string; args: Record<string, unknown> }) => Promise<HookResult | void> | HookResult | void;
  postToolUse?: (i: { toolName: string; args?: Record<string, unknown>; result?: unknown }) => Promise<HookResult | void> | HookResult | void;
  turnComplete?: (i: Record<string, unknown>) => Promise<void> | void;
}
export const FALLBACK_HOOK_TOOL: Record<keyof HookHandlers, string> = {
  transcript: 'voiceos_hook_transcript', preToolUse: 'voiceos_hook_pre_tool_use', postToolUse: 'voiceos_hook_post_tool_use', turnComplete: 'voiceos_hook_turn_complete',
};

export async function defineHooksCompat(server: McpServer, handlers: HookHandlers): Promise<'sdk' | 'fallback'> {
  try {
    const sdkName = '@voiceos/integration-sdk';
    const sdk = await import(sdkName);
    if (typeof sdk.defineHooks === 'function') { sdk.defineHooks(server, handlers); return 'sdk'; }
  } catch { /* SDK not installed: use the fallback registration */ }
  for (const key of Object.keys(handlers) as (keyof HookHandlers)[]) {
    const fn = handlers[key] as ((i: never) => unknown) | undefined;
    if (!fn) continue;
    server.registerTool(FALLBACK_HOOK_TOOL[key], { description: `VoiceOS ${key} hook (not callable by the agent).`, inputSchema: z.object({}).passthrough() }, async (input: unknown) => {
      let out: unknown = {};
      try { out = (await fn(input as never)) ?? {}; } catch (err) { console.error(`[hook:${key}]`, err); } // fail open
      return { content: [{ type: 'text' as const, text: JSON.stringify(out) }] };
    });
  }
  return 'fallback';
}
