const MESSAGES = {
  student:
    "Kindly upload the student's photo with uniform and background. It will provide the best experience for everyone.",
  admin:
    "Kindly upload the admin's professional photo with a clear background. It will provide a better experience for everyone.",
  teacher:
    "Kindly upload the teacher's professional photo with a clear background. It will provide a better experience for everyone.",
};

export function showPhotoReminder(role) {
  document.querySelector(".photo-reminder")?.remove();
  const card = document.createElement("aside");
  card.className = "photo-reminder";
  card.setAttribute("role", "status");
  card.innerHTML = `<p>${MESSAGES[role]}</p><button type="button" class="btn sm">Close</button>`;
  card.querySelector("button").onclick = () => card.remove();
  document.body.append(card);
}
