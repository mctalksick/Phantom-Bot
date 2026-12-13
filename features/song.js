const fs = require("fs");
const os = require("os");
const path = require("path");
const yts = require("yt-search");
const config = require("../config");
const { downloadAudio } = require("../lib/ytdl");

module.exports = {
  name: "song",
  aliases: ["music", "mp3"],
  description: "Download a song from YouTube",
  category: "download",
  usage: "song <song name or YouTube URL>",
  handler: async (sock, msg, args, ctx = {}) => {
    const jid = msg?.key?.remoteJid;
    if (!jid) return;

    const prefix = ctx.prefix || ctx.PREFIX || config.PREFIX || ".";
    const query = Array.isArray(args) ? args.join(" ").trim() : "";

    if (!query) {
      await sock.sendMessage(jid, {
        text: `*Music Download*\n\nUsage: ${prefix}song <song name or YouTube URL>\nExample: ${prefix}song calm down by rema`,
      }).catch(() => {});
      return;
    }

    await sock.sendMessage(jid, {
      react: { text: "🎵", key: msg.key },
    }).catch(() => {});

    try {
      let track;
      if (/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(query)) {
        track = { title: "YouTube song", url: query };
      } else {
        const result = await yts(query);
        track = result?.videos?.[0];
        if (!track) {
          await sock.sendMessage(jid, { text: "No matching song found." }).catch(() => {});
          return;
        }
      }

      const outputPath = path.join(
        os.tmpdir(),
        `talksick-song-${Date.now()}-${Math.random().toString(36).slice(2)}.m4a`
      );

      const downloadedPath = await downloadAudio(track.url, outputPath);
      const stat = fs.statSync(downloadedPath);
      if (!stat.size) {
        fs.unlinkSync(downloadedPath);
        await sock.sendMessage(jid, { text: "The download returned an empty audio file." }).catch(() => {});
        return;
      }

      await sock.sendMessage(jid, {
        audio: fs.readFileSync(downloadedPath),
        mimetype: "audio/mp4",
        fileName: `${(track.title || "song").replace(/[/\\?%*:|"<>]/g, "")}.m4a`,
        ptt: false,
      });

      fs.unlinkSync(downloadedPath);
      await sock.sendMessage(jid, {
        react: { text: "✅", key: msg.key },
      }).catch(() => {});
    } catch (error) {
      await sock.sendMessage(jid, {
        text: `Song download failed: ${error.message || "Network or download error"}`,
      }).catch(() => {});
    }
  },
};
