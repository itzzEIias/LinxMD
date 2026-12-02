const fs = require("node:fs");
const path = require("node:path");

const SETTINGS_PATH = path.join(__dirname, "settings.json");
const DEFAULTS = Object.freeze({ prefix: ".", name: "LinxMD" });

function readSettings() {
  try {
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8"));
    return {
      prefix: typeof parsed.prefix === "string" && parsed.prefix ? parsed.prefix : DEFAULTS.prefix,
      name: typeof parsed.name === "string" && parsed.name.trim() ? parsed.name.trim() : DEFAULTS.name
    };
  } catch (error) {
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) {
      console.warn("Could not read settings.json; using defaults:", error.message);
    }
    return { ...DEFAULTS };
  }
}

function updateSettings(patch) {
  const current = readSettings();
  const next = { ...current };
  if (Object.hasOwn(patch, "prefix")) {
    if (typeof patch.prefix !== "string" || patch.prefix.length < 1 || patch.prefix.length > 4 || /\s/.test(patch.prefix)) {
      throw new Error("Prefix must be 1–4 characters with no spaces.");
    }
    next.prefix = patch.prefix;
  }
  if (Object.hasOwn(patch, "name")) {
    if (typeof patch.name !== "string" || !patch.name.trim() || patch.name.trim().length > 32) {
      throw new Error("Bot name must be between 1 and 32 characters.");
    }
    next.name = patch.name.trim();
  }

  const tempPath = `${SETTINGS_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tempPath, SETTINGS_PATH);
  return { ...next };
}

module.exports = {
  get: readSettings,
  update: updateSettings
};
