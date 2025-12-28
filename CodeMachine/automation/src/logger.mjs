// Logger utilities for terminal output (emoji labels + ANSI colors) + lightweight syntax highlighting
// All behavior is configured at runtime via configureLogger(); no environment variables are read here.

let LOGGER_OPTIONS = {
  useEmojis: false,
  useColor: process.stdout.isTTY,
  syntaxOn: true,
  noTruncate: false,
};

export function configureLogger(opts = {}) {
  LOGGER_OPTIONS = { ...LOGGER_OPTIONS, ...opts, useEmojis: false };
}

const color = (s, code) => (LOGGER_OPTIONS.useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = (s) => color(s, "1");
const dim = (s) => color(s, "2");
const red = (s) => color(s, "31");
const green = (s) => color(s, "32");
const yellow = (s) => color(s, "33");
const blue = (s) => color(s, "34");
const magenta = (s) => color(s, "35");
const cyan = (s) => color(s, "36");
const gray = (s) => color(s, "90");

function humanReadableType(type) {
  const map = {
    agent_message: "agent",
    reasoning: "reasoning",
    command_execution: "command",
    file_change: "file_change",
    mcp_tool_call: "mcp",
    web_search: "web_search",
    todo_list: "todo",
    error: "error",
    "turn.completed": "turn.completed",
    "turn.failed": "turn.failed",
    "thread.started": "thread.started",
    "iteration.start": "iteration.start",
    "iteration.completed": "iteration.completed",
    "stream.error": "stream.error",
    fatal: "fatal",
    watchdog: "watchdog",
  };
  return map[type] ?? String(type ?? "event");
}

function labelForType(type) {
  const labelToken = `[${humanReadableType(type)}]`;
  switch (type) {
    case "agent_message":
      return bold(green(labelToken));
    case "reasoning":
      return magenta(labelToken);
    case "command_execution":
      return cyan(labelToken);
    case "file_change":
      return yellow(labelToken);
    case "mcp_tool_call":
      return blue(labelToken);
    case "web_search":
      return cyan(labelToken);
    case "todo_list":
      return green(labelToken);
    case "error":
      return red(labelToken);
    case "turn.completed":
    case "iteration.completed":
      return gray(labelToken);
    case "iteration.start":
      return bold(cyan(labelToken));
    case "turn.failed":
    case "stream.error":
    case "fatal":
      return bold(red(labelToken));
    case "watchdog":
      return yellow(labelToken);
    default:
      // For unknown types, show a readable label
      return gray(labelToken);
  }
}

const ellipsis = "…";
const truncateTo = (s, max) =>
  s && s.length > max ? s.slice(0, Math.max(0, max - 1)) + ellipsis : s;

// --- Lightweight syntax highlighting for shell-like commands ---

function splitByQuotes(input) {
  // Split into segments preserving quoted chunks ('...' or "...")
  const parts = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let j = i + 1;
      while (j < input.length) {
        if (input[j] === "\\" && j + 1 < input.length) {
          j += 2;
          continue;
        }
        if (input[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      parts.push(input.slice(i, j));
      i = j;
    } else {
      // plain segment until next quote
      let j = i;
      while (j < input.length && input[j] !== "'" && input[j] !== '"') j++;
      parts.push(input.slice(i, j));
      i = j;
    }
  }
  return parts;
}

function highlightQuoted(seg) {
  return dim(green(seg));
}

function highlightPlain(seg, state) {
  let out = seg;

  // Program at line start (first token)
  if (!state.programColored) {
    out = out.replace(/^\s*([^\s"'\\]+)/, (m, prog) => {
      state.programColored = true;
      return m.replace(prog, bold(cyan(prog)));
    });
  }

  // Heredoc markers: <<'PY', <<EOF
  out = out.replace(/<<\s*(['"]?)([A-Za-z0-9_]+)\1/g, (_m, q, name) => {
    const marker = q ? `${q}${name}${q}` : name;
    return gray("<<") + magenta(marker);
  });

  // Flags: --long or -x
  out = out.replace(/(^|\s)(--[\w-]+|\-[\w-]+)/g, (all, pre, flag) => pre + yellow(flag));

  // Paths with slashes
  out = out.replace(/(\b[\w.-]+(?:\/[\w.@%+~#=,:-]+)+\b)/g, (m) => blue(m));

  // Common file extensions
  out = out.replace(
    /(\b[\w./-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|md|json|yml|yaml|sh|toml|ini)\b)/g,
    (m) => blue(m)
  );

  // Numbers
  out = out.replace(/\b\d+\b/g, (m) => magenta(m));

  return out;
}

function colorizeShell(command) {
  if (!LOGGER_OPTIONS.syntaxOn || !LOGGER_OPTIONS.useColor) {
    // Fallback to the old dim command
    return dim(command);
  }
  const parts = splitByQuotes(command);
  const state = { programColored: false };
  let out = "";
  for (const seg of parts) {
    if (!seg) continue;
    if (seg[0] === "'" || seg[0] === '"') {
      out += highlightQuoted(seg);
    } else {
      out += highlightPlain(seg, state);
    }
  }
  return out;
}

// Highlight backticked inline code in text (heuristic)
function colorizeInlineCodeInText(text) {
  if (!LOGGER_OPTIONS.syntaxOn || !LOGGER_OPTIONS.useColor) return text;
  return text.replace(/`([^`]+)`/g, (_m, code) => {
    // Keep it simple: just make code green dim; do not expand to multi-color to stay compact
    return dim(green("`" + code + "`"));
  });
}

// --- Main pretty printer ---

function printCompact({ type, command, text, iter, step }) {
  const cols = Math.max(60, Math.min(process.stdout.columns || 120, 240));
  const label = labelForType(type);

  const now =
    LOGGER_OPTIONS.fixedTimestampProvider?.() ?? new Date();
  const timestamp = new Date(now)
    .toISOString()
    .replace(/\.\d{3}Z$/, "");
  const header = gray(`[${timestamp}]`);
  const position = iter != null && step != null ? gray(`[${iter}:${step}]`) : undefined;

  const parts = position ? [position, header, label] : [header, label];

  // Render command (colorize shell)
  if (command) {
    const cmd = colorizeShell(command);
    parts.push(cmd);
  }

  // Allocate remaining width to text and colorize inline backticks
  if (typeof text === "string") {
    if (LOGGER_OPTIONS.noTruncate || type === "reasoning" || type === "agent_message") {
      // Preserve newlines and do not truncate; let the terminal wrap naturally
      const coloredText = colorizeInlineCodeInText(text);
      parts.push("— " + coloredText);
    } else {
      // Compact single-line with truncation
      // Compute preferred width based on current prefix (approx; counts ANSI too, acceptable)
      const prefixLen = parts.join(" ").length + 3; // +3 for " —"
      const preferred = Math.max(40, cols - prefixLen);

      const trimmed = truncateTo(text.replace(/\s+/g, " ").trim(), preferred);
      const coloredText = colorizeInlineCodeInText(trimmed);
      parts.push("— " + coloredText);
    }
  }

  console.log(parts.join(" "));
}

export { printCompact, labelForType };
