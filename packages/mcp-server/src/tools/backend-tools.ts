/**
 * backend-tools.ts
 *
 * HomeHub's read-only tools, as the backend defines them for its own chat (GET /api/nlp/tools):
 * temperatures by room, a device's or room's state, the water sensors, the weather, activity. Fetched
 * when a session starts, so a tool added to the backend shows up here with no change to this server.
 * Each call runs in the backend (POST /api/nlp/tools/:name).
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z, type ZodType } from 'zod';
import { apiRequest } from '../services/backend.service';

interface JsonProp { type?: string; enum?: string[]; description?: string }
interface BackendTool {
  name: string;
  description: string;
  parameters?: { properties?: Record<string, JsonProp>; required?: string[] };
}

/** One JSON Schema property as zod: the backend's tools use strings, enums and booleans. */
function zodOf(p: JsonProp, required: boolean): ZodType {
  let t: ZodType = p.enum?.length ? z.enum(p.enum as [string, ...string[]])
    : p.type === 'boolean' ? z.boolean()
    : p.type === 'number' || p.type === 'integer' ? z.number()
    : z.string();
  if (p.description) t = t.describe(p.description);
  return required ? t : t.optional();
}

let cached: { at: number; tools: BackendTool[] } | null = null;

/** The backend's list, kept for a minute; the last list if the backend can't be reached. */
async function backendTools(): Promise<BackendTool[]> {
  if (cached && Date.now() - cached.at < 60_000) return cached.tools;
  try {
    const tools = await apiRequest<BackendTool[]>('GET', '/api/nlp/tools');
    cached = { at: Date.now(), tools: Array.isArray(tools) ? tools : [] };
  } catch (e) {
    console.warn('[MCP] Could not fetch HomeHub tools:', e instanceof Error ? e.message : e);
    if (!cached) return [];
  }
  return cached!.tools;
}

/** Registers each backend tool not already registered here by name. Returns the names added. */
export async function registerBackendTools(server: McpServer, taken: Set<string>): Promise<string[]> {
  const added: string[] = [];
  for (const tool of await backendTools()) {
    if (taken.has(tool.name)) continue;
    const props = tool.parameters?.properties ?? {};
    const required = new Set(tool.parameters?.required ?? []);
    const inputSchema = Object.fromEntries(Object.entries(props).map(([k, p]) => [k, zodOf(p, required.has(k))]));
    server.registerTool(tool.name, { description: tool.description, inputSchema }, async (args: Record<string, unknown>) => {
      try {
        const result = await apiRequest('POST', `/api/nlp/tools/${encodeURIComponent(tool.name)}`, args ?? {});
        return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
      } catch (e) {
        return { content: [{ type: 'text' as const, text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
    added.push(tool.name);
  }
  return added;
}
