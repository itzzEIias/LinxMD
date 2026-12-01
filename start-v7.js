// Baileys v7 is ESM-only; load it before compiling the existing CommonJS entrypoint.
// This also switches the menu art to the checked-in image file without maintaining
// a second copy of the large index.js source.
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

async function start() {
  const baileys = await import("@whiskeysockets/baileys");
  const originalLoad = Module._load;

  Module._load = function (request, parent, isMain) {
    if (request === "@whiskeysockets/baileys") return baileys;
    return originalLoad.call(this, request, parent, isMain);
  };

  const indexPath = require.resolve("./index.js");
  let source = fs.readFileSync(indexPath, "utf8");

  const imageConstant = 'const LUFFY_IMG = "https://alphacoders.com";';
  const menuSend = 'await sock.sendMessage(sender, { image: { url: LUFFY_IMG }, caption: menuCaption });';
  if (!source.includes(imageConstant) || !source.includes(menuSend)) {
    throw new Error("Could not apply the local menu image patch: index.js no longer matches expected source.");
  }

  source = source
    .replace(imageConstant, 'const LUFFY_IMG = path.join(__dirname, "menu_picture.jpg");')
    .replace(menuSend, 'await sock.sendMessage(sender, { image: fs.readFileSync(LUFFY_IMG), caption: menuCaption });');

  const indexModule = new Module(indexPath, module);
  indexModule.filename = indexPath;
  indexModule.paths = Module._nodeModulePaths(path.dirname(indexPath));
  require.cache[indexPath] = indexModule;
  indexModule._compile(source, indexPath);
}

start().catch((error) => {
  console.error("Failed to start LinxMD:", error);
  process.exitCode = 1;
});
