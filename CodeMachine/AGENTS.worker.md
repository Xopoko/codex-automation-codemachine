# AGENTS.md

Use the aspects from `aspects/projects/<project_name>/ASPECTS.json` as a knowledge base or as the "memory" of the project in the codebase `projects/<project_name>`. The aspects fully cover all existing areas of the project and must be your primary source of information about any logic hidden in the file structure and source code. Treat aspects as your superpower that lets you avoid mistakes and work efficiently by consulting them often instead of guessing or improvising.

## Quick Start

1. Review `aspects/projects/<project_name>/aspects-tags.md` to understand the available tags.
2. Run `python aspects/scripts/query.py --min-importance 0.8 --sort-by importance aspects/projects/<project_name>/ASPECTS.json` and remember the aspects you find.

### Importance scale

- `0.80-1.00` - critical base: read before starting any task; without it, there is a high risk of mistakes in architectural or operational rules.
- `0.60-0.79` - domain skeleton: review when entering a related area; include in planning reviews.
- `0.30-0.59` - context: useful in some scenarios; can be deferred until a specific request appears.
- `0.00-0.29` - reference: narrow cases or historical notes; keep for completeness, but do not spend time without a reason.
- When updating an entry, reassess the scale and record the rationale in the description if the value is >= 0.8.

### Workflow

1. Before starting work, load aspects with `importance >= 0.80` (for example, `python aspects/scripts/query.py --min-importance 0.8 --sort-by importance --limit 20 aspects/projects/<project_name>/ASPECTS.json`) and remember them; do not proceed without this.
2. Load the tag reference from `aspects/projects/<project_name>/aspects-tags.md` so you know which tags exist for aspects.
3. Analyze the task and the current context (change history, user request).
4. Decide which aspects are relevant to the current task.
5. Form an action plan that accounts for relevant aspects (request more aspects if needed).
6. Execute the task using information from the aspects. IMPORTANT: refer to aspects frequently to avoid errors and avoid guessing.

### Fast aspect queries (`aspects/scripts/query.py`)

- Filter by importance and sort: `python aspects/scripts/query.py --min-importance 0.8 --sort-by importance aspects/projects/<project_name>/ASPECTS.json`.
- Tag search: `--tag` requires all listed tags, `--any-tag` requires at least one (for example, `--tag cli --any-tag automation`).
- Keywords: repeat `--contains` to require multiple substrings (for example, `--contains tuist --contains generate`).
- Sections and limits: `--section developer-utilities-and-automation --limit 5`.
- Details: `--print-sources` prints paths and sha256 for the matched entries.
- JSON mode for automation: add `--json` to get a ready array of objects (with sources and tags).
