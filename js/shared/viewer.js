import { tracked, showLoading, clearLoading } from "./feedback.js";
import { fileBlobUrl, readStoredFile } from "../core/storage.js";
import { esc, toast } from "./ui.js";
import { safeWebUrl } from "./safe-url.js";
import { articleHtml, wireVideos } from "./bcc-enotes-render.js";
/* ---------- what is this item? ----------
   item = { title, source_type, youtube_url, link_url, file_path, file_type, downloadable }  ->  { kind, url, ... } */
const ytId = (u) =>
  (String(u || "").match(
    /(?:youtu\.be\/|v=|embed\/|live\/|shorts\/)([A-Za-z0-9_-]{11})/,
  ) || [])[1];
const driveId = (u) =>
  (
    String(u || "").match(
      /\/d\/([A-Za-z0-9_-]{10,})|[?&]id=([A-Za-z0-9_-]{10,})/,
    ) || []
  )
    .slice(1)
    .find(Boolean);
export const sourceLabel = {
  youtube: "YouTube",
  upload: "Uploaded",
  gdrive: "Google Drive",
  onedrive: "OneDrive",
  link: "Link",
};
export async function classify(it, storageBucket) {
  const youtube = safeWebUrl(it.youtube_url);
  const youtubeHost =
    youtube &&
    [
      "youtu.be",
      "www.youtube.com",
      "youtube.com",
      "m.youtube.com",
      "www.youtube-nocookie.com",
    ].includes(youtube.hostname);
  const videoId = youtubeHost && ytId(youtube.href);
  if (videoId)
    return {
      kind: "youtube",
      url: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&autoplay=1&playsinline=1`,
      open: youtube.href,
    };
  const link = safeWebUrl(it.link_url);
  if (it.link_url && !link)
    return { kind: "error", message: "This content link is unavailable." };
  if (link) {
    const url = link.href;
    if (
      ["drive.google.com", "docs.google.com"].includes(link.hostname) &&
      !link.pathname.includes("/folders/")
    ) {
      const id = driveId(url);
      if (
        link.hostname === "docs.google.com" &&
        /^\/(document|spreadsheets|presentation)\//.test(link.pathname)
      )
        return {
          kind: "embed",
          url: url.replace(/\/(edit|view)[^]*$/, "/preview"),
          open: url,
        };
      if (id)
        return {
          kind: "embed",
          url: `https://drive.google.com/file/d/${id}/preview`,
          open: url,
          dl: `https://drive.google.com/uc?export=download&id=${id}`,
        };
    }
    const office =
      ["1drv.ms", "onedrive.live.com"].includes(link.hostname) ||
      link.hostname.endsWith(".sharepoint.com");
    if (office && /embed|action=embedview/.test(url))
      return { kind: "embed", url, open: url };
    return { kind: "external", url, open: url };
  }
  if (it.file_path) {
    const ext = String(
      it.file_type || it.file_path.split(".").pop(),
    ).toLowerCase();
    const name =
      ((it.title || "file").replace(/[\/\\\x00-\x1f]/g, "").trim() || "file") +
      "." +
      ext;
    if (ext === "docx") return { kind: "docx", name, path: it.file_path };
    let url;
    try {
      url = await fileBlobUrl(it.file_path, storageBucket);
    } catch (e) {
      const code = e && e.code;
      return {
        kind: "error",
        message:
          (e && e.userMessage) ||
          (code === "storage/object-not-found"
            ? "This file is missing from storage. Please ask your teacher to upload it again."
            : code === "storage/unauthorized" ||
                code === "storage/unauthenticated"
              ? "You do not have permission to open this file."
              : "The file could not be loaded. Please try again."),
      };
    }
    const kind =
      ext === "pdf"
        ? "pdf"
        : ["jpg", "jpeg", "png", "webp", "gif"].includes(ext)
          ? "image"
          : "file";
    return { kind, url, dl: url, open: url, name };
  }
  return { kind: "none" };
}
let pdfjs;
const loadPdf = () =>
  (pdfjs ||= new Promise((res, rej) => {
    if (window.pdfjsLib) return res(window.pdfjsLib);
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    s.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      res(window.pdfjsLib);
    };
    s.onerror = () => rej(new Error("pdf"));
    document.head.append(s);
  }));

/** Two-finger (or Ctrl + wheel) zoom from 1x to 4x. One finger keeps scrolling in both directions. */
function pinchZoom(box) {
  let zoom = 1,
    start = null;
  const gap = ([a, b]) =>
    Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  // keep the point under the fingers in place while the content grows
  const zoomTo = (value, clientX, clientY) => {
    const next = Math.min(4, Math.max(1, value));
    const rect = box.getBoundingClientRect();
    const x = clientX - rect.left,
      y = clientY - rect.top;
    const ratio = next / zoom;
    const left = (box.scrollLeft + x) * ratio - x,
      top = (box.scrollTop + y) * ratio - y;
    zoom = next;
    box.style.setProperty("--vw-zoom", zoom);
    box.scrollLeft = left;
    box.scrollTop = top;
  };
  box.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 2) start = { gap: gap(e.touches), zoom };
    },
    { passive: true },
  );
  box.addEventListener(
    "touchmove",
    (e) => {
      if (!start || e.touches.length !== 2) return;
      e.preventDefault();
      const [a, b] = e.touches;
      zoomTo(
        (start.zoom * gap(e.touches)) / start.gap,
        (a.clientX + b.clientX) / 2,
        (a.clientY + b.clientY) / 2,
      );
    },
    { passive: false },
  );
  ["touchend", "touchcancel"].forEach((name) =>
    box.addEventListener(name, (e) => {
      if (e.touches.length < 2) start = null;
    }),
  );
  box.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomTo(zoom - e.deltaY * 0.01, e.clientX, e.clientY);
    },
    { passive: false },
  );
}

/** Full-screen viewer for lectures, notes and homework. Esc or the Back button closes it.
 *  `bare` (notes and homework) has no toolbar: the file sits directly under the global header. */
export async function openViewer(
  item,
  { allowDownload = true, storageBucket, bare = false } = {},
) {
  // Student portal: keep the tapped button busy while the file is being fetched.
  const opener = document.activeElement?.closest?.("button.btn, a.btn");
  const waiting =
    document.documentElement.dataset.role === "student" ? opener : null;
  if (waiting) showLoading(waiting, "Opening…");
  let info;
  try {
    info = await classify(item, storageBucket);
  } finally {
    if (waiting) clearLoading(waiting);
  }
  if (info.kind === "error") return toast(info.message, "err");
  if (info.kind === "none")
    return toast("This item has no file or link attached.", "err");
  const el = document.createElement("div");
  el.className = bare ? "vw vw-bare" : "vw";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  const dl =
    allowDownload &&
    (info.dl ||
      (["pdf", "image", "video", "file"].includes(info.kind) && info.url));
  el.innerHTML = `<div class="vw-bar"><b class="vw-title">${esc(item.title || "")}</b><div class="vw-tools">
    ${info.kind === "image" ? '<button data-z="-" aria-label="Zoom out"><i class="fa-solid fa-magnifying-glass-minus"></i></button><button data-z="+" aria-label="Zoom in"><i class="fa-solid fa-magnifying-glass-plus"></i></button>' : ""}${info.kind === "pdf" ? '<button data-p="-" aria-label="Zoom out"><i class="fa-solid fa-magnifying-glass-minus"></i></button><span class="vw-pg" id="vwpg"></span><button data-p="+" aria-label="Zoom in"><i class="fa-solid fa-magnifying-glass-plus"></i></button>' : ""}
    ${dl ? `<a href="${esc(info.dl || info.url)}" download="${esc(info.name || "")}" target="_blank" rel="noopener" aria-label="Download"><i class="fa-solid fa-download"></i></a>` : ""}${navigator.share && info.open ? '<button data-sh aria-label="Share"><i class="fa-solid fa-share-nodes"></i></button>' : ""}
    ${info.kind === "docx" && allowDownload ? '<button type="button" data-word-download aria-label="Download Word file"><i class="fa-solid fa-download"></i></button>' : ""}${info.open || info.url ? `<a href="${esc(info.open || info.url)}" target="_blank" rel="noopener" aria-label="Open in new tab"><i class="fa-solid fa-arrow-up-right-from-square"></i></a>` : ""}<button data-fs aria-label="Full screen"><i class="fa-solid fa-expand"></i></button><button data-x aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div></div><div class="vw-body" id="vwb"></div>`;
  if (bare) {
    el.querySelector(".vw-bar").remove();
    el.setAttribute("aria-label", item.title || "Document");
  }
  document.body.append(el);
  // Student portal: open below the global header and beside the sidebar, so both stay usable.
  const topbar =
    (bare || document.documentElement.dataset.role === "student") &&
    document.querySelector(".app .topbar");
  const place = () => {
    if (!topbar) return;
    el.style.top = Math.max(0, topbar.getBoundingClientRect().bottom) + "px";
    el.style.left =
      document.querySelector(".app .main").getBoundingClientRect().left + "px";
  };
  place();
  window.addEventListener("resize", place);
  document.body.style.overflow = "hidden";
  const body = el.querySelector("#vwb");
  const close = () => {
    el.remove();
    document.body.style.overflow = "";
    document.removeEventListener("keydown", key);
    window.removeEventListener("popstate", close);
    window.removeEventListener("resize", place);
    if (document.fullscreenElement) document.exitFullscreen?.();
  };
  const key = (e) => {
    if (e.key === "Escape") close();
  };
  document.addEventListener("keydown", key);
  history.pushState({ vw: 1 }, "");
  window.addEventListener("popstate", close, { once: true });
  el.querySelector("[data-x]")?.addEventListener("click", () => {
    window.removeEventListener("popstate", close);
    history.back();
    close();
  });
  el.querySelector("[data-fs]")?.addEventListener("click", () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : el.requestFullscreen?.(),
  );
  el.querySelector("[data-sh]")?.addEventListener("click", () =>
    navigator.share({ title: item.title, url: info.open }).catch(() => {}),
  );
  if (info.kind === "youtube" || info.kind === "embed")
    body.innerHTML = `<iframe src="${esc(info.url)}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  else if (info.kind === "external")
    body.innerHTML = `<div class="vw-msg"><p>This provider does not allow a preview inside BCC.</p><a class="btn y" href="${esc(info.open)}" target="_blank" rel="noopener">Open the link</a></div>`;
  else if (info.kind === "video")
    body.innerHTML = `<video src="${esc(info.url)}" controls autoplay playsinline ${item.downloadable === false ? 'controlsList="nodownload"' : ""}></video>`;
  else if (info.kind === "image") {
    let z = 1;
    body.innerHTML = `<div class="vw-img"><img src="${esc(info.url)}" alt="${esc(item.title || "")}"></div>`;
    const img = body.querySelector("img");
    const set = (v) => {
      z = Math.min(5, Math.max(0.5, v));
      img.style.maxWidth = z === 1 ? "100%" : "none";
      img.style.maxHeight = z === 1 ? "100%" : "none";
      img.style.width = z === 1 ? "auto" : z * 100 + "%";
    };
    el.querySelectorAll("[data-z]").forEach(
      (b) => (b.onclick = () => set(z + (b.dataset.z === "+" ? 0.5 : -0.5))),
    );
    if (!bare) img.ondblclick = () => set(z === 1 ? 2 : 1);
    body.addEventListener(
      "wheel",
      (e) => {
        if (e.ctrlKey && !bare) {
          e.preventDefault();
          set(z + (e.deltaY < 0 ? 0.25 : -0.25));
        }
      },
      { passive: false },
    );
    if (bare) pinchZoom(body.querySelector(".vw-img"));
  } else if (info.kind === "docx") {
    body.classList.add("vw-word");
    body.textContent = "Loading Word document…";
    const download = el.querySelector("[data-word-download]");
    download?.addEventListener("click", async () => {
      download.disabled = true;
      try {
        const link = document.createElement("a");
        link.href = await tracked(fileBlobUrl)(info.path);
        link.download = info.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      } catch {
        toast("Could not download the Word file.", "err");
      } finally {
        download.disabled = false;
      }
    });
    try {
      const blob = await readStoredFile(info.path + ".json");
      const {
        blocks,
        images = [],
        warnings = [],
      } = JSON.parse(await blob.text());
      if (!Array.isArray(blocks)) throw new Error("Missing document preview");
      const resolveImage = (block) => {
        const image = images[block.image_index];
        return image &&
          ["png", "jpeg", "gif", "webp"].includes(image.type) &&
          /^[A-Za-z0-9+/=]+$/.test(image.data)
          ? `data:image/${image.type};base64,${image.data}`
          : "";
      };
      body.innerHTML = articleHtml({ title: item.title, blocks }, resolveImage);
      if (warnings.length) {
        const notice = document.createElement("p");
        notice.className = "vw-load";
        notice.textContent = warnings.join(". ");
        body.append(notice);
      }
      wireVideos(body);
    } catch (e) {
      const reason =
        e?.userMessage && e.code !== "storage/object-not-found"
          ? e.userMessage
          : e?.code === "storage/unauthorized" ||
              e?.code === "storage/unauthenticated"
            ? "You do not have permission to open this file."
            : e?.code === "storage/object-not-found"
              ? "No preview was saved for this Word file. Please ask your teacher to upload it again."
              : "Could not load the Word preview.";
      body.innerHTML = `<p class="vw-load">${reason}</p>`;
    }
  } else if (info.kind === "pdf") {
    body.innerHTML =
      '<div class="vw-pdf" id="vwp"><p class="vw-load">Loading document…</p></div>';
    const wrap = body.querySelector("#vwp");
    let scale = 1,
      pdf,
      rendered = 0;
    try {
      const lib = await loadPdf();
      pdf = await lib.getDocument({ url: info.url, isEvalSupported: false })
        .promise;
      const pages = el.querySelector("#vwpg");
      if (pages)
        pages.textContent = `${pdf.numPages} page${pdf.numPages > 1 ? "s" : ""}`;
      const draw = async () => {
        wrap.innerHTML = "";
        const w = Math.min(wrap.clientWidth - 24, 1100) * scale,
          dpr = Math.min(devicePixelRatio || 1, bare ? 3 : 2);
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i),
            vp0 = page.getViewport({ scale: 1 }),
            vp = page.getViewport({ scale: w / vp0.width });
          const c = document.createElement("canvas");
          c.width = vp.width * dpr;
          c.height = vp.height * dpr;
          c.style.width = bare
            ? `calc(${vp.width}px * var(--vw-zoom, 1))`
            : vp.width + "px";
          c.style.height = bare ? "auto" : vp.height + "px";
          wrap.append(c);
          await page.render({
            canvasContext: c.getContext("2d"),
            viewport: page.getViewport({ scale: vp.scale * dpr }),
          }).promise;
        }
      };
      el.querySelectorAll("[data-p]").forEach(
        (b) =>
          (b.onclick = () => {
            scale = Math.min(
              3,
              Math.max(0.5, scale + (b.dataset.p === "+" ? 0.25 : -0.25)),
            );
            draw();
          }),
      );
      if (bare) pinchZoom(wrap);
      await draw();
    } catch {
      body.innerHTML = `<iframe src="${esc(info.url)}"></iframe>`;
    } // fallback: the browser's own PDF viewer
  } else
    body.innerHTML = `<div class="vw-msg"><p>This file type cannot be previewed.</p><a class="btn y" href="${esc(info.dl || info.url)}" target="_blank" rel="noopener">Download / open</a></div>`;
  return { close };
}
