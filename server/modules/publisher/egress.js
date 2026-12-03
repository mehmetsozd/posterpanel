// The public IP this machine's Node process uses for outgoing requests — the
// IP Etsy sees for API calls. Note: Node does not use Windows' system proxy
// settings; if the RDP machine relies on a configured proxy rather than being
// the proxy IP itself, this shows the bypass immediately.

const CACHE_MS = 5 * 60 * 1000;
let cache = { at: 0, value: null };

export async function egressIp({ force = false } = {}) {
  if (!force && cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  try {
    const response = await fetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout(8000) });
    const { ip } = await response.json();
    cache = { at: Date.now(), value: { ip, checkedAt: new Date().toISOString() } };
  } catch (error) {
    cache = { at: Date.now(), value: { ip: null, error: error.message, checkedAt: new Date().toISOString() } };
  }
  return cache.value;
}
