// Baileys v7 is ESM-only, while LinxMD currently uses CommonJS.
// Load the ESM module first, then expose its exports to the existing require() call.
(async () => {
  const baileys = await import("@whiskeysockets/baileys");
  const Module = require("node:module");
  const originalLoad = Module._load;

  Module._load = function (request, parent, isMain) {
    if (request === "@whiskeysockets/baileys") {
      return baileys;
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  require("./index.js");
})().catch((error) => {
  console.error("Failed to start LinxMD with Baileys v7:", error);
  process.exitCode = 1;
});
