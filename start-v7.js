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

  const viewOncePattern = /else if \(command === "vv" \|\| command === "vv2"\) \{[\s\S]*?\n\s*else if \(command === "sticker"/;
  const viewOnceReplacement = `else if (command === "vv" || command === "vv2") {
    const contextInfo = msg.message.extendedTextMessage?.contextInfo || {};
    const quoted = contextInfo.quotedMessage;
    const unwrapContent = (content) => {
      let current = content;
      for (let depth = 0; current && depth < 6; depth += 1) {
        const nested = current.ephemeralMessage?.message
          || current.viewOnceMessage?.message
          || current.viewOnceMessageV2?.message
          || current.viewOnceMessageV2Extension?.message
          || current.deviceSentMessage?.message;
        if (!nested) break;
        current = nested;
      }
      return current;
    };

    const mediaContent = unwrapContent(quoted);
    const mediaType = mediaContent?.imageMessage ? "image"
      : mediaContent?.videoMessage ? "video"
      : mediaContent?.audioMessage ? "audio"
      : null;
    if (!quoted || !mediaType) {
      return await sock.sendMessage(sender, { text: "🏴‍☠️ Reply to a View-Once photo, video, or voice note with .vv or .vv2." });
    }

    // Keep the original quoted wrapper intact: Baileys needs its media metadata
    // (including directPath/mediaKey) to retrieve view-once media.
    const quotedMessage = {
      key: {
        remoteJid: sender,
        id: contextInfo.stanzaId || msg.key.id,
        fromMe: false,
        ...(contextInfo.participant ? { participant: contextInfo.participant } : {})
      },
      message: quoted
    };
    const buffer = await downloadMediaMessage(quotedMessage, "buffer", {}, { logger: pino({ level: "silent" }) });
    const targetJid = command === "vv2" ? (sock.user.lid || sock.user.id) : sender;
    const caption = "🏴‍☠️ View-Once Unlocked by " + BOT_NAME + "!";
    if (mediaType === "image") await sock.sendMessage(targetJid, { image: buffer, caption });
    else if (mediaType === "video") await sock.sendMessage(targetJid, { video: buffer, caption });
    else await sock.sendMessage(targetJid, { audio: buffer, mimetype: mediaContent.audioMessage.mimetype || "audio/mp4", ptt: Boolean(mediaContent.audioMessage.ptt) });
  }
  else if (command === "sticker"`;
  if (!viewOncePattern.test(source)) {
    throw new Error("Could not patch .vv/.vv2: expected command block was not found in index.js.");
  }
  source = source.replace(viewOncePattern, viewOnceReplacement);

  const translatePattern = /else if \(command === "tr" \|\| command === "translate"\) \{[\s\S]*?\n\s*else if \(command === "weather"/;
  const translateReplacement = `else if (command === "tr" || command === "translate") {
    const lang = args[0] || "en";
    if (!/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(lang)) {
      return await sock.sendMessage(sender, { text: "🏴‍☠️ Use a language code, e.g. reply to a message with .tr sv." });
    }

    const extractText = (content, depth = 0) => {
      if (!content || depth > 6) return "";
      const directText = content.conversation
        || content.extendedTextMessage?.text
        || content.imageMessage?.caption
        || content.videoMessage?.caption
        || content.documentMessage?.caption
        || content.buttonsResponseMessage?.selectedDisplayText
        || content.listResponseMessage?.title
        || content.templateButtonReplyMessage?.selectedDisplayText;
      if (typeof directText === "string" && directText.trim()) return directText.trim();
      const nested = content.ephemeralMessage?.message
        || content.viewOnceMessage?.message
        || content.viewOnceMessageV2?.message
        || content.viewOnceMessageV2Extension?.message
        || content.deviceSentMessage?.message;
      return nested ? extractText(nested, depth + 1) : "";
    };

    const quotedText = extractText(msg.message.extendedTextMessage?.contextInfo?.quotedMessage);
    const typedText = args.slice(1).join(" ").trim();
    const sourceText = typedText || quotedText;
    if (!sourceText) {
      return await sock.sendMessage(sender, { text: "🏴‍☠️ Reply to a text message and send .tr <lang>, or use .tr <lang> <text>." });
    }

    const translateUrl = new URL("https://translate.googleapis.com/translate_a/single");
    translateUrl.searchParams.set("client", "gtx");
    translateUrl.searchParams.set("sl", "auto");
    translateUrl.searchParams.set("tl", lang);
    translateUrl.searchParams.set("dt", "t");
    translateUrl.searchParams.set("q", sourceText);
    const response = await axios.get(translateUrl.toString(), { timeout: 15000 });
    const translated = response.data?.[0]?.map((part) => part?.[0] || "").join("").trim();
    if (!translated) throw new Error("Translation service returned no translated text.");
    await sock.sendMessage(sender, { text: "🌐 Translation (" + lang + "):\\n" + translated });
  }
  else if (command === "weather"`;
  if (!translatePattern.test(source)) {
    throw new Error("Could not patch .tr: expected command block was not found in index.js.");
  }
  source = source.replace(translatePattern, translateReplacement);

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
