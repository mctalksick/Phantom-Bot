const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
const config = require("../config");

function getContextInfo(message) {
  return (
    message?.extendedTextMessage?.contextInfo ||
    message?.imageMessage?.contextInfo ||
    message?.videoMessage?.contextInfo ||
    message?.audioMessage?.contextInfo ||
    message?.documentMessage?.contextInfo ||
    message?.buttonsResponseMessage?.contextInfo ||
    message?.templateButtonReplyMessage?.contextInfo ||
    message?.listResponseMessage?.contextInfo
  );
}

function getViewOnceMedia(quotedMessage) {
  const wrappedMessage =
    quotedMessage?.viewOnceMessageV2Extension?.message ||
    quotedMessage?.viewOnceMessageV2?.message ||
    quotedMessage?.viewOnceMessage?.message;

  if (wrappedMessage) {
    for (const type of ["imageMessage", "videoMessage", "audioMessage"]) {
      if (wrappedMessage[type]) return { type, media: wrappedMessage[type] };
    }
    return null;
  }

  for (const type of ["imageMessage", "videoMessage", "audioMessage"]) {
    const media = quotedMessage?.[type];
    if (media?.viewOnce || quotedMessage?.viewOnce) return { type, media };
  }

  return null;
}

module.exports = {
  name: "vv",
  aliases: ["viewonce", "reveal"],
  description: "Reveal a replied view-once image, video, or audio message",
  category: "utility",
  usage: "vv (reply to a view-once message)",
  handler: async (sock, msg, _args, ctx = {}) => {
    const chatId = msg?.key?.remoteJid;
    if (!chatId) return;

    const reply = (text) =>
      sock.sendMessage(chatId, { text }, { quoted: msg });

    try {
      const contextInfo = getContextInfo(msg?.message);
      const quotedMessage = contextInfo?.quotedMessage;
      if (!quotedMessage || !contextInfo?.stanzaId) {
        const prefix = ctx.prefix || ctx.PREFIX || config.PREFIX || ".";
        return reply(`Reply to a view-once message with ${prefix}vv.`);
      }

      const viewOnce = getViewOnceMedia(quotedMessage);
      if (!viewOnce) {
        return reply("That replied message is not a supported view-once image, video, or audio message.");
      }

      const downloadType = viewOnce.type.replace("Message", "");
      const stream = await downloadContentFromMessage(viewOnce.media, downloadType);
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      const buffer = Buffer.concat(chunks);
      if (!buffer.length) throw new Error("The media download returned no data.");

      const caption = viewOnce.media.caption || "";
      const payload =
        viewOnce.type === "videoMessage"
          ? { video: buffer, caption, mimetype: "video/mp4" }
          : viewOnce.type === "imageMessage"
            ? { image: buffer, caption, mimetype: "image/jpeg" }
            : {
                audio: buffer,
                ptt: true,
                mimetype: "audio/ogg; codecs=opus",
              };

      await sock.sendMessage(chatId, payload, { quoted: msg });
    } catch (error) {
      console.error("[VV] Error processing view-once message:", error);
      await reply(
        `Could not reveal view-once media: ${error.message || "Download error"}`
      );
    }
  },
};
