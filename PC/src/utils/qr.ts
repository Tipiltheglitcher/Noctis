import type JsQR from 'jsqr';

/** Chargé seulement quand on lit un QR Code : inutile de ralentir chaque démarrage. */
const loadDecoder = (): Promise<typeof JsQR> => import('jsqr').then((m) => m.default);

export interface PronoteQRPayload {
  jeton: string;
  login: string;
  url: string;
}

export function parsePronoteQRText(raw: string): PronoteQRPayload | null {
  try {
    const parsed = JSON.parse(raw.trim()) as Partial<PronoteQRPayload> | null;
    const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
    if (!parsed || !isText(parsed.jeton) || !isText(parsed.login) || !isText(parsed.url)) return null;
    return { jeton: parsed.jeton, login: parsed.login, url: parsed.url };
  } catch {
    return null;
  }
}

/** Dessine la source à l'échelle voulue, sans jamais déformer l'image (un QR Code étiré est illisible). */
function readQR(
  decode: typeof JsQR,
  canvas: HTMLCanvasElement,
  source: CanvasImageSource,
  width: number,
  height: number
): PronoteQRPayload | null {
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = decode(data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' });
  return code ? parsePronoteQRText(code.data) : null;
}

const fitWithin = (width: number, height: number, max: number) =>
  Math.min(1, max / Math.max(width, height, 1));

/** Lit un QR Code dans une image, ou `null` (image illisible comprise). */
export async function decodeQRFromImageBlob(blob: Blob): Promise<PronoteQRPayload | null> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    const [decode] = await Promise.all([loadDecoder(), img.decode()]);
    const { naturalWidth: width, naturalHeight: height } = img;
    const fit = fitWithin(width, height, 2000);
    const canvas = document.createElement('canvas');
    // Plusieurs échelles : utile pour les petits recadrages comme pour les captures 4K
    for (const scale of [1, 0.7, 0.45, 1.5]) {
      const found = readQR(decode, canvas, img, width * fit * scale, height * fit * scale);
      if (found) return found;
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const SCAN_INTERVAL_MS = 120;
const SCAN_MAX_SIZE = 720;

/**
 * Cherche un QR Code dans un flux vidéo, environ 8 fois par seconde en taille réduite : analyser
 * chaque image en pleine résolution saturait le processeur.
 * @returns Fonction d'arrêt.
 */
export function scanVideoForQR(
  video: HTMLVideoElement,
  onFound: (payload: PronoteQRPayload) => void
): () => void {
  const canvas = document.createElement('canvas');
  let decode: typeof JsQR | null = null;
  loadDecoder().then((loaded) => (decode = loaded), () => {});
  const timer = setInterval(() => {
    if (!decode) return;
    const { videoWidth: width, videoHeight: height } = video;
    if (video.readyState < video.HAVE_CURRENT_DATA || width === 0) return;
    const scale = fitWithin(width, height, SCAN_MAX_SIZE);
    const found = readQR(decode, canvas, video, width * scale, height * scale);
    if (!found) return;
    clearInterval(timer);
    onFound(found);
  }, SCAN_INTERVAL_MS);
  return () => clearInterval(timer);
}
