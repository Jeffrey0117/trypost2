// After a deploy, a page that was already open asks the new server for files of the old build and fails
// ("This page couldn't load"). One automatic reload fixes that; a second failure within a minute is a real error.
const KEY = 'tp2-auto-reload';

export function reloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
