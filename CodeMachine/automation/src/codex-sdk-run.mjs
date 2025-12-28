import { Codex } from "@openai/codex-sdk";
import { printCompact, labelForType, configureLogger } from "./logger.mjs";
import {
  VISIBLE_EVENT_TYPES,
  VISIBLE_ITEM_TYPES,
  parseCsv,
} from "./log-config.mjs";
import { loadPrompt, listPromptProfiles } from "./prompt.mjs";
import fs from "fs/promises";
import fsSync from "fs";
import os from "os";
import path from "path";

// =====================
// CONFIG
// =====================
const CONFIG = {
  // Watchdog and restart tuning (idle disabled, turn capped at 3 hours)
  IDLE_TIMEOUT_MS: Number.POSITIVE_INFINITY,
  TURN_TIMEOUT_MS: 3 * 60 * 60 * 1000,
  BASE_BACKOFF_MS: 1000,
  MAX_BACKOFF_MS: 30000,
  RESET_THREAD_EVERY_N_TURNS: 0, // set >0 to periodically reset thread to drop history
};

async function ensureDirectory(dirPath) {
  if (!dirPath) return;
  try {
    await fs.mkdir(dirPath, { recursive: true });
  } catch (error) {
    if (error?.code !== "EEXIST") {
      throw error;
    }
  }
}

async function appendSessionLog(logPath, payload) {
  if (!logPath) return;
  const line = JSON.stringify(payload);
  await fs.appendFile(logPath, line + "\n");
}

// =====================
/** CLI handling (no ENV fallbacks) */
// =====================

function printUsage() {
  console.log(
    [
      "Usage:",
      "  node automation/src/codex-sdk-run.mjs [projects/YourProjectPath] [flags]",
      "",
      "Flags:",
      "  -h, --help                    Show help",
      "  -c, --codex <path>            Path to codex binary (default: $HOME/.nvm/versions/node/$(node -v)/bin/codex)",
      "      --oneshot                 Exit after first normal turn.completed",
      "      --continuous              Force continuous mode (default behavior)",
      "      --stop-sentinel <str>     Stop when model output contains this string",
      "      --events-include <csv>    Whitelist for event.type (e.g. \"turn.started,turn.completed\")",
      "      --items-include <csv>     Whitelist for item.type (e.g. \"reasoning,agent_message\")",
      "      --cwd <dir>               Working directory for Codex thread (default: process.cwd())",
      "      --prompt-file <path>      Load prompt text from file (overrides profiles)",
      "      --prompt-text <text>      Inline prompt text passed via CLI",
      "      --prompt-profile <name>   Built-in prompt profile (default: aspect-projects)",
      "      --prompt, --prompt-mode <name>  Alias for --prompt-profile",
      "      --list-prompt-profiles    Show available built-in prompt profiles and exit",
      "      --show-unknown-types      Show unknown event/item types (gray)",
      "      --show-empty-items        Show item.completed even when payload is empty",
      "      --no-emoji                Disable emojis in labels (use [type])",
      "      --emoji                   Force emojis in labels",
      "      --no-color                Disable ANSI colors",
      "      --color                   Force ANSI colors",
      "      --no-syntax               Disable lightweight syntax highlighting",
      "      --syntax                  Force lightweight syntax highlighting",
      "      --no-truncate             Do not truncate/collapse whitespace in text output",
      "      --idle-timeout-ms <ms>    Override watchdog idle timeout (default: disabled)",
      "      --turn-timeout-ms <ms>    Override hard per-turn timeout (default: 3600000)",
      "      --disable-watchdog        Disable idle/turn watchdog timers",
      "      --reset-thread-every <n>  Force thread reset after N iterations",
      "      --iterations <n>          Stop after running N iterations (default: unlimited)",
      "      --session-log <path>      Append iteration diagnostics to JSONL log",
      "",
      "Examples:",
      "  node automation/src/codex-sdk-run.mjs projects/ExampleProject --oneshot",
      "  node automation/src/codex-sdk-run.mjs projects/ExampleProject --codex /custom/path/codex --stop-sentinel \"<<END_OF_PLAN>>\"",
      "  node automation/src/codex-sdk-run.mjs projects/ios --events-include \"turn.started,turn.completed\"",
      "  node automation/src/codex-sdk-run.mjs projects/ios --items-include \"agent_message,reasoning\"",
      "  node automation/src/codex-sdk-run.mjs projects/ios --no-emoji --no-syntax --no-truncate",
    ].join("\n")
  );
}

function printPromptProfilesList() {
  const rows = listPromptProfiles();
  console.log("Built-in prompt profiles:");
  for (const row of rows) {
    const aliasText =
      row.aliases && row.aliases.length
        ? ` (aliases: ${row.aliases.join(", ")})`
        : "";
    const description = row.description ? ` — ${row.description}` : "";
    console.log(`  - ${row.key}${aliasText}${description}`);
  }
}

/**
 * Parse argv for known flags.
 */
function parseArgs(argv) {
  const out = {
    help: false,
    projectPath: undefined,
    cliPromptProfile: undefined,
    cliPromptFile: undefined,
    cliPromptText: undefined,
    cliCodex: undefined,
    cliOneshot: false,
    cliContinuous: false,
    cliStopSentinel: undefined,
    cliEventsInclude: undefined,
    cliItemsInclude: undefined,
    cliCwd: undefined,
    // logging/visual
    cliShowUnknown: false,
    cliShowEmpty: false,
    cliUseEmojis: false,
    cliNoEmojis: false,
    cliColor: false,
    cliNoColor: false,
    cliSyntax: false,
    cliNoSyntax: false,
    cliNoTruncate: false,
    cliIdleTimeoutMs: undefined,
    cliTurnTimeoutMs: undefined,
    cliDisableWatchdog: false,
    cliResetThreadEvery: undefined,
    cliIterations: undefined,
    cliSessionLog: undefined,
    cliListPromptProfiles: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      out.help = true;
      continue;
    }
    if (a === "-c" || a === "--codex") {
      if (i + 1 < argv.length) {
        out.cliCodex = argv[i + 1];
        i++;
        continue;
      }
    }
    if (a.startsWith("--codex=")) {
      out.cliCodex = a.slice("--codex=".length);
      continue;
    }
    if (a === "--oneshot") {
      out.cliOneshot = true;
      continue;
    }
    if (a === "--continuous") {
      out.cliContinuous = true;
      continue;
    }
    if (a === "--stop-sentinel") {
      if (i + 1 < argv.length) {
        out.cliStopSentinel = argv[i + 1];
        i++;
        continue;
      }
    }
    if (a.startsWith("--stop-sentinel=")) {
      out.cliStopSentinel = a.slice("--stop-sentinel=".length);
      continue;
    }
    if (a === "--events-include") {
      if (i + 1 < argv.length) {
        out.cliEventsInclude = argv[i + 1];
        i++;
        continue;
      }
    }
    if (a.startsWith("--events-include=")) {
      out.cliEventsInclude = a.slice("--events-include=".length);
      continue;
    }
    if (a === "--items-include") {
      if (i + 1 < argv.length) {
        out.cliItemsInclude = argv[i + 1];
        i++;
        continue;
      }
    }
    if (a.startsWith("--items-include=")) {
      out.cliItemsInclude = a.slice("--items-include=".length);
      continue;
    }
    if (a === "--cwd") {
      if (i + 1 < argv.length) {
        out.cliCwd = argv[i + 1];
        i++;
        continue;
      }
    }
    if (a.startsWith("--cwd=")) {
      out.cliCwd = a.slice("--cwd=".length);
      continue;
    }
    if (a === "--prompt-file") {
      if (i + 1 < argv.length) {
        out.cliPromptFile = argv[i + 1];
        i++;
        continue;
      }
    }
    if (a.startsWith("--prompt-file=")) {
      out.cliPromptFile = a.slice("--prompt-file=".length);
      continue;
    }
    if (a === "--prompt-text") {
      if (i + 1 < argv.length) {
        out.cliPromptText = argv[i + 1];
        i++;
        continue;
      }
    }
    if (a.startsWith("--prompt-text=")) {
      out.cliPromptText = a.slice("--prompt-text=".length);
      continue;
    }
    if (
      a === "-p" ||
      a === "--prompt" ||
      a === "--prompt-mode" ||
      a === "--prompt-profile"
    ) {
      if (i + 1 < argv.length) {
        out.cliPromptProfile = argv[i + 1];
        i++;
        continue;
      }
    }
    if (a.startsWith("--prompt=")) {
      out.cliPromptProfile = a.slice("--prompt=".length);
      continue;
    }
    if (a.startsWith("--prompt-mode=")) {
      out.cliPromptProfile = a.slice("--prompt-mode=".length);
      continue;
    }
    if (a.startsWith("--prompt-profile=")) {
      out.cliPromptProfile = a.slice("--prompt-profile=".length);
      continue;
    }
    if (a === "--list-prompt-profiles") {
      out.cliListPromptProfiles = true;
      continue;
    }
    // logging/visual toggles
    if (a === "--show-unknown-types") {
      out.cliShowUnknown = true;
      continue;
    }
    if (a === "--show-empty-items") {
      out.cliShowEmpty = true;
      continue;
    }
    if (a === "--no-emoji") {
      out.cliNoEmojis = true;
      continue;
    }
    if (a === "--emoji") {
      out.cliUseEmojis = true;
      continue;
    }
    if (a === "--no-color") {
      out.cliNoColor = true;
      continue;
    }
    if (a === "--color") {
      out.cliColor = true;
      continue;
    }
    if (a === "--no-syntax") {
      out.cliNoSyntax = true;
      continue;
    }
    if (a === "--syntax") {
      out.cliSyntax = true;
      continue;
    }
    if (a === "--no-truncate") {
      out.cliNoTruncate = true;
      continue;
    }
    if (a === "--idle-timeout-ms") {
      if (i + 1 < argv.length) {
        const value = Number(argv[i + 1]);
        if (Number.isFinite(value) && value >= 0) {
          out.cliIdleTimeoutMs = value;
        }
        i++;
        continue;
      }
    }
    if (a.startsWith("--idle-timeout-ms=")) {
      const value = Number(a.slice("--idle-timeout-ms=".length));
      if (Number.isFinite(value) && value >= 0) {
        out.cliIdleTimeoutMs = value;
      }
      continue;
    }
    if (a === "--turn-timeout-ms") {
      if (i + 1 < argv.length) {
        const value = Number(argv[i + 1]);
        if (Number.isFinite(value) && value >= 0) {
          out.cliTurnTimeoutMs = value;
        }
        i++;
        continue;
      }
    }
    if (a.startsWith("--turn-timeout-ms=")) {
      const value = Number(a.slice("--turn-timeout-ms=".length));
      if (Number.isFinite(value) && value >= 0) {
        out.cliTurnTimeoutMs = value;
      }
      continue;
    }
    if (a === "--disable-watchdog") {
      out.cliDisableWatchdog = true;
      continue;
    }
    if (a === "--reset-thread-every") {
      if (i + 1 < argv.length) {
        const value = Number(argv[i + 1]);
        if (Number.isFinite(value) && value > 0) {
          out.cliResetThreadEvery = Math.floor(value);
        }
        i++;
        continue;
      }
    }
    if (a.startsWith("--reset-thread-every=")) {
      const value = Number(a.slice("--reset-thread-every=".length));
      if (Number.isFinite(value) && value > 0) {
        out.cliResetThreadEvery = Math.floor(value);
      }
      continue;
    }
    if (a === "--iterations") {
      if (i + 1 < argv.length) {
        const value = Number(argv[i + 1]);
        if (Number.isFinite(value) && value > 0) {
          out.cliIterations = Math.floor(value);
        }
        i++;
        continue;
      }
    }
    if (a.startsWith("--iterations=")) {
      const value = Number(a.slice("--iterations=".length));
      if (Number.isFinite(value) && value > 0) {
        out.cliIterations = Math.floor(value);
      }
      continue;
    }
    if (a === "--session-log") {
      if (i + 1 < argv.length) {
        out.cliSessionLog = argv[i + 1];
        i++;
        continue;
      }
    }
    if (a.startsWith("--session-log=")) {
      out.cliSessionLog = a.slice("--session-log=".length);
      continue;
    }
    if (!a.startsWith("-") && !out.projectPath) {
      out.projectPath = a;
      continue;
    }
  }

  return out;
}

function pathIfExists(candidate) {
  if (!candidate) return undefined;
  try {
    return fsSync.existsSync(candidate) ? candidate : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Build runtime config from CLI options.
 */
function buildRunConfig(parsed) {
  const projectPath = parsed.projectPath || "projects/ExampleProject";
  const workingDirectory = parsed.cliCwd || process.cwd();

  const promptFile = parsed.cliPromptFile
    ? path.resolve(parsed.cliPromptFile)
    : undefined;
  const promptText =
    typeof parsed.cliPromptText === "string" ? parsed.cliPromptText : undefined;
  const promptProfile =
    typeof parsed.cliPromptProfile === "string" && parsed.cliPromptProfile.trim().length
      ? parsed.cliPromptProfile.trim()
      : undefined;

  const automationCodexBin = pathIfExists(
    path.join(workingDirectory, "automation", "node_modules", ".bin", "codex")
  );
  const repoCodexBin = pathIfExists(
    path.join(workingDirectory, "node_modules", ".bin", "codex")
  );
  const legacyCodexBin = path.join(
    os.homedir(),
    ".nvm/versions/node",
    process.version,
    "bin",
    "codex"
  );
  const codexBinCandidate =
    parsed.cliCodex ||
    process.env.CODEX_EXECUTABLE ||
    automationCodexBin ||
    repoCodexBin ||
    pathIfExists(legacyCodexBin);
  const codexBin = codexBinCandidate && codexBinCandidate.length ? codexBinCandidate : undefined;

  const eventsInclude = parseCsv(parsed.cliEventsInclude);
  const itemsInclude = parseCsv(parsed.cliItemsInclude);

  // Default behavior remains continuous. Oneshot only when explicitly set and not forced to continuous.
  const oneshot = parsed.cliContinuous ? false : !!parsed.cliOneshot;

  const stopSentinel = parsed.cliStopSentinel;

  // Logging/visual behavior (no ENV)
  const loggerOptions = {
    // emojis
    useEmojis: parsed.cliNoEmojis ? false : parsed.cliUseEmojis ? true : true,
    // colors
    useColor: parsed.cliNoColor ? false : parsed.cliColor ? true : (process.stdout.isTTY ?? true),
    // syntax highlighting
    syntaxOn: parsed.cliNoSyntax ? false : parsed.cliSyntax ? true : true,
    // truncation
    noTruncate: !!parsed.cliNoTruncate,
  };

  const showUnknownTypes = !!parsed.cliShowUnknown;
  const showEmptyItems = !!parsed.cliShowEmpty;

  const idleTimeoutMs = Number.isFinite(parsed.cliIdleTimeoutMs)
    ? parsed.cliIdleTimeoutMs
    : CONFIG.IDLE_TIMEOUT_MS;
  const turnTimeoutMs = Number.isFinite(parsed.cliTurnTimeoutMs)
    ? parsed.cliTurnTimeoutMs
    : CONFIG.TURN_TIMEOUT_MS;

  const sessionLogPath = parsed.cliSessionLog
    ? path.resolve(workingDirectory, parsed.cliSessionLog)
    : path.join(workingDirectory, "tmp", "automation", "codex-sessions.log");

  return {
    projectPath,
    promptFile,
    promptText,
    promptProfile,
    codexBin,
    workingDirectory,
    eventsInclude,
    itemsInclude,
    oneshot,
    stopSentinel,
    // filters
    showUnknownTypes,
    showEmptyItems,
    // logger config
    loggerOptions,
    // passthrough for stringify behavior
    noTruncate: loggerOptions.noTruncate,
    idleTimeoutMs,
    turnTimeoutMs,
    disableWatchdog: !!parsed.cliDisableWatchdog,
    resetThreadEvery: parsed.cliResetThreadEvery,
    iterationsLimit: parsed.cliIterations,
    sessionLogPath,
  };
}

// =====================
// Logging filters
// =====================

function eventTypeAllowed(type, env) {
  const whitelist = env.eventsInclude;
  if (whitelist && whitelist.length) return whitelist.includes(type);
  return VISIBLE_EVENT_TYPES.includes(type) || env.showUnknownTypes;
}
function itemTypeAllowed(type, env) {
  const whitelist = env.itemsInclude;
  if (whitelist && whitelist.length) return whitelist.includes(type);
  return VISIBLE_ITEM_TYPES.includes(type) || env.showUnknownTypes;
}
function shouldPrintEvent(event, env) {
  if (!eventTypeAllowed(event.type, env)) return false;
  if (event.type === "item.completed") {
    const item = event.item || {};
    const hasPayload = !!(item.text || item.command || item.message);
    if (!hasPayload && !env.showEmptyItems) return false;
    if (item.type && !itemTypeAllowed(item.type, env)) return false;
  }
  return true;
}

// =====================
// Codex helpers
// =====================

function createCodexThread(runConfig) {
  const codexOptions = {};
  if (runConfig.codexBin) {
    codexOptions.codexPathOverride = runConfig.codexBin;
  }
  const codex = new Codex(codexOptions);
  const threadOptions = {
    workingDirectory: runConfig.workingDirectory,
    sandboxMode: "danger-full-access",
    skipGitRepoCheck: true,
  };
  return { codex, thread: codex.startThread(threadOptions) };
}


// =====================
// Turn runner
// =====================

/**
 * Run a single streamed turn.
 * Returns state flags for outer loop handling.
 */
async function runTurn(thread, prompt, env, iter, config = CONFIG) {
  let step = 0;
  let idleTimer;
  let hardTimer;

  let resetThreadNext = false;
  let aborted = false;
  let abortReason;
  let turnFinishedNormally = false;
  let shouldExit = false;
  let success = false;
  let exitMessage = undefined;
  let exitCode = 0;

  /** @type {AsyncGenerator|undefined} */
  let events;

  const clearTimers = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = undefined;
    }
    if (hardTimer) {
      clearTimeout(hardTimer);
      hardTimer = undefined;
    }
  };

  const abortStream = async (reason) => {
    if (aborted) return;
    aborted = true;
    if (!abortReason && reason) {
      abortReason = reason;
    }
    clearTimers();
    if (typeof events?.return === "function") {
      try {
        await events.return();
      } catch {}
    }
  };

  const scheduleHardTimeout = () => {
    if (hardTimer) {
      clearTimeout(hardTimer);
      hardTimer = undefined;
    }
    if (!Number.isFinite(config.TURN_TIMEOUT_MS) || config.TURN_TIMEOUT_MS <= 0) {
      return;
    }
    hardTimer = setTimeout(() => {
      void abortStream(`Turn exceeded ${config.TURN_TIMEOUT_MS}ms, aborting to restart...`);
    }, config.TURN_TIMEOUT_MS);
  };

  const resetIdleTimer = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = undefined;
    }
    if (!Number.isFinite(config.IDLE_TIMEOUT_MS) || config.IDLE_TIMEOUT_MS <= 0) {
      return;
    }
    idleTimer = setTimeout(() => {
      void abortStream(`Idle for ${config.IDLE_TIMEOUT_MS}ms, aborting stream to restart...`);
    }, config.IDLE_TIMEOUT_MS);
  };

  // Detect "usage limit" / "rate limit" messages from the stream
  const containsUsageLimit = (s) => {
    if (!s) return false;
    try {
      const t = String(s).toLowerCase();
      return (
        t.includes("You've hit your usage limit. Try again in")
      );
    } catch {
      return false;
    }
  };

  try {
    const streamed = await thread.runStreamed(prompt);
    events = streamed.events;

    scheduleHardTimeout();
    resetIdleTimer();

    // Consume streaming events
    streamLoop: for await (const event of events) {
      resetIdleTimer();
      step++;

      switch (event.type) {
        case "item.completed": {
          const item = event.item;
          // Stop sentinel detection
          if (
            env.stopSentinel &&
            ((typeof item.text === "string" && item.text.includes(env.stopSentinel)) ||
              (typeof item.message === "string" && item.message.includes(env.stopSentinel)))
          ) {
            shouldExit = true;
            void abortStream("Stop sentinel encountered; aborting stream to exit...");
          }

          if (shouldPrintEvent(event, env)) {
            // Prefer explicit fields when available
            if (typeof item.text === "string" && item.text.length) {
              printCompact({ type: item.type, text: item.text, iter, step });
            } else if (typeof item.command === "string" && item.command.length) {
              printCompact({
                type: item.type === "command_execution" ? "command_execution" : item.type,
                command: item.command,
                iter,
                step,
              });
            } else if (typeof item.message === "string" && item.message.length) {
              printCompact({ type: item.type, text: item.message, iter, step });
            } else {
              // Fallback: stringify the item payload
              let details;
              try {
                details = JSON.stringify(
                  item,
                  null,
                  env.noTruncate ? 2 : 0
                );
              } catch {
                details = String(item);
              }
              printCompact({ type: item.type, text: details, iter, step });
            }
          }
          // Detect usage/rate limit messages and exit
          {
            const candidate =
              (typeof item.text === "string" && item.text.length
                ? item.text
                : (typeof item.message === "string" && item.message.length
                  ? item.message
                  : undefined));
            if (candidate && containsUsageLimit(candidate)) {
              shouldExit = true;
              exitMessage = "exiting on usage limit";
              exitCode = 2;
              void abortStream("Usage limit encountered; aborting stream to exit...");
            }
          }
          break;
        }

        case "turn.completed":
          turnFinishedNormally = true;
          if (eventTypeAllowed("turn.completed", env)) {
            printCompact({ type: "turn.completed", iter, step });
          }
          // If prompt history grows too large, reset the thread next cycle
          if (event.usage?.input_tokens && event.usage.input_tokens > 400000) {
            resetThreadNext = true;
          }
          break;

        case "turn.failed":
          if (eventTypeAllowed("turn.failed", env)) {
            printCompact({
              type: "turn.failed",
              text: event.error?.message ?? String(event.error ?? "failed"),
              iter,
              step,
            });
          }
          {
            const failMsg = event.error?.message ?? String(event.error ?? "failed");
            if (!abortReason) {
              abortReason = failMsg;
            }
            if (containsUsageLimit(failMsg)) {
              shouldExit = true;
              exitMessage = "exiting on usage limit";
              exitCode = 2;
            }
          }
          // immediately restart on failure
          break streamLoop;

        case "turn.started":
        case "item.started":
        case "thread.started":
          if (eventTypeAllowed(event.type, env)) {
            printCompact({ type: event.type, iter, step });
          }
          break;

        default: {
          if (eventTypeAllowed(String(event.type), env)) {
            let details;
            try {
              details = JSON.stringify(
                event,
                null,
                env.noTruncate ? 2 : 0
              );
            } catch {
              details = String(event?.type ?? "event");
            }
            printCompact({ type: String(event.type), text: details, iter, step });
          }
          break;
        }
      }
    }

    success = true;
  } catch (err) {
    if (eventTypeAllowed("stream.error", env)) {
      printCompact({
        type: "stream.error",
        text: err?.message ?? String(err),
        iter,
        step,
      });
    }
    if (containsUsageLimit(err?.message ?? String(err))) {
      shouldExit = true;
      exitMessage = "exiting on usage limit";
      exitCode = 2;
    }
    if (!abortReason) {
      abortReason = err?.message ?? String(err);
    }
  } finally {
    clearTimers();
  }

  return {
    success,
    aborted,
    resetThreadNext,
    turnFinishedNormally,
    shouldExit,
    exitMessage,
    exitCode,
    abortReason,
  };
}

// =====================
// Main loop
// =====================

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.help) {
    printUsage();
    process.exit(0);
  }
  if (parsed.cliListPromptProfiles) {
    printPromptProfilesList();
    process.exit(0);
  }

  const runConfig = buildRunConfig(parsed);

  // Configure logger first
  configureLogger(runConfig.loggerOptions);

  const runtimeConfig = { ...CONFIG };
  if (runConfig.disableWatchdog) {
    runtimeConfig.IDLE_TIMEOUT_MS = Number.POSITIVE_INFINITY;
    runtimeConfig.TURN_TIMEOUT_MS = Number.POSITIVE_INFINITY;
  } else {
    if (Number.isFinite(runConfig.idleTimeoutMs)) {
      runtimeConfig.IDLE_TIMEOUT_MS = runConfig.idleTimeoutMs;
    }
    if (Number.isFinite(runConfig.turnTimeoutMs)) {
      runtimeConfig.TURN_TIMEOUT_MS = runConfig.turnTimeoutMs;
    }
  }
  if (Number.isFinite(runConfig.resetThreadEvery) && runConfig.resetThreadEvery > 0) {
    runtimeConfig.RESET_THREAD_EVERY_N_TURNS = Math.floor(runConfig.resetThreadEvery);
  }

  const sessionLogPath = runConfig.sessionLogPath;
  let sessionLogReady = false;
  if (sessionLogPath) {
    try {
      await ensureDirectory(path.dirname(sessionLogPath));
      sessionLogReady = true;
    } catch (error) {
      printCompact({
        type: "error",
        text: `Failed to initialize session log at ${sessionLogPath}: ${error?.message ?? error}`,
      });
    }
  }

  const writeSessionLog = sessionLogReady
    ? async (payload) => {
        try {
          await appendSessionLog(sessionLogPath, payload);
        } catch (error) {
          printCompact({
            type: "error",
            text: `Unable to append session log: ${error?.message ?? error}`,
          });
        }
      }
    : async () => {};

  const { codex, thread: initialThread } = createCodexThread(runConfig);
  let thread = initialThread;

  const prompt = await loadPrompt({
    promptFile: runConfig.promptFile,
    promptText: runConfig.promptText,
    promptProfile: runConfig.promptProfile,
    projectPath: runConfig.projectPath,
    cwd: runConfig.workingDirectory,
  });

  let backoffMs = CONFIG.BASE_BACKOFF_MS;
  let cycle = 0;
  let iter = 0;

  while (true) {
    iter++;
    const step = 0;
    const iterStartMs = Date.now();
    const iterStartIso = new Date(iterStartMs).toISOString();

    await writeSessionLog({
      event: "iteration_start",
      iter,
      timestamp: iterStartIso,
      idleTimeoutMs: runtimeConfig.IDLE_TIMEOUT_MS,
      turnTimeoutMs: runtimeConfig.TURN_TIMEOUT_MS,
    });

    if (eventTypeAllowed("iteration.start", runConfig)) {
      printCompact({ type: "iteration.start", text: "starting", iter, step });
    }

    const {
      success,
      aborted,
      resetThreadNext,
      turnFinishedNormally,
      shouldExit,
      exitMessage,
      exitCode,
      abortReason,
    } = await runTurn(thread, prompt, runConfig, iter, runtimeConfig);

    const iterEndMs = Date.now();
    const iterEndIso = new Date(iterEndMs).toISOString();

    await writeSessionLog({
      event: "iteration_end",
      iter,
      timestamp: iterEndIso,
      durationMs: iterEndMs - iterStartMs,
      success,
      aborted,
      abortReason,
      turnFinishedNormally,
      shouldExit,
      exitMessage,
    });

    if (aborted && abortReason) {
      printCompact({ type: "watchdog", text: abortReason, iter, step });
    }

    // Success path -> reset backoff
    if (success) {
      backoffMs = CONFIG.BASE_BACKOFF_MS;
    }

    cycle++;
    const delay = Math.min(backoffMs, CONFIG.MAX_BACKOFF_MS);
    if (eventTypeAllowed("iteration.completed", runConfig)) {
      printCompact({
        type: "iteration.completed",
        text: `next in ${delay}ms`,
        iter,
        step,
      });
    }
    const reachedIterationLimit =
      Number.isFinite(runConfig.iterationsLimit) && iter >= runConfig.iterationsLimit;

    if (runConfig.oneshot && turnFinishedNormally) {
      printCompact({
        type: "exit",
        text: "exiting after oneshot",
        iter,
        step,
      });
      process.exit(0);
    }
    if (shouldExit) {
      printCompact({
        type: "exit",
        text: exitMessage || "exiting on stop sentinel",
        iter,
        step,
      });
      process.exit(typeof exitCode === "number" ? exitCode : 0);
    }
    if (reachedIterationLimit) {
      printCompact({
        type: "exit",
        text: `reached iteration limit (${runConfig.iterationsLimit})`,
        iter,
        step,
      });
      process.exit(0);
    }

    await new Promise((resolve) => setTimeout(resolve, delay));
    backoffMs = Math.min(backoffMs * 2, CONFIG.MAX_BACKOFF_MS);

    // Periodic thread reset setting, or reset triggered by high token usage or abort
    const periodicReset =
      runtimeConfig.RESET_THREAD_EVERY_N_TURNS > 0 &&
      cycle % runtimeConfig.RESET_THREAD_EVERY_N_TURNS === 0;
    if (resetThreadNext || periodicReset || aborted) {
      const restarted = createCodexThread(runConfig);
      thread = restarted.thread;
    }
  }
}

main().catch((error) => {
  const msg = error?.message ?? String(error);
  const flat = typeof msg === "string" ? msg.replace(/\s+/g, " ").trim() : msg;
  console.log(`${labelForType("fatal")} — ${flat}`);
  process.exit(1);
});
