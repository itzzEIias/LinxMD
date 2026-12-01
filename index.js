const QRCode = require("qrcode");
console.info = () => {};
console.warn = () => {};
const _origErr = console.error;
console.error = (...a) => {
    const t = String(a);
    if (t.includes("Bad MAC") || t.includes("Session error") || t.includes("Failed to decrypt") || t.includes("libsignal")) return;
    _origErr(...a);
};
console.info = () => {};
const origLog = console.log; console.log = (...a) => { if (!String(a).includes("Removing old closed session") && !String(a).includes("Closing session")) origLog(...a); };
const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    downloadMediaMessage, jidNormalizedUser, makeCacheableSignalKeyStore
} = require("@whiskeysockets/baileys");
const pino = require("pino");
const qrcode = require("qrcode-terminal");
const { Sticker, StickerTypes } = require("wa-sticker-formatter");
const yts = require("yt-search");
const axios = require("axios");
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const ENC_KEY = crypto.scryptSync(process.env.SESSION_SECRET || "LinxMD-46707664510-SecretKey", "linx-salt", 32);

function encryptAuthFolder(dir) {
    if (!fs.existsSync(dir)) return;
    for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith(".json")) continue;
        const p = path.join(dir, file);
        const raw = fs.readFileSync(p, "utf8");
        if (raw.startsWith("ENC:")) continue;
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv("aes-256-gcm", ENC_KEY, iv);
        const enc = Buffer.concat([cipher.update(raw, "utf8"), cipher.final()]);
        const tag = cipher.getAuthTag();
        fs.writeFileSync(p, "ENC:" + Buffer.concat([iv, tag, enc]).toString("base64"));
    }
}

function decryptAuthFolder(dir) {
    if (!fs.existsSync(dir)) return;
    for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith(".json")) continue;
        const p = path.join(dir, file);
        const raw = fs.readFileSync(p, "utf8");
        if (!raw.startsWith("ENC:")) continue;
        const buf = Buffer.from(raw.slice(4), "base64");
        const iv = buf.subarray(0, 12);
        const tag = buf.subarray(12, 28);
        const data = buf.subarray(28);
        const decipher = crypto.createDecipheriv("aes-256-gcm", ENC_KEY, iv);
        decipher.setAuthTag(tag);
        fs.writeFileSync(p, Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8"));
    }
}
decryptAuthFolder("auth_info_baileys");


const origErr = console.error;
console.error = (...a) => {
    const s = String(a);
    if (!s.includes("Bad MAC") && !s.includes("Session error") && !s.includes("Failed to decrypt")) origErr(...a);
};

const PREFIX = ".";
const BOT_NAME = "LinxMD";
const OWNER_NUMBER = "46707664510";
const MODE_FILE = path.join(__dirname, "mode.json");
let BOT_MODE = "self";
try { if (fs.existsSync(MODE_FILE)) BOT_MODE = JSON.parse(fs.readFileSync(MODE_FILE, "utf8")).mode || "public"; } catch (e) {}
function setBotMode(m) { BOT_MODE = m; fs.writeFileSync(MODE_FILE, JSON.stringify({ mode: m })); }

const LUFFY_IMG = "https://alphacoders.com";
const START_TIME = Date.now();
const msgCache = new Map();
function saveMsgToCache(key, message) {
    if (key?.id && message) {
        msgCache.set(key.id, message);
        if (msgCache.size > 500) msgCache.delete(msgCache.keys().next().value);
    }
}

let announcedOnline = false;

const commands = new Map();
function loadCommands() {
    commands.clear();
    const cmdDir = path.join(__dirname, "commands");
    if (!fs.existsSync(cmdDir)) fs.mkdirSync(cmdDir);
    for (const file of fs.readdirSync(cmdDir).filter(f => f.endsWith(".js"))) {
        try {
            const fullPath = path.join(cmdDir, file);
            delete require.cache[require.resolve(fullPath)];
            const cmd = require(fullPath);
            if (cmd.name && typeof cmd.execute === "function") {
                commands.set(cmd.name.toLowerCase(), cmd);
                if (Array.isArray(cmd.aliases)) {
                    for (const alias of cmd.aliases) commands.set(alias.toLowerCase(), cmd);
                }
            }
        } catch (e) {}
    }
}
loadCommands();

function runYtDlp(args) {
    return new Promise((resolve, reject) => {
        execFile("yt-dlp", args, { maxBuffer: 1024 * 1024 * 50 }, (err, stdout, stderr) => {
            if (err) return reject(new Error(stderr || err.message));
            resolve(stdout.trim());
        });
    });
}

function formatUptime(ms) {
    const s = Math.floor(ms / 1000);
    return Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m " + (s % 60) + "s";
}

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState("auth_info_baileys");
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" })) },
        logger: pino({ level: "silent" }),
        browser: [BOT_NAME, "Chrome", "1.0.0"],
        shouldSyncHistoryMessage: () => false,
        syncFullHistory: false,
        markOnlineOnConnect: false,
        getMessage: async (key) => msgCache.get(key.id) || undefined
    });

    sock.ev.on("creds.update", saveCreds);
    const _origSend = sock.sendMessage.bind(sock);
    sock.sendMessage = async (jid, content, options) => {
        const res = await _origSend(jid, content, options);
        if (res?.key) saveMsgToCache(res.key, res.message);
        return res;
    };


    sock.ev.on("connection.update", async ({ connection, lastDisconnect, qr }) => {
        if (qr) qrcode.generate(qr, { small: true });
        if (connection === "close") {
            announcedOnline = false;
            if (lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut) startBot();
        } else if (connection === "open") {
            console.log("🏴‍☠️ " + BOT_NAME + " (Gear 5 Edition) is online!");
            if (!announcedOnline) {
                announcedOnline = true;
                try {
                    const myJid = jidNormalizedUser(sock.user.lid || sock.user.id); await sock.sendMessage(myJid, {
                        text: "🏴‍☠️ *" + BOT_NAME + " Connected!* 🍖\n\nGear 5 is online and ready.\n⚡ Prefix: *" + PREFIX + "*\n📜 Type *.menu* to view all commands."
                    });
                } catch (e) {}
            }
        }
    });

    sock.ev.on("messages.upsert", async ({ messages, type }) => {
                if (type !== "notify" && type !== "append") return;

        for (const msg of messages) {
            if (!msg.message) continue;

                        let innerMsg = msg.message;
            if (innerMsg?.deviceSentMessage?.message) innerMsg = innerMsg.deviceSentMessage.message;
            if (innerMsg?.ephemeralMessage?.message) innerMsg = innerMsg.ephemeralMessage.message;
            if (innerMsg?.viewOnceMessage?.message) innerMsg = innerMsg.viewOnceMessage.message;
            if (innerMsg?.viewOnceMessageV2?.message) innerMsg = innerMsg.viewOnceMessageV2.message;
            msg.message = innerMsg;
            const text = (
                msg.message.conversation ||
                msg.message.extendedTextMessage?.text ||
                msg.message.imageMessage?.caption ||
                msg.message.videoMessage?.caption ||
                ""
            ).trim();

                        if (!text.startsWith(PREFIX)) continue;
            
            const sender = msg.key.remoteJid;
            const isGroup = sender.endsWith("@g.us");
            const senderJid = msg.key.participant || msg.key.remoteJid;
            const isOwner = msg.key.fromMe || senderJid.includes(OWNER_NUMBER);

            const args = text.slice(PREFIX.length).trim().split(/\s+/);
            const command = (args.shift() || "").toLowerCase();
            const query = args.join(" ");
            if (BOT_MODE === "self" && !msg.key.fromMe) continue;
            if (BOT_MODE === "inbox" && !isOwner && isGroup) continue;
            if (!msg.key.fromMe && BOT_MODE !== "self") await sock.sendMessage(sender, { react: { text: "🏴‍☠️", key: msg.key } }).catch(() => {});


            if (msg.key.fromMe && text.startsWith("🏴‍☠️")) continue;

            try {
                if (["menu", "help", "list"].includes(command)) {
                    const customList = Array.from(new Set(Array.from(commands.values()).map(c => "• *." + c.name + "*"))).join("\n");
                    const menuCaption =
                        "🏴‍☠️ *" + BOT_NAME + " — KING OF THE PIRATES* 🍖\n" +
                        "_\"I'm gonna be King of the Pirates! Shishishi!\"_\n\n" +
                        "👑 *Captain:* +" + OWNER_NUMBER + "\n" +
                        "⚡ *Prefix:* [ " + PREFIX + " ] | *Uptime:* " + formatUptime(Date.now() - START_TIME) + "\n\n" +
                        "🎵 *MUSIC & VIDEO SEARCH*\n" +
                        "• *.play <song>* / *.song* — Search & send MP3\n" +
                        "• *.video <query>* / *.yt* — Search & send MP4\n" +
                        "• *.ytmp3 <url>* — Download YouTube audio\n" +
                        "• *.ytmp4 <url>* — Download YouTube video\n" +
                        "• *.lyrics <song>* — Get song lyrics\n\n" +
                        "📥 *SOCIAL MEDIA DOWNLOADS*\n" +
                        "• *.tiktok <url>* / *.tt* — TikTok video\n" +
                        "• *.ig <url>* / *.insta* — Instagram Reels/Post\n" +
                        "• *.fb <url>* / *.facebook* — Facebook video\n" +
                        "• *.dl <url>* — Universal video downloader\n\n" +
                        "👁️ *VIEW-ONCE & STICKERS*\n" +
                        "• *.vv* — Reveal View-Once in current chat\n" +
                        "• *.vv2* — Reveal View-Once privately to DM\n" +
                        "• *.sticker* / *.s* — Image/Video to Sticker\n" +
                        "• *.toimg* — Sticker back to Image\n\n" +
                        "⚓ *CREW (GROUP) & CHANNEL*\n" +
                        "• *.tagall* / *.hidetag <msg>* — Mention crew\n" +
                        "• *.kick* / *.promote* / *.demote* — Manage crew\n" +
                        "• *.gcstatus <text>* — Group announcement\n" +
                        "• *.cstatus* — Check bot & connection status\n" +
                        "• *.creact <channel_link> <emoji>* — React to channel\n\n" +
                        "🛠️ *SMART TOOLS & FUN*\n" +
                        "• *.tts <lang> <text>* — Text to Voice note\n" +
                        "• *.tr <lang> <text>* — Translate text\n" +
                        "• *.weather <city>* — Live weather\n" +
                        "• *.wiki <topic>* — Wikipedia summary\n" +
                        "• *.qr <text>* — Generate QR code\n" +
                        "• *.calc <math>* — Calculator\n" +
                        "• *.quote* / *.joke* / *.fact* / *.8ball* / *.rps* / *.coin* / *.dice* / *.ship*\n" +
                        "• *.mode <self|inbox|public>* — Switch who can use bot\n• *.ping* / *.alive* / *.runtime* / *.owner* / *.reload*" +
                        (customList ? "\n\n🧩 *CUSTOM PLUGINS*\n" + customList : "");

                    try {
                        await sock.sendMessage(sender, { image: { url: LUFFY_IMG }, caption: menuCaption });
                    } catch (e) {
                        await sock.sendMessage(sender, { text: menuCaption });
                    }
                }
                else if (command === "ping") {
                    const start = Date.now();
                    await sock.sendMessage(sender, { text: "🏴‍☠️ *Gomu Gomu no... Pong!* (" + (Date.now() - start) + "ms)" });
                }
                else if (["alive", "cstatus", "runtime"].includes(command)) {
                    await sock.sendMessage(sender, {
                        text: "🏴‍☠️ *" + BOT_NAME + " Status:* Online ✅\n🍖 *Uptime:* " + formatUptime(Date.now() - START_TIME) + "\n🧩 *Loaded Plugins:* " + commands.size
                    });
                }
                                else if (command === "mode") {
                    if (!isOwner) return;
                    const choice = (args.at(0) || "").toLowerCase();
                    if (!["self", "private", "inbox", "public"].includes(choice)) {
                        return await sock.sendMessage(sender, {
                            text: "🏴‍☠️ *Current Mode:* " + BOT_MODE.toUpperCase() + "\n\nUsage:\n• *.mode self* — Only you\n• *.mode inbox* — You + Private DMs\n• *.mode public* — Everyone (DMs & Groups)"
                        });
                    }
                    const normalized = choice === "private" ? "self" : choice;
                    setBotMode(normalized);
                    await sock.sendMessage(sender, { text: "🏴‍☠️ *LinxMD Mode updated to:* " + normalized.toUpperCase() + " ✅" });
                }
                else if (command === "owner") {
                    await sock.sendMessage(sender, { text: "🏴‍☠️ *Captain:* wa.me/" + OWNER_NUMBER });
                }
                else if (command === "reload" && isOwner) {
                    loadCommands();
                    await sock.sendMessage(sender, { text: "🏴‍☠️ Reloaded custom plugins! Total active: *" + commands.size + "*" });
                }
                else if (["play", "song", "music", "ytmp3"].includes(command)) {
                    if (!query) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: *." + command + " <song name or URL>*" });
                    await sock.sendMessage(sender, { text: "🏴‍☠️ *Searching & downloading audio...* 🎵" });
                    let url = query, title = "Audio";
                    if (!query.startsWith("http")) {
                        const search = await yts(query);
                        const vid = search.videos[0];
                        if (!vid) return await sock.sendMessage(sender, { text: "🏴‍☠️ No results found!" });
                        url = vid.url; title = vid.title;
                    }
                    const outFile = "/tmp/linx_audio_" + Date.now() + ".mp3";
                    await runYtDlp(["--extractor-args", "youtube:player_client=android,web", "-x", "--audio-format", "mp3", "--max-filesize", "25M", "-o", outFile, url]);
                    await sock.sendMessage(sender, { audio: fs.readFileSync(outFile), mimetype: "audio/mpeg", fileName: title + ".mp3" });
                    fs.unlinkSync(outFile);
}
else if (["video", "yt", "ytmp4"].includes(command)) {
if (!query) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: ." + command + " " });
await sock.sendMessage(sender, { text: "🏴‍☠️ Searching & downloading video... 🎬" });
let url = query, title = "Video";
if (!query.startsWith("http")) {
const search = await yts(query);
const vid = search.videos[0];
if (!vid) return await sock.sendMessage(sender, { text: "🏴‍☠️ No results found!" });
url = vid.url; title = vid.title;
}
const outFile = "/tmp/linx_vid_" + Date.now() + ".mp4";
await runYtDlp(["--extractor-args", "youtube:player_client=android,web", "-f", "best[ext=mp4][filesize<30M]/best[ext=mp4]/best", "-o", outFile, url]);
await sock.sendMessage(sender, { video: fs.readFileSync(outFile), caption: "🏴‍☠️ " + title + "" });
fs.unlinkSync(outFile);
}
else if (["tiktok", "tt", "ig", "insta", "instagram", "fb", "facebook", "dl", "download"].includes(command)) {
if (!query || !query.startsWith("http")) return await sock.sendMessage(sender, { text: "🏴‍☠️ Paste a valid link! Example: ." + command + " https://..." });
await sock.sendMessage(sender, { text: "🏴‍☠️ Downloading media... ⬇️" });
const outFile = "/tmp/linx_social_" + Date.now() + ".mp4";
await runYtDlp(["-f", "best[ext=mp4]/best", "--max-filesize", "35M", "-o", outFile, query]);
await sock.sendMessage(sender, { video: fs.readFileSync(outFile), caption: "🏴‍☠️ Downloaded by " + BOT_NAME + "" });
fs.unlinkSync(outFile);
}
else if (command === "lyrics") {
if (!query) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: .lyrics " });
var res = await axios.get((["https:/", "lrclib.net", "api/search?q="].join("/")) + encodeURIComponent(query));
const track = res.data?.[0];
if (!track?.plainLyrics) return await sock.sendMessage(sender, { text: "🏴‍☠️ Lyrics not found!" });
await sock.sendMessage(sender, { text: "🎵 " + track.trackName + " — " + track.artistName + "\n\n" + track.plainLyrics.slice(0, 3500) });
}
else if (command === "vv" || command === "vv2") {
const quoted = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
const viewOnce = quoted?.viewOnceMessageV2?.message || quoted?.viewOnceMessage?.message || quoted?.viewOnceMessageV2Extension?.message || quoted;
if (!viewOnce?.imageMessage && !viewOnce?.videoMessage && !viewOnce?.audioMessage) {
return await sock.sendMessage(sender, { text: "🏴‍☠️ Reply to a View-Once photo, video, or voice note!" });
}
const buffer = await downloadMediaMessage({ message: viewOnce }, "buffer", {}, { logger: pino({ level: "silent" }) });
const targetJid = command === "vv2" ? sock.user.id : sender;
const caption = "🏴‍☠️ View-Once Unlocked by " + BOT_NAME + "!";
if (viewOnce.imageMessage) await sock.sendMessage(targetJid, { image: buffer, caption });
else if (viewOnce.videoMessage) await sock.sendMessage(targetJid, { video: buffer, caption });
else if (viewOnce.audioMessage) await sock.sendMessage(targetJid, { audio: buffer, mimetype: "audio/mp4", ptt: true });
}
else if (command === "sticker" || command === "s") {
const quoted = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
const targetMsg = quoted ? { message: quoted } : msg;
if (!targetMsg.message?.imageMessage && !targetMsg.message?.videoMessage) return await sock.sendMessage(sender, { text: "🏴‍☠️ Send or reply to an image/short video with .sticker!" });
const buffer = await downloadMediaMessage(targetMsg, "buffer", {}, { logger: pino({ level: "silent" }) });
const sticker = new Sticker(buffer, { pack: "LinxMD Crew", author: "Monkey D. Luffy", type: StickerTypes.FULL, quality: 70 });
await sock.sendMessage(sender, await sticker.toMessage());
}
else if (command === "toimg") {
const quoted = msg.message.extendedTextMessage?.contextInfo?.quotedMessage;
if (!quoted?.stickerMessage) return await sock.sendMessage(sender, { text: "🏴‍☠️ Reply to a sticker with .toimg!" });
const buffer = await downloadMediaMessage({ message: quoted }, "buffer", {}, { logger: pino({ level: "silent" }) });
await sock.sendMessage(sender, { image: buffer, caption: "🏴‍☠️ Converted by " + BOT_NAME });
}
else if (["tagall", "hidetag", "gcstatus"].includes(command) && isGroup) {
const meta = await sock.groupMetadata(sender);
const mentions = meta.participants.map(p => p.id);
const body = query || "🏴‍☠️ Attention Straw Hat Crew!";
if (command === "hidetag" || command === "gcstatus") {
await sock.sendMessage(sender, { text: "📢 " + body, mentions });
} else {
const list = mentions.map(m => "⚓ @" + m.split("@").at(0)[0]).join("\n");
await sock.sendMessage(sender, { text: "🏴‍☠️ " + body + "\n\n" + list, mentions });
}
}
else if (["kick", "promote", "demote"].includes(command) && isGroup && isOwner) {
const mentioned = msg.message.extendedTextMessage?.contextInfo?.mentionedJid || [];
const quotedUser = msg.message.extendedTextMessage?.contextInfo?.participant;
const targets = mentioned.length ? mentioned : (quotedUser ? [quotedUser] : []);
if (!targets.length) return await sock.sendMessage(sender, { text: "🏴‍☠️ Tag or reply to a user to " + command + " them!" });
await sock.groupParticipantsUpdate(sender, targets, command === "kick" ? "remove" : command);
await sock.sendMessage(sender, { text: "🏴‍☠️ Done! (" + command + ")" });
}
else if (command === "creact") {
const link = args[0], emoji = args[1] || "❤️";
const match = link?.match(new RegExp("whatsapp\.com/channel/([A-Za-z0-9_-]+)/(\d+)"));
if (!match) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: .creact whatsapp.com 🔥" });
const meta = await sock.newsletterMetadata("invite", match[1]);
await sock.newsletterReactMessage(meta.id, match[2], emoji);
await sock.sendMessage(sender, { text: "🏴‍☠️ Reacted with " + emoji + " to channel post!" });
}
else if (command === "tts") {
const lang = args[0] || "en", ttsText = args.slice(1).join(" ");
if (!ttsText) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: .tts en Hello Straw Hats" });
const u = new URL("https://google.com");
                    u.searchParams.set("ie", "UTF-8");
                    u.searchParams.set("q", ttsText);
                    u.searchParams.set("tl", lang.slice(0, 2));
                    u.searchParams.set("client", "tw-ob");
                    var res = await axios.get(u.toString(), { responseType: "arraybuffer", headers: { "User-Agent": "Mozilla/5.0" } });
                    await sock.sendMessage(sender, { audio: Buffer.from(res.data), mimetype: "audio/mp4", ptt: true });
}
else if (command === "tr" || command === "translate") {
const lang = args[0] || "en", trText = args.slice(1).join(" ");
if (!trText) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: .tr sv Hello friend" });
var res = await axios.get("googleapis.com" + lang + "&dt=t&q=" + encodeURIComponent(trText));
const translated = res.data[0].map(item => item[0]).join("");
await sock.sendMessage(sender, { text: "🌐 Translation (" + lang + "):\n" + translated });
}
else if (command === "weather") {
if (!query) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: .weather Uppsala" });
var res = await axios.get((["https:/", "wttr.in", ""].join("/")) + encodeURIComponent(query) + "?format=%l:+%c+%t+%h+%w");
await sock.sendMessage(sender, { text: "🌤️ Weather: " + res.data });
}
                else if (command === "wiki") {
                    if (!query) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: *.wiki One Piece*" });
                    const wikiUrl = ["https:/", "en.wikipedia.org", "api", "rest_v1", "page", "summary", encodeURIComponent(query)].join("/");
                    var res = await axios.get(wikiUrl, { headers: { "User-Agent": "LinxMD-Bot/1.0 (https://github.com)" } });
                    await sock.sendMessage(sender, { text: "📚 *" + res.data.title + "*\n\n" + res.data.extract });
                }
                else if (command === "qr") {
                    if (!query) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: *.qr hello*" });
                    const buf = await QRCode.toBuffer(query, { width: 500, margin: 2 });
                    await sock.sendMessage(sender, { image: buf, caption: "🏴‍☠️ QR Code for: " + query });
                }
                else if (command === "calc") {
                    if (!query || !/^[0-9+*/().\s%-]+$/.test(query)) return await sock.sendMessage(sender, { text: "🏴‍☠️ Usage: *.calc 25 * 4 + 10*" });
                    await sock.sendMessage(sender, { text: "🧮 *Result:* " + Function("return (" + query + ")")() });
                }
                else if (command === "quote") {
                    const quotes = ["If you do not take risks, you cannot create a future!", "I do not want to conquer anything. I just think the guy with the most freedom in this whole ocean is the Pirate King!", "Power is not determined by your size, but the size of your heart and dreams!"];
                    await sock.sendMessage(sender, { text: "🏴‍☠️ *" + quotes[Math.floor(Math.random() * quotes.length)] + "* — Monkey D. Luffy" });
                }
                else if (command === "joke") {
                    const jokes = ["Why do programmers prefer dark mode? Because light attracts bugs!", "What do you call a pirate who skips class? Captain Hooky!", "Why did Luffy cross the Grand Line? To get to the One Piece!", "What is a skeleton pirate favorite snack? Spare ribs! Yohohoho!"];
                    await sock.sendMessage(sender, { text: "😂 " + jokes[Math.floor(Math.random() * jokes.length)] });
                }
                else if (command === "fact") {
                    const factUrl = ["https:/", "uselessfacts.jsph.pl", "api", "v2", "facts", "random"].join("/");
                    var res = await axios.get(factUrl);
                    await sock.sendMessage(sender, { text: "🧠 *Random Fact:* " + res.data.text });
                }
else if (command === "8ball") {
const answers = ["Yes, definitely! 🏴‍☠️", "Without a doubt!", "Ask again later, I am eating meat 🍖", "My Log Pose says NO ❌", "Shishishi! 100% Yes!"];
await sock.sendMessage(sender, { text: "🎱 " + answers[Math.floor(Math.random() * answers.length)] });
}
else if (command === "coin") await sock.sendMessage(sender, { text: "🪙 Coin landed on: " + (Math.random() < 0.5 ? "Heads" : "Tails") + "" });
else if (command === "dice") await sock.sendMessage(sender, { text: "🎲 You rolled a " + (Math.floor(Math.random() * 6) + 1) + "" });
else if (command === "rps") {
const choices = ["rock", "paper", "scissors"];
await sock.sendMessage(sender, { text: "✊✋✌️ Luffy chose " + choices[Math.floor(Math.random() * 3)].toUpperCase() + "!" });
}
else if (command === "ship") await sock.sendMessage(sender, { text: "💘 Pirate Compatibility: " + Math.floor(Math.random() * 101) + "%" });
else if (commands.has(command)) {
await commands.get(command).execute(sock, msg, args, { sender, isGroup, isOwner, PREFIX, BOT_NAME, query });
}
} catch (err) {
console.error("Error in ." + command + ":", err.message);
await sock.sendMessage(sender, { text: "🏴‍☠️ Error: " + err.message });
}
}
});
}
startBot();

process.on("SIGINT", () => { encryptAuthFolder("auth_info_baileys"); process.exit(0); });
process.on("SIGTERM", () => { encryptAuthFolder("auth_info_baileys"); process.exit(0); });
