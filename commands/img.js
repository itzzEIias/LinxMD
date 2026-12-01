const axios = require("axios");
const sharp = require("sharp");

const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const IMAGE_HOST = "upload.wikimedia.org";
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

module.exports = {
  name: "img",
  description: "Search Wikimedia Commons and send up to five images.",
  async execute(sock, _msg, args, { sender }) {
    const query = args.join(" ").trim();
    if (!query) {
      return sock.sendMessage(sender, { text: "Usage: .img <search query>" });
    }

    const { data } = await axios.get(COMMONS_API, {
      timeout: 15000,
      headers: { "User-Agent": "LinxMD/1.0 (Wikimedia Commons image search)" },
      params: {
        action: "query",
        generator: "search",
        gsrsearch: `filetype:bitmap ${query}`,
        gsrnamespace: 6,
        gsrlimit: 5,
        prop: "imageinfo",
        iiprop: "url",
        iiurlwidth: 1280,
        format: "json",
        formatversion: 2
      }
    });

    const pages = Array.isArray(data?.query?.pages) ? data.query.pages : [];
    const results = pages
      .sort((a, b) => (a.index ?? 999) - (b.index ?? 999))
      .map((page) => ({ title: page.title, url: page.imageinfo?.[0]?.thumburl }))
      .filter((item) => {
        try {
          return item.url && new URL(item.url).hostname === IMAGE_HOST;
        } catch {
          return false;
        }
      })
      .slice(0, 5);

    if (!results.length) {
      return sock.sendMessage(sender, { text: `No Commons images found for “${query}”. Try another search.` });
    }

    let sent = 0;
    for (const [index, item] of results.entries()) {
      try {
        const response = await axios.get(item.url, {
          responseType: "arraybuffer",
          timeout: 20000,
          maxContentLength: MAX_IMAGE_BYTES,
          maxBodyLength: MAX_IMAGE_BYTES,
          headers: { "User-Agent": "LinxMD/1.0 (Wikimedia Commons image search)" }
        });
        const input = Buffer.from(response.data);
        if (!input.length || input.length > MAX_IMAGE_BYTES) continue;
        const image = await sharp(input, { limitInputPixels: 40_000_000 })
          .rotate()
          .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 82 })
          .toBuffer();
        await sock.sendMessage(sender, {
          image,
          caption: `${index + 1}/${results.length}: ${item.title}\nSource: Wikimedia Commons`
        });
        sent += 1;
      } catch (error) {
        console.warn(`.img could not send Commons result ${item.title}:`, error.message);
      }
    }

    if (!sent) {
      await sock.sendMessage(sender, { text: "I found results, but couldn't download any of the images. Please try another search." });
    }
  }
};
