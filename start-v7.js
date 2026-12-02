// Baileys v7 is ESM-only; load it before compiling the existing CommonJS entrypoint.
// This bootstrap also patches the menu image and command handlers without duplicating index.js.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const Module = require("node:module");
const { promisify } = require("node:util");
const execFile = promisify(require("node:child_process").execFile);

function replaceBetween(source, startMarker, endMarker, replacement, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0) throw new Error(`Could not patch ${label}: expected command block not found.`);
  return source.slice(0, start) + replacement + "\n                " + source.slice(end);
}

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
  const prefixConstant = 'const PREFIX = ".";';
  const nameConstant = 'const BOT_NAME = "LinxMD";';
  const pluginDispatch = 'await commands.get(command).execute(sock, msg, args, { sender, isGroup, isOwner, PREFIX, BOT_NAME, query });';
  const legacyPluginMenu = '(customList ? "\\n\\n🧩 *CUSTOM PLUGINS*\\n" + customList : "");';
  if (![imageConstant, menuSend, prefixConstant, nameConstant, pluginDispatch, legacyPluginMenu].every((part) => source.includes(part))) {
    throw new Error("Could not apply startup patches: index.js did not match expected source.");
  }
  source = source
    .replace(imageConstant, 'const LUFFY_IMG = path.join(__dirname, "menu_picture.jpg");')
    .replace(menuSend, 'await sock.sendMessage(sender, { image: fs.readFileSync(LUFFY_IMG), caption: menuCaption });')
    .replace(prefixConstant, 'const runtimeSettings = require("./settings-store");\nlet PREFIX = runtimeSettings.get().prefix;')
    .replace(nameConstant, 'let BOT_NAME = runtimeSettings.get().name;')
    .replace(pluginDispatch, 'await commands.get(command).execute(sock, msg, args, { sender, isGroup, isOwner, PREFIX, BOT_NAME, query, runtimeSettings, setPrefix: (value) => { PREFIX = value; }, setBotName: (value) => { BOT_NAME = value; }, downloadMediaMessage });')
    .replace(legacyPluginMenu, `(() => {
  const plugins = Array.from(new Set(commands.values()));
  const categories = [
    { title: "🖼️ MEDIA & STICKERS", names: ["img", "saudio"] },
    { title: "⚙️ BOT SETTINGS", names: ["settings"] },
    { title: "🧰 UTILITIES", names: ["help", "ping", "poll", "time"] }
  ];
  const sections = categories.map(({ title, names }) => {
    const entries = plugins.filter((plugin) => names.includes(plugin.name.toLowerCase()));
    return entries.length ? title + "\\n" + entries.map((plugin) => "• *." + plugin.name + "* — " + (plugin.description || "")).join("\\n") : "";
  }).filter(Boolean);
  const categorizedNames = new Set(categories.flatMap((category) => category.names));
  const others = plugins.filter((plugin) => !categorizedNames.has(plugin.name.toLowerCase()));
  if (others.length) sections.push("🧩 OTHER PLUGINS\\n" + others.map((plugin) => "• *." + plugin.name + "* — " + (plugin.description || "")).join("\\n"));
  return sections.length ? "\\n\\n" + sections.join("\\n\\n") : "";
})()`);

  // View-once media intentionally cannot be downloaded from a reply quote: WhatsApp
  // omits the original media keys/path. Keep .vv/.vv2 safe and make the limitation clear.
  const viewOnceStart = 'else if (command === "vv" || command === "vv2") {';
  const stickerStart = 'else if (command === "sticker" || command === "s") {';
  const viewOnceReplacement = `else if (command === "vv" || command === "vv2") {
    const quoted = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
    const isViewOnce = Boolean(quoted?.viewOnceMessage || quoted?.viewOnceMessageV2 || quoted?.viewOnceMessageV2Extension);
    if (isViewOnce) {
      return await sock.sendMessage(sender, { text: "View-once media cannot be retrieved by this bot. Please ask the sender to share it as a regular photo, video, or voice note." });
    }
    return await sock.sendMessage(sender, { text: "These commands only support view-once replies, which WhatsApp does not expose for re-download. Ask the sender to share the media normally instead." });
  }
  `;
  source = replaceBetween(source, viewOnceStart, stickerStart, viewOnceReplacement, ".vv/.vv2");

  // Use temporary directories and discover yt-dlp's actual output extension rather than
  // assuming a fixed .mp3/.mp4 filename. Retry transient extractor/network failures.
  const helper = `
 async function downloadMediaWithYtDlp(url, kind) {
   let parsed;
   try { parsed = new URL(url); } catch { throw new Error("Please provide a valid http(s) media URL."); }
   if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("Only http(s) media URLs are supported.");
   const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "linxmd-media-"));
   const outputTemplate = path.join(tempDir, "%(title).80B-%(id)s.%(ext)s");
   const args = ["--no-playlist", "--retries", "3", "--extractor-retries", "3", "--fragment-retries", "3", "--retry-sleep", "http:2", "--max-filesize", "35M", "-o", outputTemplate];
   if (kind === "audio") args.push("-x", "--audio-format", "mp3");
   else args.push("-f", "best[ext=mp4]/best");
   args.push(url);
   try {
     await execFile("yt-dlp", args, { timeout: 180000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
     const files = fs.readdirSync(tempDir).map((name) => path.join(tempDir, name)).filter((file) => fs.statSync(file).isFile());
     if (!files.length) throw new Error("yt-dlp completed without producing a media file.");
     const filePath = files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
     return { buffer: fs.readFileSync(filePath), filePath, tempDir, mimeType: kind === "audio" ? "audio/mpeg" : "video/mp4" };
   } catch (error) {
     fs.rmSync(tempDir, { recursive: true, force: true });
     const detail = String(error.stderr || error.message || "download failed").trim();
     throw new Error("Media download failed: " + detail.slice(-900));
   }
 }
 `;
  const startBotMarker = "async function startBot() {";
  const startBotAt = source.indexOf(startBotMarker);
  if (startBotAt < 0) throw new Error("Could not add media downloader helper: startBot was not found.");
  source = source.slice(0, startBotAt) + helper + "\n" + source.slice(startBotAt);

  const playStart = 'else if (["play", "song", "music", "ytmp3"].includes(command)) {';
  const videoStart = 'else if (["video", "yt", "ytmp4"].includes(command)) {';
  const socialStart = 'else if (["tiktok", "tt", "ig", "insta", "instagram", "fb", "facebook", "dl", "download"].includes(command)) {';
  const lyricsStart = 'else if (command === "lyrics") {';
  source = replaceBetween(source, playStart, videoStart, `else if (["play", "song", "music", "ytmp3"].includes(command)) {
  if (!query) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: ." + command + " <song or URL>" });
  await sock.sendMessage(sender, { text: "🏴‍☠️ Searching & downloading audio... 🎵" });
  let mediaUrl = query;
  let title = "Audio";
  if (!/^https?:\\/\\//i.test(query)) {
    const search = await yts(query);
    const result = search.videos?.[0];
    if (!result?.url) return await sock.sendMessage(sender, { text: "🏴‍☠️ No results found." });
    mediaUrl = result.url;
    title = result.title || title;
  }
  const media = await downloadMediaWithYtDlp(mediaUrl, "audio");
  try { await sock.sendMessage(sender, { audio: media.buffer, mimetype: media.mimeType, fileName: title.replace(/[\\/:*?"<>|]/g, "_") + ".mp3" }); }
  finally { fs.rmSync(media.tempDir, { recursive: true, force: true }); }
}`, ".play/.song/.ytmp3");
  source = replaceBetween(source, videoStart, socialStart, `else if (["video", "yt", "ytmp4"].includes(command)) {
  if (!query) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: ." + command + " <search or URL>" });
  await sock.sendMessage(sender, { text: "🏴‍☠️ Searching & downloading video... 🎬" });
  let mediaUrl = query;
  let title = "Video";
  if (!/^https?:\\/\\//i.test(query)) {
    const search = await yts(query);
    const result = search.videos?.[0];
    if (!result?.url) return await sock.sendMessage(sender, { text: "🏴‍☠️ No results found." });
    mediaUrl = result.url;
    title = result.title || title;
  }
  const media = await downloadMediaWithYtDlp(mediaUrl, "video");
  try { await sock.sendMessage(sender, { video: media.buffer, caption: "🏴‍☠️ " + title }); }
  finally { fs.rmSync(media.tempDir, { recursive: true, force: true }); }
}`, ".video/.ytmp4");
  source = replaceBetween(source, socialStart, lyricsStart, `else if (["tiktok", "tt", "ig", "insta", "instagram", "fb", "facebook", "dl", "download"].includes(command)) {
  if (!query) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: ." + command + " <media URL>" });
  let mediaUrl;
  try { mediaUrl = new URL(query); } catch { return await sock.sendMessage(sender, { text: "🏴‍☠️ Please provide a valid http(s) media URL." }); }
  if (!["http:", "https:"].includes(mediaUrl.protocol)) return await sock.sendMessage(sender, { text: "🏴‍☠️ Only http(s) URLs are supported." });
  await sock.sendMessage(sender, { text: "🏴‍☠️ Downloading media... ⬇️" });
  const media = await downloadMediaWithYtDlp(mediaUrl.toString(), "video");
  try { await sock.sendMessage(sender, { video: media.buffer, caption: "🏴‍☠️ Downloaded by " + BOT_NAME }); }
  finally { fs.rmSync(media.tempDir, { recursive: true, force: true }); }
}`, ".tiktok/.ig/.fb/.dl");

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
