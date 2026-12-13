const viewOnceStore = require("../lib/viewOnceStore");
const config = require("../config");

module.exports = {
  name: "vv",
  aliases: ["viewonce", "reveal"],
  description: "Reveal a replied view-once image, video, or audio message",
  category: "utility",
  usage: "vv (reply to a view-once message)",
  handler: async (sock, msg, _args, ctx = {}) => {
    const jid = msg?.key?.remoteJid;
    if (!jid) return;

    const prefix = ctx.prefix || ctx.PREFIX || config.PREFIX || ".";
    const contextInfo =
      msg?.message?.extendedTextMessage?.contextInfo ||
      msg?.message?.imageMessage?.contextInfo ||
      msg?.message?.videoMessage?.contextInfo ||
      msg?.message?.audioMessage?.contextInfo ||
      msg?.message?.documentMessage?.contextInfo ||
      msg?.message?.buttonsResponseMessage?.contextInfo ||
      msg?.message?.templateButtonReplyMessage?.contextInfo;
    const quotedMessage = contextInfo?.quotedMessage;

    if (!quotedMessage) {
      await sock.sendMessage(jid, {
        text: `Reply to a view-once photo, video, or voice message with ${prefix}vv.`,
      }).catch(() => {});
      return;
    }

    try {
      const stanzaId = contextInfo?.stanzaId || null;
      let cached = stanzaId ? viewOnceStore.getViewOnce(stanzaId) : null;

      if (!cached) {
        const data = viewOnceStore.extractViewOnceData(quotedMessage);
        if (!data) {
          await sock.sendMessage(jid, {
            text: "That replied message is not a view-once media message.",
          }).catch(() => {});
          return;
        }
        cached = data;
      }

      await sock.sendMessage(jid, {
        react: { text: "👁️", key: msg.key },
      }).catch(() => {});

      let buffer = cached.buffer;
      if (!buffer) {
        const key = {
          remoteJid: jid,
          id: stanzaId || msg?.key?.id,
          participant: contextInfo?.participant || msg?.key?.participant,
          fromMe: false,
        };
        const quoted = {
          key,
          message: quotedMessage,
        };
        buffer = await viewOnceStore.downloadMediaBuffer(
          cached.media || quotedMessage,
          cached.type,
          key,
          sock,
          quoted
        );
      }

      if (!buffer || !buffer.length) {
        await sock.sendMessage(jid, {
          text: "Could not recover the view-once media. It may have expired.",
        }).catch(() => {});
        return;
      }

      if (cached.type === "image") {
        await sock.sendMessage(jid, {
          image: buffer,
          caption: "👁️ View-once media revealed",
          mimetype: cached.mimetype || "image/jpeg",
        });
      } else if (cached.type === "video") {
        await sock.sendMessage(jid, {
          video: buffer,
          caption: "👁️ View-once media revealed",
        });
      } else {
        await sock.sendMessage(jid, {
          audio: buffer,
          mimetype: cached.mimetype || "audio/ogg; codecs=opus",
          ptt: Boolean(cached.ptt),
        });
      }
    } catch (error) {
      await sock.sendMessage(jid, {
        text: `Could not reveal view-once media: ${error.message || "Download error"}`,
      }).catch(() => {});
    }
  },
};
