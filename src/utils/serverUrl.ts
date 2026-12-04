export const CURRENT_SHARED_SERVER_URL =
  'https://ais-pre-dmp54hjuolalldnduyafsi-337377009373.asia-east1.run.app';

export const DEPRECATED_SERVER_URLS = new Set<string>([
  'https://ais-pre-qjrxsvawvlqqfnndhqxwm3-491326563806.asia-northeast1.run.app',
]);

export function normalizeServerBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/^['"]+|['"]+$/g, '');
  if (!trimmed) return '';
  let withScheme = trimmed;
  if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(withScheme)) {
    const isLocalOrIp =
      /^(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(
        withScheme
      ) || /^[^/]+:\d+(\/|$)/.test(withScheme);
    withScheme = `${isLocalOrIp ? 'http' : 'https'}://${withScheme}`;
  }
  try {
    const parsed = new URL(withScheme);
    let pathname = parsed.pathname.replace(/\/+$/, '');
    pathname = pathname
      .replace(/\/index\.html$/i, '')
      .replace(/\/api(\/.*)?$/i, '')
      .replace(/\/(healthz?|ws)$/i, '')
      .replace(/\/(login|dashboard|queue|order|finance|audit|settings)$/i, '')
      .replace(/\/+$/, '');
    return `${parsed.origin}${pathname}`;
  } catch {
    return withScheme.replace(/\/+$/, '');
  }
}

export function buildHealthEndpointUrl(baseUrl: string): string {
  const normalized = normalizeServerBaseUrl(baseUrl);
  return normalized ? `${normalized}/api/health` : '/api/health';
}

export function migrateStoredServerUrl(
  rawSaved: string | null,
  isStandalone: boolean,
  defaultApkUrl: string
): { resolvedUrl: string; migrated: boolean } {
  const fallback = isStandalone ? normalizeServerBaseUrl(defaultApkUrl) : '';
  if (rawSaved === null || rawSaved.trim() === '') {
    return { resolvedUrl: fallback, migrated: false };
  }
  const normalized = normalizeServerBaseUrl(rawSaved);
  if (!normalized || DEPRECATED_SERVER_URLS.has(normalized)) {
    return { resolvedUrl: fallback, migrated: true };
  }
  return { resolvedUrl: normalized, migrated: false };
}

export function formatHealthHttpError(status: number, targetBase: string): string {
  if (status === 404) {
    if (/ais-(pre|dev)-[^/]+\.run\.app/i.test(targetBase)) {
      return 'Server merespons HTTP 404 pada /api/health. URL Shared App belum dipublikasikan (klik Share App di AI Studio) atau sudah kedaluwarsa — periksa URL server terbaru atau IP lokal workshop.';
    }
    if (targetBase) {
      return 'Server merespons HTTP 404 pada /api/health. Pastikan URL mengarah ke backend ReShoes (server aktif di port 3000/8080), bukan halaman statis.';
    }
    return 'Endpoint /api/health merespons HTTP 404. Pastikan backend ReShoes aktif (npm run dev / npm start).';
  }
  return `Server merespons HTTP ${status} pada /api/health. Pastikan URL mengarah ke server ReShoes.`;
}
