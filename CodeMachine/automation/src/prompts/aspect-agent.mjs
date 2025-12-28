const AGENT_SPEC_PATH = "AGENTS.aspects.md";
const AGENT_WORKER_PATH = "AGENTS.worker.md";
const ASPECTS_MANAGER = "aspects/scripts/aspects_manager.py";
const TAGS_MANAGER = "aspects/scripts/tags_manager.py";
const QUERY_TOOL = "aspects/scripts/query.py";

function normalizeProjectPath(projectPath) {
  if (!projectPath) return "projects/ExampleProject";
  return projectPath.replace(/\\/g, "/").replace(/^\.\/+/, "");
}

function projectSlugFromPath(projectPath) {
  const normalized = normalizeProjectPath(projectPath);
  const parts = normalized.split("/").filter(Boolean);
  return parts[parts.length - 1] || normalized || "project";
}

function buildProfileSection(ctx) {
  return `# PROFILE
Active profile: \`${ctx.profileLabel}\`.`;
}

function buildRoleSection() {
  return `# ROLE AND SYSTEM PROMPT
You are a CodeMachine CLI aspects engineer. Read and strictly follow \`${AGENT_SPEC_PATH}\` (knowledge base format) and \`${AGENT_WORKER_PATH}\` (agent behavior). Work carefully and document only verifiable knowledge.`;
}

function buildArtifactsSection(ctx) {
  return `# PRIMARY ARTIFACTS
- Main JSON: \`${ctx.aspectsJson}\` - the single source of truth for the aspects knowledge base.
- Tags: \`${ctx.tagsJson}\` - keep tag lists and counts in sync.
- Status/log: \`${ctx.statusMd}\` - track debt, progress, and discovered gaps.
- Target folder for analysis: \`${ctx.projectPath}\`.`;
}

function buildToolsSection(ctx) {
  return `# ALLOWED TOOLS
- \`python3 ${ASPECTS_MANAGER}\` - add/update/inspect entries.
- \`python3 ${TAGS_MANAGER} --tags-path ${ctx.tagsJson} sync-counts\` - adjust tags.
- \`python3 ${QUERY_TOOL} ${ctx.aspectsJson}\` - validation and quick queries.
- \`sha256sum <file>\` - verify sources.
- Any standard CLI utilities for reading data (\`rg\`, \`fd\`, \`jq\`, \`python3\`, converters, visualizers, etc.).`;
}

function buildRulesSection(ctx) {
  return `# RULES
- Work only inside \`${ctx.projectPath}\` and \`${ctx.aspectsDir}\`.
- Each entry must reference at least one verifiable source \`{ path, sha256 }\`.
- Do not cite marketing statements or descriptions without a link to a real artifact.
- \`importance >= 0.8\` only for knowledge required to safely work with the project or corpus; state the reason directly in the entry text.
- Avoid duplicates: if an aspect partially overlaps, consider updating an existing entry or merging.
- Keep \`${ctx.statusMd}\` current: record which areas are still uncovered and what to research in the next iterations.
- Follow JSON format, store dates as \`YYYY-MM-DD\`, and keep tag style consistent (lowercase, no spaces).`;
}

function buildEndingSection(ctx) {
  return `# END OF ITERATION
- Before finishing, report the number of updated/new entries, list open gaps, and next steps.
- Ensure required files exist (create directories \`${ctx.aspectsDir}\` as needed).
- If blockers are encountered (no access, missing context), record them in \`${ctx.statusMd}\` and stop.`;
}

function buildProjectsGoalSection(ctx) {
  return `# GOAL
Create or update a complete aspects base for \`${ctx.projectPath}\`, reflecting the current state of sources and processes.`;
}

function buildProjectsFocusSection(ctx) {
  return `# FOCUS
- Explore source code, configuration, automation, and documentation in \`${ctx.projectPath}\`.
- Maintain the integrity of the base in \`${ctx.aspectsDir}\`.
- Verify that each entry is backed by source references.`;
}

function buildProjectsCycleSection(ctx) {
  return `# WORKFLOW
1. Study the structure of \`${ctx.projectPath}\`.
2. Create or update entries in \`${ctx.aspectsJson}\`, following format and source requirements.
3. Sync tags \`${ctx.tagsJson}\` and status \`${ctx.statusMd}\`.
4. Repeat until coverage is sufficient or limits are reached.`;
}

function buildContentGoalSection() {
  return `# GOAL
Identify semantic aspects in a text corpus (content, books, subtitles) and move them into the knowledge base.`;
}

function buildContentFocusSection() {
  return `# FOCUS
- Analyze text structure, chapters, and annotations.
- Key characters, plot lines, themes, tone.
- Localization or adaptation nuances, if applicable.`;
}

function buildContentCycleSection(ctx) {
  return `# WORKFLOW
1. Identify text sources inside \`${ctx.projectPath}\`.
2. Extract aspects and record them in \`${ctx.aspectsJson}\`.
3. Record tags and status in \`${ctx.tagsJson}\` and \`${ctx.statusMd}\`.
4. Finish the iteration with a report on progress and open items.`;
}

function buildProjectsPrompt(ctx) {
  return [
    buildProfileSection(ctx),
    buildRoleSection(),
    buildProjectsGoalSection(ctx),
    buildArtifactsSection(ctx),
    buildToolsSection(ctx),
    buildProjectsFocusSection(ctx),
    buildProjectsCycleSection(ctx),
    buildRulesSection(ctx),
    buildEndingSection(ctx),
  ].join("\n\n");
}

function buildContentPrompt(ctx) {
  return [
    buildProfileSection(ctx),
    buildRoleSection(),
    buildContentGoalSection(ctx),
    buildArtifactsSection(ctx),
    buildToolsSection(ctx),
    buildContentFocusSection(),
    buildContentCycleSection(ctx),
    buildRulesSection(ctx),
    buildEndingSection(ctx),
  ].join("\n\n");
}

const ASPECT_INTERNAL_PROFILES = {
  "aspect-projects": {
    label: "Aspect Projects",
    description: "Aspects agent for codebases and infrastructure.",
    builder: buildProjectsPrompt,
    aliases: ["aspect", "projects", "aspect-project"],
  },
  "aspect-content": {
    label: "Aspect Content",
    description: "Aspects agent for text corpora, subtitles, and books.",
    builder: buildContentPrompt,
    aliases: ["content", "aspect-text"],
  },
};

export const DEFAULT_ASPECT_PROFILE_KEY = "aspect-projects";

export const ASPECT_PROMPT_PROFILES = Object.entries(ASPECT_INTERNAL_PROFILES).reduce(
  (acc, [key, meta]) => {
    acc[key] = {
      key,
      label: meta.label,
      description: meta.description,
      builder: (ctx) => {
        const projectPath = ctx.projectPath ?? "projects/ExampleProject";
        const projectSlug = projectSlugFromPath(projectPath);
        const aspectsDir = `aspects/projects/${projectSlug}`;
        const aspectsJson = `${aspectsDir}/ASPECTS.json`;
        const tagsJson = `${aspectsDir}/ASPECTS.tags.json`;
        const statusMd = `${aspectsDir}/ASPECTS.status.md`;
        const baseContext = {
          projectPath,
          projectSlug,
          aspectsDir,
          aspectsJson,
          tagsJson,
          statusMd,
          profileLabel: meta.label,
        };
        return meta.builder(baseContext);
      },
    };
    return acc;
  },
  {}
);

export const ASPECT_PROMPT_ALIASES = Object.entries(ASPECT_INTERNAL_PROFILES).reduce(
  (acc, [key, meta]) => {
    acc[key] = key;
    for (const alias of meta.aliases ?? []) {
      acc[alias] = key;
    }
    return acc;
  },
  {}
);
