// A production build carries the same release ID as the API server.
// This module does not cache session, attendance, or student data.
declare const __STARK_BUILD_VERSION__: string;
const build = __STARK_BUILD_VERSION__;
let available = '';
let mutations = 0;
let timer: number | undefined;
const reloadCooldownMs = 5 * 60_000;
const listeners = new Set<() => void>();

export function currentUpdate() { return available; }
export function subscribeToUpdate(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function busy() { return mutations > 0 || !!document.querySelector('[data-reload-busy="true"]'); }
function dirty() {
  if (document.querySelector('[data-reload-dirty="true"]')) return true;
  // Compare live control values as well as component state. Browser autofill
  // and a just-entered draft can precede a React change/commit.
  return [...document.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('[data-reload-value]')].some(control =>
    (control instanceof HTMLInputElement && control.type === 'checkbox' ? String(control.checked) : control.value) !== control.dataset.reloadValue);
}
function editing() {
  // The kiosk's scanner stays focused when empty. Its live data-reload-value
  // still prevents a reload over an incomplete scan.
  return !!document.activeElement?.matches('input:not([data-reload-idle-focus]), select, textarea, [contenteditable="true"]');
}

// A distinct document URL bypasses a retained Home Screen HTML response.
// Preserve route/query/hash state and do not add a browser history entry.
function reloadDocument() {
  const url = new URL(location.href);
  url.searchParams.set('stark_reload',String(Date.now()));
  location.replace(url.href);
}

let verifying = false;
function scheduleUpdate() {
  if (timer !== undefined || verifying || !available) return;
  timer = window.setTimeout(() => {
    timer = undefined;
    void applyUpdate();
  }, 1000);
}

async function applyUpdate() {
  if (!available || verifying) return;
  if (document.hidden || !navigator.onLine) return;
  if (busy() || dirty() || editing()) { scheduleUpdate(); return; }
  const target = available;
  const key = 'stark-auto-reload:' + build + ':' + target;
  // If a rolling deployment or stale HTML returns the same old bundle,
  // retry after a cooldown instead of getting stuck or reloading continuously.
  // No automatic reload if storage is unavailable.
  try {
    const previous = Number(sessionStorage.getItem(key));
    if (previous > 0 && Date.now() - previous < reloadCooldownMs) return;
  } catch { return; }
  verifying = true;
  const controller = new AbortController();
  const deadline = window.setTimeout(() => controller.abort(), 8000);
  try {
    // One last no-DB probe only when about to reload. Do not discard the
    // loaded app if the network has failed since the update was discovered.
    const response = await fetch('/api/v1/version',{cache:'no-store',redirect:'error',signal:controller.signal});
    // Only the headers are needed. Release the response body even if a proxy
    // stalls while streaming it.
    void response.body?.cancel().catch(() => {});
    if (!response.ok || response.headers.get('x-stark-version') !== target) return;
    if (target !== available || document.hidden || busy() || dirty() || editing()) {
      verifying = false;
      scheduleUpdate();
      return;
    }
    sessionStorage.setItem(key,String(Date.now()));
    reloadDocument();
  } catch { /* Retry only after normal API activity reports the update again. */ }
  finally { clearTimeout(deadline); verifying = false; }
}

export async function appFetch(input: string, init?: RequestInit) {
  const mutating = !!init?.method && !['GET','HEAD'].includes(init.method.toUpperCase());
  if (mutating) mutations++;
  try {
    const response = await fetch(input, init);
    const version = response.headers.get('x-stark-version');
    if (build !== 'local' && version && version !== 'local' && version !== build && (response.ok || response.status === 401)) {
      if (version !== available) {
        available = version;
        listeners.forEach(listener => listener());
      }
      scheduleUpdate();
    }
    return response;
  } finally { if (mutating) mutations--; }
}

export function canLeaveDraft() {
  return !busy() && (!dirty() || window.confirm('Discard unsaved changes?'));
}

export function reloadApp() {
  if (busy()) return false;
  if (dirty() && !window.confirm('Reload STARK and discard unsaved changes?')) return true;
  reloadDocument();
  return true;
}

// Resume checks are coalesced: iOS can deliver focus, visibility and pageshow
// in quick succession (and pageshow after back/forward-cache restoration).
export function onResume(action: (event:Event) => void) {
  let lastMono = -Infinity, lastWall = -Infinity;
  const resume = (event:Event) => {
    const mono=performance.now(),wall=Date.now();
    if (document.hidden || (mono-lastMono<1000 && Math.abs(wall-lastWall)<1000)) return;
    lastMono=mono;lastWall=wall;
    action(event);
  };
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('focus', resume);
  window.addEventListener('pageshow', resume);
  window.addEventListener('online', resume);
  return () => {
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('focus', resume);
    window.removeEventListener('pageshow', resume);
    window.removeEventListener('online', resume);
  };
}
