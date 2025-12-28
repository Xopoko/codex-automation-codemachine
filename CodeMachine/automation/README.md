# Codex Automation Runner

A Node.js runner for the Codex CLI with structured logging, prompt profiles,
and repeatable execution modes. This README mirrors the most common workflows
and flags.

## Requirements
- Node.js 20+ (22.x recommended)
- Codex CLI available on PATH

## Install
```bash
cd automation
npm install
```

## Run
```bash
node src/codex-sdk-run.mjs projects/ExampleProject
node src/codex-sdk-run.mjs projects/ExampleProject --codex /custom/path/to/codex
```

## Common Flags
- `--cwd <dir>`: working directory for the Codex thread
- `--prompt-file <path>`: load prompt from a file
- `--prompt-text "..."`: pass prompt inline
- `--prompt-profile <name>`: use a built-in prompt profile
- `--oneshot` / `--continuous`
- `--iterations <n>` / `--stop-sentinel "..."`
- `--events-include` / `--items-include`

## Documentation
- Advanced SDK guide: `HOW_TO_USE_CODEX_SDK.md`

## Logging
Log filtering defaults live in:
`src/log-config.mjs`

## Native Swift CLI
A Swift implementation is available under `automation/native`:
```bash
cd automation/native
swift build -c debug
.build/debug/automation-native --help
```

## Notes
The runner can modify files and create commits. Use it on trusted workspaces.
