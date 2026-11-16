// Contact links are candidate facts, not tailoring decisions.
export function preserveProfileLinks(payload, profile) {
  if (!payload?.candidate) return payload;
  for (const key of ['linkedin', 'github', 'portfolio']) {
    const source = profile?.candidate?.[key];
    const raw = typeof source === 'string' ? source : source?.url;
    if (!raw) continue;
    let url;
    try { url = new URL(raw); } catch { throw new Error(`Your profile ${key} link must be a full HTTP or HTTPS URL.`); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new Error(`Your profile ${key} link must be a public HTTP or HTTPS URL.`);
    }
    payload.candidate[key] = {
      url: url.href,
      display: typeof source?.display === 'string' && source.display.trim()
        ? source.display.trim() : url.href.replace(/^https?:\/\//, '').replace(/\/$/, ''),
    };
  }
  return payload;
}
