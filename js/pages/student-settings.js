import { mountShell } from "../shared/shell.js";
import { rows as qrows, col, query, where } from "../core/db.js";
import { fn } from "../shared/api.js";
import * as FB from "../core/firebase-client.js";
import {
  pushSupported,
  pushEnabled,
  enablePush,
  disablePush,
} from "../core/push.js";
import { logout } from "../core/auth.js";
import { $, $$, esc, toast, fmtIST } from "../shared/ui.js";
const { content } = await mountShell({
  role: "student",
  active: "settings.html",
  title: "Settings",
  subtitle: "Appearance and password",
});
content.innerHTML = `<div class="settings-grid"><section class="card"><div class="card-head"><h3>Change password</h3></div><div style="display:grid;gap:12px"><input class="input" id="p1" type="password" placeholder="New password (8+ characters)" autocomplete="new-password"><input class="input" id="p2" type="password" placeholder="Repeat new password" autocomplete="new-password"><p id="m" style="color:var(--red);font-size:13px;min-height:18px"></p><button class="btn y" id="go">Update password</button></div></section>
  <section class="card"><div class="card-head"><h3>Appearance</h3></div><p>Switch between light and dark mode.</p><button class="btn ghost" id="switchAppearance">Switch theme</button></section>
  <section class="card" id="devices"><div class="card-head"><div><h3>Active devices</h3></div></div><div id="dv">Loading…</div></section>
  <section class="card" id="pushc" hidden><div class="card-head"><h3>Notifications on this device</h3></div><button class="btn y" id="pushb"></button></section>
  <section class="card"><button class="btn red" id="lo"><i class="fa-solid fa-right-from-bracket"></i>Log out</button></section></div>`;
$("#switchAppearance").onclick = () => $("#themeBtn").click();
$("#go").onclick = async () => {
  const a = $("#p1").value;
  if (a.length < 8) return ($("#m").textContent = "Use at least 8 characters.");
  if (a !== $("#p2").value)
    return ($("#m").textContent = "The passwords do not match.");
  try {
    await fn("changeMyPassword", { password: a });
    toast("Password updated. Your other devices were signed out.", "ok");
    $("#p1").value = $("#p2").value = "";
    $("#m").textContent = "";
    devices();
  } catch (error) {
    $("#m").textContent = error.message;
  }
};
$("#lo").onclick = logout;

/** A readable device name from the stored browser string ("Mozilla/5.0 (X11; Linux ...") instead of showing the raw text. */
function deviceName(d) {
  const ua = String(d.device_label || "");
  const model = (ua.match(
    /;\s*([^;)]*(?:Pixel|SM-|Galaxy|Redmi|Mi |OnePlus|Vivo|Oppo|Realme|Moto)[^;)]*)/i,
  ) || [])[1];
  if (d.platform === "android")
    return model ? `BCC app · ${model.trim()}` : "BCC app (Android)";
  const os = /Android (\d+)/.test(ua)
    ? `Android ${RegExp.$1}`
    : /iPhone|iPad|iOS/.test(ua)
      ? "iPhone / iPad"
      : /Windows/.test(ua)
        ? "Windows"
        : /Macintosh|Mac OS X/.test(ua)
          ? "Mac"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux|X11/.test(ua)
              ? "Linux"
              : "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "";
  const name = [browser, os].filter(Boolean).join(" on ");
  return model
    ? `${name || "Browser"} · ${model.trim()}`
    : name || (d.platform === "web" ? "Web browser" : "Device");
}
async function devices() {
  const sid = (await FB.auth.currentUser.getIdTokenResult()).claims.bsid;
  const data = (
    await qrows(
      query(
        col("users", FB.auth.currentUser.uid, "sessions"),
        where("revoked_at", "==", null),
      ),
    )
  )
    .map((d) => ({ ...d, is_current: d.id === sid }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  $("#dv").innerHTML = (data || []).length
    ? `<ul class="device-list">${data.map((d) => `<li class="device-row${d.is_current ? " is-current" : ""}"><span class="device-ico" aria-hidden="true"><i class="fa-solid ${d.platform === "web" ? "fa-desktop" : "fa-mobile-screen"}"></i></span><div class="device-main"><b>${esc(deviceName(d))}</b><small>${d.platform === "web" ? "Browser" : "Mobile app"} · Signed in ${fmtIST(d.created_at)}</small></div>${d.is_current ? '<span class="tag g">This device</span>' : `<button class="btn red sm" data-r="${d.id}">Sign out</button>`}</li>`).join("")}</ul>`
    : '<p class="device-empty">No active devices.</p>';
  $$("[data-r]").forEach(
    (b) =>
      (b.onclick = async () => {
        if (!confirm("Sign this device out?")) return;
        let ok = false;
        try {
          ok = (await fn("revokeMySession", { sessionId: b.dataset.r })).ok;
        } catch {}
        toast(
          ok ? "Device signed out." : "Could not sign it out.",
          ok ? "ok" : "err",
        );
        devices();
      }),
  );
}
devices();

pushSupported().then((ok) => {
  if (!ok) return;
  $("#pushc").hidden = false;
  const b = $("#pushb");
  const paint = () => {
    b.textContent = pushEnabled()
      ? "Turn off notifications"
      : "Turn on notifications";
  };
  paint();
  b.onclick = async () => {
    try {
      if (pushEnabled()) {
        await disablePush();
        toast("Notifications turned off.", "ok");
      } else {
        await enablePush();
        toast("Notifications turned on.", "ok");
      }
    } catch (e) {
      toast(e.message, "err");
    }
    paint();
  };
});
