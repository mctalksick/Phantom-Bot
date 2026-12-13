const fs = require("fs");
const os = require("os");
const path = require("path");
const axios = require("axios");
const yts = require("yt-search");
const config = require("../config");
const { downloadAudio, getInfo } = require("../lib/ytdl");

const YT_API_URL = (process.env.YT_API_URL || "https://knightbotapi.stream").replace(/\/$/, "");
const YT_API_KEY = process.env.YT_API_KEY || "knight";
const MAX_AUDIO_BYTES = 35 * 1024 * 1024;

async function findTrack(query) {
  if (/^https?:\/\/(?:www\.)?(?:youtube\.com|youtu\.be)\//i.test(query)) {
    return { title: "YouTube Audio", url: query };
  }

  try {
    const result = await yts(query);
    if (result?.videos?.length) {
      return result.videos[0];
    }
  } catch (error) {
    console.warn("[Play] YouTube search failed; trying yt-dlp:", error.message);
  }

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

function getAudioFormat(buffer) {
  if (buffer.length >= 12 && buffer.toString("ascii", 4, 8) === "ftyp") {
    return { mimetype: "audio/mp4", extension: "m4a" };
  }
  if (buffer.length >= 3 && (buffer.toString("ascii", 0, 3) === "ID3" ||
      (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0))) {
    return { mimetype: "audio/mpeg", extension: "mp3" };
  }
  if (buffer.length >= 4 && buffer.toString("ascii", 0, 4) === "OggS") {
    return { mimetype: "audio/ogg; codecs=opus", extension: "ogg" };
  }
  if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF") {
    return { mimetype: "audio/wav", extension: "wav" };
  }
  if (buffer.length >= 4 && buffer.readUInt32BE(0) === 0x1a45dfa3) {
    return { mimetype: "audio/webm", extension: "webm" };
  }
  return null;
}

async function downloadWithApi(trackUrl) {
  const response = await axios.get(`${YT_API_URL}/api/download/ytaudio`, {
    params: { apikey: YT_API_KEY, format: "128kbps", url: trackUrl },
    timeout: 45000,
    headers: { Accept: "application/json" },
  });
  const result = response.data?.result || response.data;
  if (!result || response.data?.success === false) {
    throw new Error(response.data?.message || response.data?.error || "YouTube audio API returned no result");
  }

  const downloadUrl = [
    result.download,
    result.dl_url,
    result.dl,
    result.downloadUrl,
    result.download_url,
    result.audio,
    result.url,
  ].find((candidate) => typeof candidate === "string" && /^https:\/\//i.test(candidate));

  if (!downloadUrl) throw new Error("YouTube audio API returned no secure download URL");

  const audioResponse = await axios.get(downloadUrl, {
    responseType: "arraybuffer",
    timeout: 90000,
    maxContentLength: MAX_AUDIO_BYTES,
    maxBodyLength: MAX_AUDIO_BYTES,
    headers: { Accept: "audio/*, application/octet-stream" },
  });
  const buffer = Buffer.from(audioResponse.data);
  const format = getAudioFormat(buffer);
  if (!buffer.length || buffer.length > MAX_AUDIO_BYTES || !format) {
    throw new Error("YouTube audio API returned invalid or unsupported audio");
  }

  return {
    buffer,
    format,
    title: result.title,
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

      let audioBuffer;
      let format;
      let title = track.title || "audio";
      let providerError;
      try {
        const downloaded = await downloadWithApi(track.url);
        audioBuffer = downloaded.buffer;
        format = downloaded.format;
        title = downloaded.title || title;
      } catch (error) {
        providerError = error;
        console.warn("[Play] Audio API failed; falling back to yt-dlp:", error.message);
      }

      if (!audioBuffer) {
        const outputPath = path.join(
          os.tmpdir(),
          `talksick-play-${Date.now()}-${Math.random().toString(36).slice(2)}.m4a`
        );
        let downloadedPath;
        try {
          downloadedPath = await downloadAudio(track.url, outputPath);
          const stat = fs.statSync(downloadedPath);
          if (!stat.size || stat.size > MAX_AUDIO_BYTES) {
            throw new Error("yt-dlp returned empty audio or a file larger than 35 MB");
          }
          audioBuffer = fs.readFileSync(downloadedPath);
          format = getAudioFormat(audioBuffer);
          if (!format) throw new Error("yt-dlp returned an unsupported audio format");
        } catch (error) {
          const message = error.message || "Unknown download error";
          throw new Error(providerError
            ? `Audio API and yt-dlp both failed. Audio API: ${providerError.message}; yt-dlp: ${message}`
            : message);
        } finally {
          if (downloadedPath && fs.existsSync(downloadedPath)) fs.unlinkSync(downloadedPath);
          else if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
        }
      }

      await sock.sendMessage(jid, {
        audio: audioBuffer,
        mimetype: format.mimetype,
        fileName: `${String(title).replace(/[/\\?%*:|"<>]/g, "")}.${format.extension}`,
        ptt: false,
      });

      await sock.sendMessage(jid, {
        react: { text: "✅", key: msg.key },
      }).catch(() => {});
    } catch (error) {
      console.error("[Play] Download failed:", error.message);
      await sock.sendMessage(jid, {
        text: `Could not download this track: ${error.message || "Network or download error"}`,
      }).catch(() => {});
    }
  },
};
