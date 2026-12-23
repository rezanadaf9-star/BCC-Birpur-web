// Remembers which practice quizzes this browser has attempted.
const KEY = "bcc-public-attempts";

function readAll() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

function save(quizId, attempt) {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ ...readAll(), [quizId]: attempt }),
    );
  } catch {
    // Storage is blocked: the quiz still works, but is not remembered.
  }
}

export const getAttempt = (quizId) => readAll()[quizId];

export function startAttempt(quizId) {
  const existing = getAttempt(quizId);
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  save(quizId, { id, done: false });
  return id;
}

export function finishAttempt(quizId) {
  const attempt = getAttempt(quizId);
  if (attempt) save(quizId, { ...attempt, done: true });
}
