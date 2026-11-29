export interface AuthCredentials {
  token: string;
  csrfToken: string;
}

let activeCreds: AuthCredentials | null = null;

export function setApiCredentials(creds: AuthCredentials | null) {
  activeCreds = creds;
}

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.VITE_API_URL ||
  ''
)
  .trim()
  .replace(/\/+$/, '');

function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path;
}

export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (activeCreds) {
    headers['Authorization'] = `Bearer ${activeCreds.token}`;
    headers['X-CSRF-Token'] = activeCreds.csrfToken;
  }

  const res = await fetch(resolveApiUrl(path), {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  let data: any = {};
  let parsedJson = false;
  try {
    data = text ? JSON.parse(text) : {};
    parsedJson = Boolean(text);
  } catch {
    data = {};
  }

  if (!res.ok) {
    let message = data.error;
    if (!message) {
      if (res.status === 404 && !parsedJson) {
        message =
          'Service API introuvable (404). Déployez sur Render en tant que Web Service Node.js ou configurez le proxy /api/* (ou VITE_API_BASE_URL) vers votre serveur backend Render.';
      } else if (text && !contentType.includes('text/html')) {
        message = text;
      } else {
        message = `Erreur serveur (${res.status})`;
      }
    }
    const err = new Error(message) as Error & {
      status?: number;
      data?: any;
    };
    err.status = res.status;
    err.data = data;
    throw err;
  }

  if (text && !parsedJson && contentType.includes('text/html')) {
    throw new Error(
      'Réponse HTML inattendue reçue au lieu de l’API JSON. Vérifiez que le backend Node.js est actif et que le routage /api/* ne renvoie pas index.html.'
    );
  }

  return data as T;
}

export async function downloadAuthenticatedFile(path: string, fallbackFilename: string) {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (activeCreds) {
    headers['Authorization'] = `Bearer ${activeCreds.token}`;
    headers['X-CSRF-Token'] = activeCreds.csrfToken;
  }

  const res = await fetch(resolveApiUrl(path), { method: 'GET', headers });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Téléchargement impossible.');
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : fallbackFilename;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function fetchAuthenticatedBlob(
  path: string
): Promise<{ blob: Blob; contentType: string; filename: string }> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (activeCreds) {
    headers['Authorization'] = `Bearer ${activeCreds.token}`;
    headers['X-CSRF-Token'] = activeCreds.csrfToken;
  }

  const res = await fetch(resolveApiUrl(path), { method: 'GET', headers });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Chargement du document impossible.');
  }

  const blob = await res.blob();
  const contentType = res.headers.get('content-type') || blob.type || 'application/octet-stream';
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : 'document';

  return { blob, contentType, filename };
}
