const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { execFile } = require("node:child_process");
const sharp = require("sharp");
const pino = require("pino");
const runFile = promisify(execFile);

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
  description: "View and update the bot prefix, display name, and profile picture.",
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
        text: `⚙️ *Bot settings*\nPrefix: ${current.prefix}\nBot display name: ${current.name}\n\nUsage:\n.settings prefix <symbol>\n.settings name <new bot display name>\nReply to a regular image or video with .settings pfp`
      });
    }

    if (option.toLowerCase() === "prefix") {
      if (!value) return sock.sendMessage(sender, { text: "Usage: .settings prefix <symbol> (1–4 non-space characters)." });
      const updated = runtimeSettings.update({ prefix: value });
      setPrefix(updated.prefix);
      return sock.sendMessage(sender, { text: `✅ Command prefix updated to *${updated.prefix}*.` });
    }

    if (option.toLowerCase() === "name") {
      if (!value) return sock.sendMessage(sender, { text: "Usage: .settings name <new bot display name>" });
      const updated = runtimeSettings.update({ name: value });
      setBotName(updated.name);
      // This is the bot's display/branding name used by commands, not the linked
      // WhatsApp account profile name.
      return sock.sendMessage(sender, { text: `✅ Bot display name updated to *${updated.name}*.` });
    }

    if (["pfp", "picture", "avatar"].includes(option.toLowerCase())) {
      const contextInfo = msg.message?.extendedTextMessage?.contextInfo || {};
      const quoted = contextInfo.quotedMessage;
      const media = unwrap(quoted);
      const isViewOnce = Boolean(quoted?.viewOnceMessage || quoted?.viewOnceMessageV2 || quoted?.viewOnceMessageV2Extension);
      const mediaType = media?.imageMessage ? "image" : media?.videoMessage ? "video" : null;
      if (!mediaType || isViewOnce) {
        return sock.sendMessage(sender, { text: "Reply to a regular image or video (not view-once media) with .settings pfp." });
      }
      if (!contextInfo.stanzaId || typeof downloadMediaMessage !== "function") {
        return sock.sendMessage(sender, { text: "I couldn't identify that media. Reply directly to a regular image or video and try again." });
      }

      const quotedMessage = {
        key: {
          remoteJid: sender,
          id: contextInfo.stanzaId,
          fromMe: false,
          ...(contextInfo.participant ? { participant: contextInfo.participant } : {})
        },
        message: quoted
      };
      const mediaBuffer = await downloadMediaMessage(quotedMessage, "buffer", {}, { logger: pino({ level: "silent" }) });
      if (!Buffer.isBuffer(mediaBuffer) || !mediaBuffer.length || mediaBuffer.length > 30 * 1024 * 1024) {
        return sock.sendMessage(sender, { text: "That media is empty or too large. Please use a file under 30 MB." });
      }

      let imageBuffer;
      if (mediaType === "image") {
        imageBuffer = await sharp(mediaBuffer, { limitInputPixels: 40_000_000 })
          .rotate()
          .resize(640, 640, { fit: "cover" })
          .jpeg({ quality: 85 })
          .toBuffer();
      } else {
        const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "linxmd-pfp-"));
        const inputPath = path.join(tempDir, "input-video");
        const framePath = path.join(tempDir, "frame.jpg");
        try {
          fs.writeFileSync(inputPath, mediaBuffer, { flag: "wx" });
          await runFile("ffmpeg", [
            "-nostdin", "-v", "error", "-i", inputPath,
            "-frames:v", "1", "-vf", "scale=640:640:force_original_aspect_ratio=increase,crop=640:640",
            "-q:v", "3", "-y", framePath
          ], { timeout: 30000, maxBuffer: 1024 * 1024, windowsHide: true });
          imageBuffer = await sharp(fs.readFileSync(framePath), { limitInputPixels: 40_000_000 })
            .jpeg({ quality: 85 })
            .toBuffer();
        } catch (error) {
          if (error.code === "ENOENT") {
            return sock.sendMessage(sender, { text: "Video profile pictures need FFmpeg installed and available on PATH. Install FFmpeg, restart the bot, and try again." });
          }
          throw new Error("Couldn't extract a frame from that video. Try a different video or use an image instead.");
        } finally {
          fs.rmSync(tempDir, { recursive: true, force: true });
        }
      }

      if (!imageBuffer?.length || imageBuffer.length > 5 * 1024 * 1024) {
        return sock.sendMessage(sender, { text: "The processed profile picture is too large. Please use another image or video." });
      }
      if (typeof sock.updateProfilePicture !== "function") {
        return sock.sendMessage(sender, { text: "This WhatsApp connection does not support profile-picture updates." });
      }
      await sock.updateProfilePicture(sock.user.id, imageBuffer);
      return sock.sendMessage(sender, { text: `✅ Bot profile picture updated${mediaType === "video" ? " using the video's first frame" : ""}.` });
    }

    return sock.sendMessage(sender, { text: "Unknown setting. Use .settings to see available options." });
  }
};
