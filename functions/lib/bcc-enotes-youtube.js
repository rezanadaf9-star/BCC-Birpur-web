"use strict";
// Strict YouTube URL parser for eNotes. Accepts only real YouTube hosts and an 11-character video id.
// Supported: youtube.com/watch?v=ID, youtu.be/ID, youtube.com/shorts/ID, youtube.com/embed/ID, youtube.com/live/ID (also www./m. hosts).
// Rejected: look-alike domains (youtube.com.evil.com, notyoutube.com, you-tube.com), malformed ids, other schemes, credentials in the URL, any non-URL text.
const HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);
const ID = /^[A-Za-z0-9_-]{11}$/;
function parseYouTube(input) {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (!raw || raw.length > 300 || /\s/.test(raw)) return null;
  let u;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : "https://" + raw);
  } catch (e) {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;
  let id = null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (host.endsWith("youtu.be")) id = parts[0] || null;
  else if (parts[0] === "watch") id = u.searchParams.get("v");
  else if (["shorts", "embed", "live", "v"].includes(parts[0]))
    id = parts[1] || null;
  if (!id || !ID.test(id)) return null;
  return {
    id,
    watch: `https://www.youtube.com/watch?v=${id}`,
    embed: `https://www.youtube-nocookie.com/embed/${id}`,
    thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
}
module.exports = { parseYouTube, ID };
