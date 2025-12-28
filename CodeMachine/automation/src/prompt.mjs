import fs from "fs/promises";
import path from "path";
import {
  ASPECT_PROMPT_ALIASES,
  ASPECT_PROMPT_PROFILES,
  DEFAULT_ASPECT_PROFILE_KEY,
} from "./prompts/aspect-agent.mjs";

const CUSTOM_PROFILE_KEY = "custom";

const BUILTIN_PROFILES = {
  ...ASPECT_PROMPT_PROFILES,
};

const CUSTOM_PROFILE_META = {
  key: CUSTOM_PROFILE_KEY,
  label: "Custom Prompt",
  description: "Uses text from --prompt-text or --prompt-file without changes.",
};

const PROFILE_ALIASES = buildAliasMap();

function buildAliasMap() {
  const aliases = {
    [CUSTOM_PROFILE_KEY]: CUSTOM_PROFILE_KEY,
    custom: CUSTOM_PROFILE_KEY,
    raw: CUSTOM_PROFILE_KEY,
    plain: CUSTOM_PROFILE_KEY,
    text: CUSTOM_PROFILE_KEY,
  };

  for (const [alias, key] of Object.entries(ASPECT_PROMPT_ALIASES)) {
    aliases[alias.toLowerCase()] = key;
  }
  return aliases;
}

function resolveProfileKey(input) {
  if (!input) {
    return DEFAULT_ASPECT_PROFILE_KEY;
  }

  const normalized = input.trim().toLowerCase();
  return PROFILE_ALIASES[normalized] || normalized;
}

function resolvePromptFilePath(candidate, cwd) {
  if (!candidate) return undefined;
  if (path.isAbsolute(candidate)) return candidate;
  const base = cwd && cwd.length ? cwd : process.cwd();
  return path.resolve(base, candidate);
}

export async function loadPrompt({
  promptFile,
  promptText,
  promptProfile,
  projectPath,
  cwd,
}) {
  const resolvedPromptFile = resolvePromptFilePath(promptFile, cwd);

  if (resolvedPromptFile) {
    return fs.readFile(resolvedPromptFile, "utf8");
  }

  if (typeof promptText === "string" && promptText.trim().length > 0) {
    return promptText;
  }

  const profileKey = resolveProfileKey(promptProfile);
  if (profileKey === CUSTOM_PROFILE_KEY) {
    throw new Error(
      "The custom profile requires text via --prompt-text or a file via --prompt-file."
    );
  }

  const profile = BUILTIN_PROFILES[profileKey];
  if (!profile) {
    const available = listPromptProfiles()
      .filter((p) => p.key !== CUSTOM_PROFILE_KEY)
      .map((p) => p.key)
      .join(", ");
    throw new Error(
      `Unknown prompt profile: ${profileKey}. Available: ${available}`
    );
  }

  return profile.builder({ projectPath: projectPath ?? "projects/ExampleProject" });
}

export function listPromptProfiles() {
  const entries = [CUSTOM_PROFILE_META];
  for (const [key, meta] of Object.entries(BUILTIN_PROFILES)) {
    const aliases =
      Object.entries(PROFILE_ALIASES)
        .filter(([alias, target]) => target === key && alias !== key)
        .map(([alias]) => alias) ?? [];
    entries.push({
      key,
      label: meta.label ?? key,
      description: meta.description ?? "",
      aliases,
    });
  }
  return entries;
}
