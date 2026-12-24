import { mountShell } from "../shared/shell.js";
import { one } from "../core/db.js";
import {
  articleHtml,
  hydrateEnoteImages,
  wireVideos,
} from "../shared/bcc-enotes-render.js";
import { empty, skeleton } from "../shared/ui.js";
const { content } = await mountShell({
  role: "student",
  active: "enotes.html",
  title: "Study Notes",
  subtitle: "Learning Center",
});
content.innerHTML = skeleton(3);
const id = new URLSearchParams(location.search).get("id") || "";
let a = null,
  body = null;
try {
  [a, body] = await Promise.all([
    one("bcc_enotes_articles", id),
    one("bcc_enotes_articles", id, "content", "body"),
  ]);
} catch (e) {
  a = null;
}
if (!a || !body)
  content.innerHTML = `<section class="card">${empty("fa-book-open-reader", "This study note is not available.")}<p style="text-align:center"><a class="btn ghost" href="enotes.html">All Study Notes</a></p></section>`;
else {
  content.classList.add("bcc-en-reader");
  document.title = `${a.title} · BCC Study Notes`;
  content.innerHTML = `${articleHtml({ ...a, blocks: body.blocks })}<p style="text-align:center"><a class="btn ghost" href="enotes.html"><i class="fa-solid fa-arrow-left"></i> All Study Notes</a></p>`;
  hydrateEnoteImages(content, id, false, true);
  wireVideos(content);
}
