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
  name: "saudio",
  description: "Reply to regular audio to send it alongside an audio-themed sticker.",
  async execute(sock, msg, _args, { sender, BOT_NAME, downloadMediaMessage }) {
    const context = msg.message?.extendedTextMessage?.contextInfo || {};
    const quoted = context.quotedMessage;
    const media = unwrap(quoted);
    const audio = media?.audioMessage;
    if (!audio) {
      return sock.sendMessage(sender, {
        text: "Reply to a regular audio or voice message with .saudio. WhatsApp stickers cannot contain playable audio, so this sends an audio-themed sticker and the original audio as separate messages."
      });
    }
    if (quoted?.viewOnceMessage || quoted?.viewOnceMessageV2 || quoted?.viewOnceMessageV2Extension) {
      return sock.sendMessage(sender, { text: "For privacy, .saudio supports regular audio only, not view-once media." });
    }
    if (!context.stanzaId || typeof downloadMediaMessage !== "function") {
      return sock.sendMessage(sender, { text: "I couldn't identify the quoted audio. Reply directly to a regular audio message and try again." });
    }

    const quotedMessage = {
      key: {
        remoteJid: sender,
        id: context.stanzaId,
        fromMe: false,
        ...(context.participant ? { participant: context.participant } : {})
      },
      message: quoted
    };

    try {
      const audioBuffer = await downloadMediaMessage(quotedMessage, "buffer", {}, { logger: pino({ level: "silent" }) });
      if (!Buffer.isBuffer(audioBuffer) || !audioBuffer.length) {
        throw new Error("The quoted audio download returned no data.");
      }
      const svg = Buffer.from('<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffb347"/><stop offset="1" stop-color="#ff5e62"/></linearGradient></defs><rect width="512" height="512" rx="96" fill="url(#g)"/><circle cx="256" cy="220" r="112" fill="#fff" fill-opacity=".2"/><path d="M232 154v138a48 48 0 1 1-32-45V187l128-28v105a48 48 0 1 1-32-45V128z" fill="#fff"/><text x="256" y="410" text-anchor="middle" font-family="Arial,sans-serif" font-size="38" font-weight="700" fill="#fff">AUDIO</text></svg>');
      const { Sticker, StickerTypes } = require("wa-sticker-formatter");
      const sticker = new Sticker(svg, {
        pack: `${BOT_NAME || "LinxMD"} Audio`,
        author: BOT_NAME || "LinxMD",
        type: StickerTypes.FULL,
        quality: 80
      });
      await sock.sendMessage(sender, await sticker.toMessage());
      await sock.sendMessage(sender, {
        audio: audioBuffer,
        mimetype: audio.mimetype || "audio/ogg; codecs=opus",
        ptt: Boolean(audio.ptt)
      });
    } catch (error) {
      console.error(".saudio failed:", error.message);
      await sock.sendMessage(sender, {
        text: "Couldn't download or send that audio. Make sure it's a regular audio message and that the bot can access it. WhatsApp does not support audio embedded inside sticker files."
      });
    }
  }
};
