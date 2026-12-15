function getPairedOwnerNumber(credentials) {
  const jid = credentials?.me?.id;
  if (typeof jid !== "string") return null;

  const match = /^(\d+)(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/i.exec(jid);
  return match?.[1] || null;
}

module.exports = { getPairedOwnerNumber };
