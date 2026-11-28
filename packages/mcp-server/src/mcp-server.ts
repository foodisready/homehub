/**
 * mcp-server.ts
 *
 * Factory that creates and configures the HomeHub MCP server instance.
 */

import { IncomingHttpHeaders } from 'http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerHomeHubTools } from './tools/homehub-tools';
import { registerBackendTools } from './tools/backend-tools';

const OWN_TOOLS = new Set(['list_devices', 'get_all_states', 'set_power_state', 'get_energy_metrics', 'create_schedule', 'delete_schedule', 'list_schedules', 'get_sunrise_sunset']);

/**
 * Creates a new McpServer with all HomeHub tools registered: its own, and the backend's read-only ones.
 *
 * @param initialHeaders - HTTP headers from the initializing request (reserved for future per-session auth)
 */
export async function createMcpServer(_initialHeaders: IncomingHttpHeaders): Promise<McpServer> {
  const server = new McpServer(
    { name: 'homehub', version: '1.0.0' },
    {
      capabilities: {
        tools:     { listChanged: true },
        resources: { listChanged: false },
        prompts:   { listChanged: false },
      },
      instructions: `You are connected to HomeHub — a local smart home controller for TP-Link Kasa smart plugs.

AVAILABLE TOOLS:
- list_devices       — show all plugs with live state and wattage
- get_all_states     — quick snapshot of all device states
- set_power_state    — turn a specific plug on or off
- get_energy_metrics — live power draw for energy-monitoring plugs (HS110/KP115)
- create_schedule    — automate a plug at a fixed time (cron) or solar event (sunrise/sunset/etc.)
- delete_schedule    — remove a schedule by ID
- list_schedules     — list all automation schedules
- get_sunrise_sunset — solar event times for today or a given date
- get_thermostats    — the temperature inside, room by room, and what each thermostat is set to
- get_device_state   — what a device or a room's devices are doing now (on/off, garage door, camera, vacuum)
- get_water_sensors  — whether water is running now, and any leak alert
- get_weather        — the weather outside: now, today and tomorrow
- get_activity       — what was switched, when and by what
(The last five come from HomeHub itself and only read.)

GUIDELINES:
- For the temperature inside or in a room, use get_thermostats; get_weather is outside only.
- Always call list_devices before set_power_state if the exact alias is unknown.
- When creating solar schedules, call get_sunrise_sunset first to confirm the time.
- Aliases are case-insensitive but must match an existing device.
- Cron format: "minute hour day month weekday", e.g. "0 21 * * *" = 9 PM every day.`,
    },
  );

  registerHomeHubTools(server);
  await registerBackendTools(server, OWN_TOOLS);

  return server;
}
