# Contributing

Thanks for your interest in improving Codex Automation (CodeMachine). We welcome bug reports, documentation updates, and new features.

## Code of Conduct
By participating, you agree to follow the Code of Conduct in `CODE_OF_CONDUCT.md`.

## Getting Started

1. Fork the repository and clone your fork.
2. Create a feature branch: `git checkout -b my-feature`.
3. Install dependencies as needed.

### Node.js Runner

```bash
cd CodeMachine/automation
npm install
node src/codex-sdk-run.mjs --help
```

### Native Swift CLI (Optional)

```bash
cd CodeMachine/automation/native
swift build -c debug
.build/debug/automation-native --help
```

## Making Changes

- Keep changes focused and incremental.
- Update documentation when behavior changes.
- If you add dependencies, explain why in your PR description.
- There are no automated tests yet; please include manual verification steps in your PR.

## Submitting a Pull Request

- Provide a concise summary of the change and the motivation.
- Link any relevant issues.
- Include verification notes (commands run, environment details).

Thank you for helping improve the project.
