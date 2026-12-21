// Apply the saved theme before the browser paints the page.
{
  let theme = "light";
  try {
    if (localStorage.getItem("bcc-theme") === "dark") theme = "dark";
  } catch {
    // Storage may be blocked.
  }
  document.documentElement.dataset.theme = theme;
}
