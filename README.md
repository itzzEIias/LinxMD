# LinxMD

LinxMD is a Node.js WhatsApp bot powered by [Baileys](https://github.com/WhiskeySockets/Baileys). It supports media downloads, stickers, group management, text tools, weather and Wikipedia lookup, custom plugins, and several fun commands.

## Features

- YouTube audio and video search/download
- TikTok, Instagram, Facebook, and generic media downloads
- Sticker creation and sticker-to-image conversion
- View-once media recovery in the current chat or your private chat
- Group tagging and participant management
- Weather, Wikipedia, translation, text-to-speech, QR codes, calculators, and lyrics
- Self, inbox, and public bot modes
- Custom JavaScript command plugins loaded from `commands/`

## Requirements

- Node.js 18 or newer
- npm
- `yt-dlp` available in your system `PATH` (required by media-download commands)
- FFmpeg may also be required by `yt-dlp`, depending on the requested format
- A WhatsApp account that can scan a QR code

## Installation

```bash
git clone https://github.com/itzzEIias/LinxMD.git
cd LinxMD
npm install
```

Install `yt-dlp` using your operating system's package manager or Python:

```bash
python3 -m pip install -U yt-dlp
```

Verify that it is available:

```bash
yt-dlp --version
```

## Configuration

LinxMD stores WhatsApp authentication in `auth_info_baileys/`. The folder is encrypted before shutdown with AES-256-GCM when the process receives `SIGINT` or `SIGTERM`.

Set a custom encryption secret before starting the bot:

```bash
export SESSION_SECRET="your-long-random-secret"
```

On Windows PowerShell:

```powershell
$env:SESSION_SECRET="your-long-random-secret"
```

The optional `SESSION_SECRET` protects saved credentials. Keep this value private and use the same value after restarts. If the variable changes, existing encrypted session files cannot be decrypted.

The owner is determined by the `OWNER_NUMBER` value in `index.js`. Replace it with the international number associated with the WhatsApp account that should receive owner-only permissions.

## Start the bot

```bash
npm start
```

For development with automatic restarts:

```bash
npm run dev
```
For pm2 mode run:

```bash
npm install
npm run start:pm2
npm run logs:pm2
```

A QR code will appear in the terminal. Open WhatsApp on your phone, then use **Linked devices > Link a device** and scan the code.

After the first successful connection, a status message is sent to the connected account. Restarting the bot should reuse the saved authentication state instead of requiring another QR scan.

If it is stuck at connecting just restart whatsapp and youll be good!

## Usage

Send commands to a chat or group using the `.` prefix.

```text
.menu
.ping
.alive
.play Blinding Lights
.video One Piece trailer
.ytmp3 https://youtube.com/watch?v=VIDEO_ID
.ytmp4 https://youtube.com/watch?v=VIDEO_ID
.tt https://example.com/social-media-link
.lyrics Shape of You
```

Use `.menu` or `.help` for the complete command list.

## Common commands

| Command | Example | Description |
|---|---|---|
| `.menu` | `.menu` | Show available commands |
| `.play` | `.play Bohemian Rhapsody` | Search and send an MP3 |
| `.video` | `.video ocean documentary` | Search and send an MP4 |
| `.ytmp3` | `.ytmp3 <YouTube URL>` | Download YouTube audio |
| `.ytmp4` | `.ytmp4 <YouTube URL>` | Download YouTube video |
| `.tiktok` | `.tiktok <URL>` | Download a TikTok video |
| `.ig` | `.ig <URL>` | Download an Instagram video or reel |
| `.fb` | `.fb <URL>` | Download a Facebook video |
| `.dl` | `.dl <URL>` | Download compatible media using `yt-dlp` |
| `.lyrics` | `.lyrics Yellow` | Find plain-text lyrics |
| `.sticker` | Reply to media with `.sticker` | Convert an image or short video to a sticker |
| `.toimg` | Reply to a sticker with `.toimg` | Convert a sticker to an image |
| `.vv` | Reply to view-once media with `.vv` | Send the media back to the current chat |
| `.vv2` | Reply to view-once media with `.vv2` | Send the media to the bot account's private chat |
| `.tts` | `.tts en Hello crew` | Generate a voice note |
| `.tr` | `.tr sv Hello friend` | Translate text |
| `.weather` | `.weather Uppsala` | Get current weather |
| `.wiki` | `.wiki One Piece` | Get a Wikipedia summary |
| `.qr` | `.qr hello` | Generate a QR code |
| `.calc` | `.calc 25 * 4 + 10` | Calculate a safe numeric expression |
| `.tagall` | `.tagall Meeting now` | Mention group participants |
| `.hidetag` | `.hidetag Important update` | Send a hidden-mention message |
| `.kick` | Reply to or mention a user, then `.kick` | Remove a group participant |
| `.promote` | Reply to or mention a user, then `.promote` | Promote a group participant |
| `.demote` | Reply to or mention a user, then `.demote` | Demote a group participant |

Owner-only commands include `.mode`, `.reload`, and group participant commands.

## Bot modes

Only the owner can change modes:

```text
.mode self
.mode inbox
.mode public
```

- `self`: Only messages sent from the connected WhatsApp account are processed.
- `inbox`: The owner and private/direct messages can use the bot; group messages are ignored.
- `public`: Commands work in direct chats and groups.

The selected mode is saved in `mode.json`.

## Custom plugins

LinxMD loads JavaScript plugins from `commands/` when it starts. The owner can reload plugins without restarting the bot:

```text
.reload
```

A plugin must export a command name and an `execute` function:

```javascript
module.exports = {
  name: "hello",
  description: "Greet the sender",
  aliases: ["hi"],

  async execute(sock, msg, args, context) {
    await sock.sendMessage(context.sender, {
      text: "Hello, pirate!"
    });
  }
};
```

Place this file in `commands/`, for example `commands/hello.js`, and use:

```text
.hello
.hi
```

## How it works

1. `index.js` loads Baileys and restores or creates authentication state in `auth_info_baileys/`.
2. It creates a WhatsApp socket, displays a QR code for login if needed, and listens for connection updates.
3. Incoming text is inspected for the `.` command prefix.
4. LinxMD determines the sender, whether the message came from a group, whether the sender is the owner, and the current bot mode.
5. Built-in commands are handled in `index.js`; additional plugins are loaded from `commands/` and dispatched through the plugin map.
6. Media commands use `yt-dlp`, YouTube search, or direct message download APIs, then send the resulting file back through Baileys.
7. On shutdown, authentication JSON files are encrypted and subsequent starts decrypt them using `SESSION_SECRET`.

## Development

Run tests:

```bash
npm test
```

Linting is not configured by the package scripts. Run and test commands against a WhatsApp-linked test account before enabling public mode.

## License

MIT
