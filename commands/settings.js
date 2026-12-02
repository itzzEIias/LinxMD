const pino = require("pino");

function unwrap(message) {
  let current = message;
  for (let depth = 0; current && depth < 5; depth += 1) {
    const nested = current.ephemeralMessage?.message || current.deviceSentMessage?.message;
    if (!nested) break;
    current = nested;
  }
  return current;
}

module.exports = {
  name: "settings",
  description: "View and update the bot prefix, name, and profile picture.",
  async execute(sock, msg, args, context) {
    const { sender, isOwner, runtimeSettings, setPrefix, setBotName, downloadMediaMessage } = context;
    if (!isOwner) {
      return sock.sendMessage(sender, { text: "Only the bot owner can change settings." });
    }
    if (!runtimeSettings || typeof runtimeSettings.update !== "function") {
      return sock.sendMessage(sender, { text: "Settings storage is unavailable. Restart the bot after updating the repository." });
    }

    const [option, ...rest] = args;
    const value = rest.join(" ").trim();
    if (!option) {
      const current = runtimeSettings.get();
      return sock.sendMessage(sender, {
        text: `⚙️ *Bot settings*\nPrefix: ${current.prefix}\nName: ${current.name}\n\nUsage:\n.settings prefix <symbol>\n.settings name <new name>\nReply to a regular image with .settings pfp`
      });
    }

    if (option.toLowerCase() === "prefix") {
      if (!value) return sock.sendMessage(sender, { text: "Usage: .settings prefix <symbol> (1–4 non-space characters)." });
      const updated = runtimeSettings.update({ prefix: value });
      setPrefix(updated.prefix);
      return sock.sendMessage(sender, { text: `✅ Prefix updated to *${updated.prefix}*.` });
    }

    if (option.toLowerCase() === "name") {
      if (!value) return sock.sendMessage(sender, { text: "Usage: .settings name <new name>" });
      const updated = runtimeSettings.update({ name: value });
      setBotName(updated.name);
      if (typeof sock.updateProfileName === "function") {
        try {
          await sock.updateProfileName(updated.name);
        } catch (error) {
          console.warn("Could not update WhatsApp profile name:", error.message);
        }
      }
      return sock.sendMessage(sender, { text: `✅ Bot name updated to *${updated.name}*.` });
    }

    if (["pfp", "picture", "avatar"].includes(option.toLowerCase())) {
      const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
      const media = unwrap(quoted);
      if (!media?.imageMessage || quoted?.viewOnceMessage || quoted?.viewOnceMessageV2 || quoted?.viewOnceMessageV2Extension) {
        return sock.sendMessage(sender, { text: "Reply to a regular image (not view-once media) with .settings pfp." });
      }
      const quotedContext = msg.message.extendedTextMessage.contextInfo;
      if (!quotedContext.stanzaId || typeof downloadMediaMessage !== "function") {
        return sock.sendMessage(sender, { text: "I couldn't identify that image. Reply directly to a regular image and try again." });
      }
      const quotedMessage = {
        key: {
          remoteJid: sender,
          id: quotedContext.stanzaId,
          fromMe: false,
          ...(quotedContext.participant ? { participant: quotedContext.participant } : {})
        },
        message: quoted
      };
      const image = await downloadMediaMessage(quotedMessage, "buffer", {}, { logger: pino({ level: "silent" }) });
      if (!Buffer.isBuffer(image) || !image.length || image.length > 5 * 1024 * 1024) {
        return sock.sendMessage(sender, { text: "That image is empty or too large. Please use an image under 5 MB." });
      }
      if (typeof sock.updateProfilePicture !== "function") {
        return sock.sendMessage(sender, { text: "This WhatsApp connection does not support profile-picture updates." });
      }
      await sock.updateProfilePicture(sock.user.id, image);
      return sock.sendMessage(sender, { text: "✅ Bot profile picture updated." });
    }

    return sock.sendMessage(sender, { text: "Unknown setting. Use .settings to see available options." });
  }
};
