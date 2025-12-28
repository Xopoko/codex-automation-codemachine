# Codex TypeScript SDK - Advanced Guide

This document complements the official README and Codex sources to embed the agent in TypeScript applications with maximum control.[^sdk-wrap] It covers installation, configuration, thread management, event handling, and CLI integration.

- Quick npm install and environment requirements.[^npm-install][^node-18]
- How the SDK runs the `codex exec --experimental-json` CLI and where the binary lives.[^exec-integration][^find-path]
- Authentication setup, a custom API endpoint, and other client options.[^codex-options][^exec-env-vars][^code-api-key]
- Hands-on usage of threads, events, and structured output.[^thread-run][^events][^structured-readme]
- Tips on sandboxing, errors, and resuming threads.[^thread-options][^workingdir-fail][^turn-failure]

## 1. Installation and binary

```bash
npm install @openai/codex-sdk
```

The SDK requires Node.js 18+ and ships with a prebuilt `codex` CLI for supported platforms, so no separate binary install is needed.[^npm-install][^node-18][^find-path] Under the hood, the client runs `codex exec --experimental-json` and exchanges JSONL events over stdin/stdout.[^exec-integration]

If you build the CLI yourself or want to pin a specific version, pass the binary path via `codexPathOverride` (setting `CODEX_EXECUTABLE` from the environment is convenient; see the sample in `samples`).[^codex-options][^helper-sample]

```typescript
import { Codex } from "@openai/codex-sdk";

const codex = new Codex({
  codexPathOverride: process.env.CODEX_EXECUTABLE ?? "/usr/local/bin/codex",
});
```

Binary auto-detection depends on the platform architecture: the package looks for an executable in `vendor/<triple>/codex` inside `node_modules`.[^find-path]

## 2. Authentication and API routing

Codex CLI supports login via an OpenAI API key (`codex login --with-api-key`) or a ChatGPT subscription, while tokens are stored in `~/.codex/auth.json` and can be moved to headless machines.[^auth-doc] The SDK also lets you override the key and base URL via constructor options; values are passed through the `CODEX_API_KEY` and `OPENAI_BASE_URL` environment variables before launching the CLI.[^codex-options][^exec-env-vars][^code-api-key]

```typescript
const codex = new Codex({
  apiKey: process.env.CODEX_API_KEY,      // overrides stored auth if needed
  baseUrl: process.env.OPENAI_BASE_URL,  // use for a private API gateway
});
```

If you pass only `apiKey`, the CLI uses that key instead of the stored profile.

## 3. Basic dialog flow

`Codex` is the main entry point: `startThread()` creates a new thread, and `run()` executes one turn and returns the final response, an array of items (`ThreadItem[]`), and token usage stats.[^codex-class][^thread-run] Tests confirm that `usage` includes counts for input, cached input, and output tokens.[^usage-test]

```typescript
import { Codex } from "@openai/codex-sdk";

const codex = new Codex();
const thread = codex.startThread();

const turn = await thread.run("Diagnose the failing CI job");
console.log(turn.finalResponse);
console.log(turn.usage);      // { input_tokens, cached_input_tokens, output_tokens }
console.log(turn.items.length); // array of ThreadItem events
```

Calling `run()` multiple times on the same thread automatically continues context - the SDK resends the history to the CLI.[^structured-readme][^resume-test]

```typescript
await thread.run("Apply the fix you proposed");
await thread.run("Write regression tests for it");
```

## 4. Streaming events for progress

`runStreamed()` returns an async generator of `ThreadEvent`, allowing you to react to agent progress in real time.[^thread-run][^event-test]

```typescript
const { events } = await thread.runStreamed("Check why the snapshot test fails");

for await (const event of events) {
  switch (event.type) {
    case "item.completed":
      console.log("completed item:", event.item);
      break;
    case "turn.completed":
      console.log("usage:", event.usage);
      break;
    case "turn.failed":
      console.error("turn failed:", event.error.message);
      break;
  }
}
```

The full list of event types (`thread.started`, `turn.started`, `item.*`, `turn.*`) and item types (`agent_message`, `reasoning`, `command_execution`, `file_change`, `mcp_tool_call`, `web_search`, `todo_list`, `error`) is described in the SDK and CLI docs.[^events][^items][^stream-sample]

## 5. Inspecting `ThreadItem`

Each item carries a payload: commands include stdout/stderr and exit codes, patches include a file list, todo is a checklist, and so on.[^items] Use a `switch` on `item.type` to build your own progress UI (see `samples/basic_streaming.ts`).[^stream-sample]

```typescript
import type { ThreadItem } from "@openai/codex-sdk";

function handleItem(item: ThreadItem) {
  switch (item.type) {
    case "agent_message":
      console.log("Assistant:", item.text);
      break;
    case "command_execution":
      console.log(`$ ${item.command}\n${item.aggregated_output}`);
      if (item.exit_code !== undefined) {
        console.log(`exit code: ${item.exit_code}`);
      }
      break;
    case "file_change":
      for (const change of item.changes) {
        console.log(`[${change.kind}] ${change.path}`);
      }
      break;
    case "todo_list":
      item.items.forEach(todo =>
        console.log(`${todo.completed ? "x" : " "} ${todo.text}`),
      );
      break;
    case "error":
      console.error("Agent reported error:", item.message);
      break;
  }
}
```

## 6. Structured output

Pass `outputSchema` to `run` or `runStreamed` so the agent returns strict JSON that matches the schema.[^structured-readme] The SDK writes the schema to a temporary file, verifies that it is a plain JSON object, and deletes the file after completion.[^schema-file] Tests confirm that the CLI receives a `text.format` with the name `codex_output_schema`.[^schema-forward] A plain JSON example is in `samples/structured_output.ts`.[^structured-sample]

```typescript
const schema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    status: { type: "string", enum: ["ok", "action_required"] },
  },
  required: ["summary", "status"],
  additionalProperties: false,
} as const;

const turn = await thread.run("Summarize repository status", { outputSchema: schema });
console.log(JSON.parse(turn.finalResponse)); // valid JSON per schema
```

To define the schema declaratively, use `zod` + `zod-to-json-schema`, as shown in the samples.[^zod-sample]

```typescript
import z from "zod";
import zodToJsonSchema from "zod-to-json-schema";

const Report = z.object({
  summary: z.string(),
  status: z.enum(["ok", "action_required"]),
});

await thread.run("Summarize repository status", {
  outputSchema: zodToJsonSchema(Report, { target: "openAi" }),
});
```

## 7. Saving and resuming threads

The CLI stores thread state in `~/.codex/sessions`, so you only need `thread.id` to continue work in another process.[^resume-readme] You can create a new object via `resumeThread(id)` or simply reuse `thread` - tests show the history is loaded automatically.[^resume-test]

```typescript
const thread = codex.startThread();
await thread.run("Start code review");

const savedId = thread.id;
if (savedId) {
  const resumed = codex.resumeThread(savedId);
  await resumed.run("Address the review comments");
}
```

Server-side flows often store `thread.id` in a user database and resume the thread on the next request.

## 8. Models, sandbox, and working directories

`ThreadOptions` lets you set the model, sandbox mode, working directory, and disable the git check.[^thread-options] Values are translated to CLI args `--model`, `--sandbox`, `--cd`, `--skip-git-repo-check`, as confirmed by tests.[^model-test][^workingdir-pass]

```typescript
const thread = codex.startThread({
  model: "gpt-5-codex",
  sandboxMode: "workspace-write",
  workingDirectory: "/srv/app",
  skipGitRepoCheck: true,
});
```

Without `skipGitRepoCheck`, the CLI refuses to run in a non-git directory.[^workingdir-readme][^workingdir-fail] The semantics of sandbox modes and approval policies are described in the CLI docs (read-only, workspace-write, danger-full-access, and more).[^sandbox-doc]

If you need a strict read-only mode (for example, in CI), pass `sandboxMode: "read-only"` and/or run the CLI with the matching config flags.

## 9. Error handling and resilience

`Thread.run()` catches the `turn.failed` event and throws an error with the text from the CLI.[^thread-run][^turn-failure] Wrap calls in `try/catch` and check for `turn.failed` when streaming.

```typescript
try {
  await thread.run("Try risky refactor");
} catch (err) {
  console.error("Codex turn failed:", err);
}
```

When streaming, you can stop the loop after an error to free CLI resources:

```typescript
for await (const event of events) {
  if (event.type === "turn.failed") {
    console.error(event.error.message);
    break;
  }
}
```

## 10. End-to-end example

Below is a script that enables sandbox mode, streams events, collects a structured report, and automatically resumes the thread on rerun.

```typescript
#!/usr/bin/env node
import { Codex, ThreadEvent, ThreadItem } from "@openai/codex-sdk";
import fs from "node:fs/promises";
import path from "node:path";
import z from "zod";
import zodToJsonSchema from "zod-to-json-schema";

const STORAGE = path.join(process.cwd(), ".codex-session-id");

async function loadThreadId() {
  try {
    return await fs.readFile(STORAGE, "utf8");
  } catch {
    return null;
  }
}

async function saveThreadId(id: string) {
  await fs.writeFile(STORAGE, id, "utf8");
}

const codex = new Codex({
  apiKey: process.env.CODEX_API_KEY,
  baseUrl: process.env.OPENAI_BASE_URL,
});

const threadOptions = {
  model: "gpt-5-codex",
  sandboxMode: "workspace-write" as const,
  workingDirectory: process.cwd(),
  skipGitRepoCheck: true,
};

const Report = z.object({
  summary: z.string(),
  tests: z.array(z.string()),
  riskLevel: z.enum(["low", "medium", "high"]),
});
const schema = zodToJsonSchema(Report, { target: "openAi" });

async function runWithStreaming(prompt: string) {
  const stored = await loadThreadId();
  const thread = stored ? codex.resumeThread(stored, threadOptions) : codex.startThread(threadOptions);
  const { events } = await thread.runStreamed(prompt, { outputSchema: schema });

  for await (const event of events) {
    logEvent(event);
    if (event.type === "turn.completed" && thread.id) {
      await saveThreadId(thread.id);
    }
    if (event.type === "turn.failed") {
      break;
    }
  }
}

function logEvent(event: ThreadEvent) {
  switch (event.type) {
    case "item.completed":
      displayItem(event.item);
      break;
    case "turn.completed":
      console.log("Tokens:", event.usage);
      break;
    case "turn.failed":
      console.error("Turn failed:", event.error.message);
      break;
  }
}

function displayItem(item: ThreadItem) {
  if (item.type === "agent_message") {
    console.log("Agent message:", item.text);
  } else if (item.type === "command_execution") {
    console.log(`$ ${item.command}\n${item.aggregated_output}`);
  } else if (item.type === "file_change") {
    item.changes.forEach(change => console.log(`[${change.kind}] ${change.path}`));
  } else if (item.type === "todo_list") {
    item.items.forEach(todo => console.log(`${todo.completed ? "x" : " "} ${todo.text}`));
  }
}

await runWithStreaming("Audit the test suite status and suggest follow-up actions");
```

The script combines techniques from the sections above: it reuses the thread, enables sandbox mode, streams events, and uses structured output.

## 11. Useful CLI links

- JSONL events and the `codex exec` structure.[^events]
- Flags `--output-schema`, `--json`, `--skip-git-repo-check`.[^events]
- Overview of sandbox modes and approval policies.[^sandbox-doc]

---

[^sdk-wrap]: https://github.com/openai/codex/blob/main/sdk/typescript/README.md#L5
[^npm-install]: https://github.com/openai/codex/blob/main/sdk/typescript/README.md#L9
[^node-18]: https://github.com/openai/codex/blob/main/sdk/typescript/README.md#L13
[^exec-integration]: https://github.com/openai/codex/blob/main/sdk/typescript/src/exec.ts#L35
[^find-path]: https://github.com/openai/codex/blob/main/sdk/typescript/src/exec.ts#L142
[^codex-options]: https://github.com/openai/codex/blob/main/sdk/typescript/src/codexOptions.ts#L1
[^helper-sample]: https://github.com/openai/codex/blob/main/sdk/typescript/samples/helpers.ts#L3
[^auth-doc]: https://github.com/openai/codex/blob/main/docs/authentication.md#L5
[^exec-env-vars]: https://github.com/openai/codex/blob/main/sdk/typescript/src/exec.ts#L68
[^code-api-key]: https://github.com/openai/codex/blob/main/docs/exec.md#L106
[^codex-class]: https://github.com/openai/codex/blob/main/sdk/typescript/src/codex.ts#L6
[^thread-run]: https://github.com/openai/codex/blob/main/sdk/typescript/src/thread.ts#L55
[^usage-test]: https://github.com/openai/codex/blob/main/sdk/typescript/tests/run.test.ts#L42
[^structured-readme]: https://github.com/openai/codex/blob/main/sdk/typescript/README.md#L28
[^resume-test]: https://github.com/openai/codex/blob/main/sdk/typescript/tests/run.test.ts#L96
[^events]: https://github.com/openai/codex/blob/main/docs/exec.md#L21
[^items]: https://github.com/openai/codex/blob/main/sdk/typescript/src/items.ts#L3
[^stream-sample]: https://github.com/openai/codex/blob/main/sdk/typescript/samples/basic_streaming.ts#L14
[^schema-file]: https://github.com/openai/codex/blob/main/sdk/typescript/src/outputSchemaFile.ts#L10
[^schema-forward]: https://github.com/openai/codex/blob/main/sdk/typescript/tests/run.test.ts#L249
[^structured-sample]: https://github.com/openai/codex/blob/main/sdk/typescript/samples/structured_output.ts#L11
[^zod-sample]: https://github.com/openai/codex/blob/main/sdk/typescript/samples/structured_output_zod.ts#L11
[^resume-readme]: https://github.com/openai/codex/blob/main/sdk/typescript/README.md#L86
[^thread-options]: https://github.com/openai/codex/blob/main/sdk/typescript/src/threadOptions.ts#L5
[^model-test]: https://github.com/openai/codex/blob/main/sdk/typescript/tests/run.test.ts#L199
[^workingdir-pass]: https://github.com/openai/codex/blob/main/sdk/typescript/tests/run.test.ts#L282
[^workingdir-readme]: https://github.com/openai/codex/blob/main/sdk/typescript/README.md#L96
[^workingdir-fail]: https://github.com/openai/codex/blob/main/sdk/typescript/tests/run.test.ts#L330
[^sandbox-doc]: https://github.com/openai/codex/blob/main/docs/sandbox.md#L13
[^turn-failure]: https://github.com/openai/codex/blob/main/sdk/typescript/tests/run.test.ts#L372
[^event-test]: https://github.com/openai/codex/blob/main/sdk/typescript/tests/runStreamed.test.ts#L21
