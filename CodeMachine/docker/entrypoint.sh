#!/usr/bin/env bash
set -euo pipefail

cd /workspace

if [[ ! -f automation/src/codex-sdk-run.mjs ]]; then
  echo "[entrypoint] error: automation/src/codex-sdk-run.mjs not found inside /workspace" >&2
  echo "Mount the CodeMachine repository into /workspace (e.g. -v \$(pwd):/workspace)." >&2
  exit 1
fi

if [[ ! -d automation/node_modules ]]; then
  echo "[entrypoint] installing automation dependencies..."
  npm install --prefix automation >/tmp/npm-install.log 2>&1 || {
    cat /tmp/npm-install.log >&2
    echo "[entrypoint] npm install failed" >&2
    exit 1
  }
else
  if [[ ! -f automation/node_modules/@openai/codex-sdk/package.json ]]; then
    echo "[entrypoint] dependencies incomplete, reinstalling..."
    npm install --prefix automation >/tmp/npm-install.log 2>&1 || {
      cat /tmp/npm-install.log >&2
      echo "[entrypoint] npm install failed" >&2
      exit 1
    }
  fi
fi

PROJECT_PATH=${PROJECT_PATH:-}
ITERATIONS=${ITERATIONS:-}

declare -a FORWARDED_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    -p|--project)
      if [[ $# -lt 2 ]]; then
        echo "[entrypoint] --project requires a value" >&2
        exit 1
      fi
      PROJECT_PATH="$2"
      shift 2
      ;;
    -n|--iterations)
      if [[ $# -lt 2 ]]; then
        echo "[entrypoint] --iterations requires a numeric value" >&2
        exit 1
      fi
      if ! [[ "$2" =~ ^[0-9]+$ ]]; then
        echo "[entrypoint] --iterations expects a positive integer" >&2
        exit 1
      fi
      ITERATIONS="$2"
      shift 2
      ;;
    --)
      shift
      if [[ $# -gt 0 ]]; then
        FORWARDED_ARGS+=("$@")
      fi
      break
      ;;
    *)
      if [[ -z "$PROJECT_PATH" && $1 != -* && ${#FORWARDED_ARGS[@]} -eq 0 ]]; then
        PROJECT_PATH="$1"
        shift
      else
        FORWARDED_ARGS+=("$1")
        shift
      fi
      ;;
  esac
done

PROJECT_PATH=${PROJECT_PATH:-projects/ExampleProject}

CMD=(node automation/src/codex-sdk-run.mjs "$PROJECT_PATH" --cwd /workspace)

DEFAULT_CODEX="/workspace/automation/node_modules/.bin/codex"
if [[ -x "$DEFAULT_CODEX" ]]; then
  CMD+=("--codex" "$DEFAULT_CODEX")
elif [[ -n "${CODEX_EXECUTABLE:-}" ]]; then
  CMD+=("--codex" "$CODEX_EXECUTABLE")
fi

if [[ -n "$ITERATIONS" ]]; then
  CMD+=("--iterations" "$ITERATIONS")
fi

if [[ ${#FORWARDED_ARGS[@]} -gt 0 ]]; then
  CMD+=("${FORWARDED_ARGS[@]}")
fi

exec "${CMD[@]}"
