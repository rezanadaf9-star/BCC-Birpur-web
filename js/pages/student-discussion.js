import { mountShell } from "../shared/shell.js";
import { col, query, where, orderBy, limit, onSnapshot } from "../core/db.js";
import { fn } from "../shared/api.js";
import { toast } from "../shared/ui.js";
import { chatMarkup, drawChat, wireChat } from "../shared/chat-ui.js";
// Group chat screen. ?scope=super15 = the Super 15 group (members only: enforced by Firestore rules and by postDiscussionMessage).
// Without it, this is the class-wide discussion (switched off in the sidebar for now; the page and backend are kept so it can be added back).
const scope =
  new URLSearchParams(location.search).get("scope") === "super15"
    ? "super15"
    : "class";
const { me, content } = await mountShell({
  role: "student",
  active: scope === "super15" ? "super15.html" : "discussion.html",
  title: scope === "super15" ? "Super 15 Group" : "Group Discussion",
  subtitle: "Connecting Center",
});
content.innerHTML = chatMarkup(
  scope === "super15"
    ? {
        title: "Super 15",
        sub: "Group chat for Super 15 members",
        icon: "fa-bolt",
      }
    : {
        title: `Class ${me.student.class_no}`,
        sub: "Everyone in your class can read this",
        icon: "fa-users",
      },
);
wireChat(content, async (text) => {
  try {
    await fn(
      "postDiscussionMessage",
      scope === "super15"
        ? { scope, body: text }
        : { scope, class_no: me.student.class_no, body: text },
    );
  } catch (error) {
    toast(error.message, "err");
    throw error;
  }
});
const q =
  scope === "super15"
    ? query(
        col("discussion_messages"),
        where("scope", "==", "super15"),
        orderBy("created_at", "desc"),
        limit(100),
      )
    : query(
        col("discussion_messages"),
        where("scope", "==", "class"),
        where("class_no", "==", me.student.class_no),
        orderBy("created_at", "desc"),
        limit(100),
      );
onSnapshot(
  q,
  (snap) =>
    drawChat(
      content,
      snap.docs.map((d) => ({ id: d.id, ...d.data() })).reverse(),
      me.id,
    ),
  () => {
    drawChat(content, [], me.id);
    toast(
      scope === "super15"
        ? "Only Super 15 members can open this chat."
        : "The group discussion is not available.",
      "err",
    );
  },
);
