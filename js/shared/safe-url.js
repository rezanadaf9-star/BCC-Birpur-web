export function safeWebUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url
      : null;
  } catch {
    return null;
  }
}

export async function openStudyMaterial(item, readFile) {
  const url = item.url
    ? safeWebUrl(item.url)?.href
    : await readFile(item.file_path);
  if (!url) throw new Error("This material link is unavailable.");
  window.open(url, "_blank", "noopener,noreferrer");
}
