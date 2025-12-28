# Codex Automation (CodeMachine)

A focused toolkit for running the Codex CLI in automated loops with structured
logging, prompt profiles, and reproducible runs. Includes a Node.js runner and
an optional native Swift CLI.

## Highlights
- CLI wrapper for `codex exec` with robust logging and filters.
- Support for continuous or one-shot execution.
- Prompt profile system for reusable workflows.
- Aspect knowledge base under `aspects/` for prompt composition.

## Tech Stack
- Node.js 20+
- Swift (optional native CLI)

## Requirements
- Node.js 20+ and npm
- Swift 5.9+ (optional, for the native CLI)

## Run (Node)
```bash
cd CodeMachine/automation
npm install
node src/codex-sdk-run.mjs --help
```

## Run (Swift)
```bash
cd CodeMachine/automation/native
swift build -c debug
.build/debug/automation-native --help
```

## Project Layout
- `CodeMachine/automation/` Node.js runner and log filters.
- `CodeMachine/automation/native/` Swift CLI runner.
- `aspects/` prompt aspects and status metadata.

## Documentation
- Runner usage: `CodeMachine/automation/README.md`
- Advanced SDK guide: `CodeMachine/automation/HOW_TO_USE_CODEX_SDK.md`

## Status
Production-ready tooling for repeatable Codex runs. Designed for long sessions
and structured logging.

## Contributing
See `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md`.

## Security
See `SECURITY.md`.

## Changelog
See `CHANGELOG.md`.

## License
MIT
