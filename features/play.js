const fs = require("fs");
const os = require("os");
const path = require("path");
const yts = require("yt-search");
const config = require("../config");
const { downloadAudio, getInfo } = require("../lib/ytdl");

async function findTrack(query) {
  try {
    const result = await yts(query);
    if (result && result.videos && result.videos.length) {
      return result.videos[0];
    }
  } catch {}

  const info = await getInfo(`ytsearch1:${query}`);
  if (!info) return null;

  return {
    title: info.title,
    url: info.webpage_url || info.original_url || `https://www.youtube.com/watch?v=${info.id}`,
    timestamp: info.duration ? `${Math.floor(info.duration / 60)}:${String(info.duration % 60).padStart(2, "0")}` : "Unknown",
    author: { name: info.uploader || "Unknown" },
    views: info.view_count,
  };
}

module.exports = {
  name: "play",
  description: "Play audio from YouTube",
  category: "download",
  usage: "play <song name>",
  handler: async (sock, msg, args, ctx = {}) => {
    const jid = msg?.key?.remoteJid;
    if (!jid) return;

    const prefix = ctx.prefix || ctx.PREFIX || config.PREFIX || ".";
    const query = Array.isArray(args) ? args.join(" ").trim() : "";

    if (!query) {
      await sock.sendMessage(jid, {
        text: `*Music Player*\n\nUsage: ${prefix}play <song name>\nExample: ${prefix}play calm down by rema`,
      }).catch(() => {});
      return;
    }

    await sock.sendMessage(jid, {
      react: { text: "🔍", key: msg.key },
    }).catch(() => {});

    try {
      const track = await findTrack(query);
      if (!track) {
        await sock.sendMessage(jid, { text: "No results found on YouTube." }).catch(() => {});
        return;
      }

      const outputPath = path.join(
        os.tmpdir(),
        `talksick-play-${Date.now()}-${Math.random().toString(36).slice(2)}.m4a`
      );

      let downloadedPath;
      try {
        downloadedPath = await downloadAudio(track.url, outputPath);
      } catch (error) {
        await sock.sendMessage(jid, {
          text: `Could not download the audio: ${error.message || "Unknown download error"}`,
        }).catch(() => {});
        return;
      }

      const stat = fs.statSync(downloadedPath);
      if (!stat.size) {
        fs.unlinkSync(downloadedPath);
        await sock.sendMessage(jid, { text: "The audio download returned an empty file." }).catch(() => {});
        return;
      }

      await sock.sendMessage(jid, {
        audio: fs.readFileSync(downloadedPath),
        mimetype: "audio/mp4",
        fileName: `${track.title || "audio"}.m4a`,
        ptt: false,
      });

      fs.unlinkSync(downloadedPath);
      await sock.sendMessage(jid, {
        react: { text: "✅", key: msg.key },
      }).catch(() => {});
    } catch (error) {
      await sock.sendMessage(jid, {
        text: `Could not process this track: ${error.message || "Network or download error"}`,
      }).catch(() => {});
    }
  },
};
