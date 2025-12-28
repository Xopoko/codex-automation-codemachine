// Centralized logging visibility configuration
// No environment variables here; all behavior is controlled via CLI flags provided to the runner.

// Stream-level event types (event.type)
export const VISIBLE_EVENT_TYPES = [
  // Thread/turn lifecycle
  "thread.started",
  "turn.started",
  "item.started",
  "item.completed",
  "turn.completed",
  "turn.failed",

  // Runner iterations
  "iteration.start",
  "iteration.completed",

  // Stream errors
  "stream.error",

  // Other SDK events (will render as gray if unknown)
  // "event",
];

// Item-level types inside item.completed (item.type)
export const VISIBLE_ITEM_TYPES = [
  // Human-readable core
  "reasoning",          // 💬 model chain-of-thought / reasoning summaries (already compacted)
  "agent_message",      // 🗒️ agent messages, final or intermediate
  "command_execution",  // 🔨 command executions
  "file_change",        // 📝 file changes
  "mcp_tool_call",      // 🧩 MCP tool calls
  "web_search",         // 🔎 web search actions
  "todo_list",          // ✅ TODO lists emitted by the agent
  "error",              // ⚠️ text errors inside item payload (not stream errors),
  // Add additional known item types above as needed.
];

// Helper to parse comma-separated values into an array (used by CLI arg parsing)
export function parseCsv(value) {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
