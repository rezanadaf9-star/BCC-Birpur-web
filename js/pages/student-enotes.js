import { mountShell } from "../shared/shell.js";
import { rows as qrows, col, query, where } from "../core/db.js";
import { mountLibrary } from "../shared/bcc-enotes-library.js";
import { empty, skeleton } from "../shared/ui.js";
const { me, content } = await mountShell({
  role: "student",
  active: "enotes.html",
  title: "Study Notes",
  subtitle: "Learning Center",
});
content.innerHTML = skeleton(3);
try {
  // two simple queries: what is public, and what is for students of this class (rules cannot filter a mixed query)
  const A = "bcc_enotes_articles";
  const [pub, mine] = await Promise.all([
    qrows(query(col(A), where("visibility", "==", "public"))),
    qrows(
      query(
        col(A),
        where("class_no", "==", me.student.class_no),
        where("visibility", "==", "students"),
      ),
    ),
  ]);
  const all = [...new Map([...pub, ...mine].map((r) => [r.id, r])).values()];
  content.innerHTML = '<section class="card" id="lib"></section>';
  mountLibrary(
    content.querySelector("#lib"),
    all,
    (r) => `enote.html?id=${encodeURIComponent(r.id)}`,
  );
} catch (error) {
  content.innerHTML = `<section class="card">${empty("fa-triangle-exclamation", "Could not load Study Notes. Check your connection and refresh.")}</section>`;
}
