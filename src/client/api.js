// Calls to this app's own server (/api/...). Nothing here talks to any other site.

async function readJson(res) {
  let data;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) throw new Error((data && data.message) || `HTTP ${res.status}`);
  return data;
}

const get = async (path) => readJson(await fetch(path));
const post = async (path, body) =>
  readJson(await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) }));

export const state = (dateKey) => get(dateKey ? `/api/state?date=${encodeURIComponent(dateKey)}` : "/api/state");
export const word = (body) => post("/api/word", body);
export const hint = (body) => post("/api/hint", body);
export const finish = (body) => post("/api/finish", body);
export const saveTime = (dateKey, activeMs) => post("/api/time", { dateKey, activeMs });
export const savePrefs = (body) => post("/api/prefs", body);
export const seen = (kind, key) => post("/api/seen", { kind, key });
export const stats = () => get("/api/stats");
export const archive = () => get("/api/archive");
export const leaderboard = (dateKey) => get(`/api/leaderboard?date=${encodeURIComponent(dateKey)}`);
export const postResult = (dateKey) => post("/api/post-result", { dateKey });
export const flair = (enabled) => post("/api/flair", { enabled });
export const teaser = () => get("/api/teaser");
