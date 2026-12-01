const axios = require("axios");
const sharp = require("sharp");
const { Sticker, StickerTypes } = require("wa-sticker-formatter");
const { downloadMediaMessage } = require("@whiskeysockets/baileys");
const pino = require("pino");

function unwrap(message) {
  let current = message;
  for (let depth = 0; current && depth < 5; depth += 1) {
    const nested = current.ephemeralMessage?.message
      || current.deviceSentMessage?.message
      || current.viewOnceMessage?.message
      || current.viewOnceMessageV2?.message
      || current.viewOnceMessageV2Extension?.message;
    if (!nested) break;
    current = nested;
  }
  return current;
}

module.exports = {
  name: "saudio",
  description: "Reply to a regular audio message to send it with an audio-themed sticker.",
  async execute(sock, msg, _args, { sender, BOT_NAME }) {
    const context = msg.message?.extendedTextMessage?.contextInfo || {};
    const quoted = context.quotedMessage;
    const media = unwrap(quoted);
    const audio = media?.audioMessage;

    if (!audio) {
      return sock.sendMessage(sender, {
        text: "Reply to a regular audio or voice message with .saudio. Audio cannot be embedded inside WhatsApp stickers, so I send an audio-themed sticker and the audio as separate messages."
      });
    }
    if (quoted?.viewOnceMessage || quoted?.viewOnceMessageV2 || quoted?.viewOnceMessageV2Extension) {
      return sock.sendMessage(sender, { text: "For privacy, .saudio only supports regular audio messages, not view-once media." });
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
    if (!quotedMessage.key.id) {
      return sock.sendMessage(sender, { text: "I couldn't identify the replied-to audio. Please reply directly to a regular audio message." });
    }

    const buffer = await downloadMediaMessage(quotedMessage, "buffer", {}, { logger: pino({ level: "silent" }) });
    const svg = Buffer.from(`<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffb347"/><stop offset="1" stop-color="#ff5e62"/></linearGradient></defs><rect width="512" height="512" rx="96" fill="url(#g)"/><circle cx="256" cy="220" r="112" fill="#fff" fill-opacity=".2"/><path d="M232 154v138a48 48 0 1 1-32-45V187l128-28v105a48 48 0 1 1-32-45V128z" fill="#fff"/><text x="256" y="410" text-anchor="middle" font-family="Arial,sans-serif" font-size="38" font-weight="700" fill="#fff">AUDIO</text></svg>`);
    const image = await sharp(svg).png().toBuffer();
    const sticker = new Sticker(image, {
      pack: `${BOT_NAME || "LinxMD"} Audio`,
      author: BOT_NAME || "LinxMD",
      type: StickerTypes.FULL,
      quality: 80
    });

    await sock.sendMessage(sender, await sticker.toMessage());
    await sock.sendMessage(sender, {
      audio: buffer,
      mimetype: audio.mimetype || "audio/ogg; codecs=opus",
      ptt: Boolean(audio.ptt)
    });
  }
};
