/**
 * Converts any image data URL (PNG, JPEG, WebP) into a genuine PNG file download
 * via an offscreen HTMLCanvasElement, falling back cleanly if canvas export fails.
 */
export async function downloadDataUrlAsPng(
  dataUrl: string,
  filename: string,
): Promise<void> {
  const safeName = filename.toLowerCase().endsWith('.png')
    ? filename
    : `${filename}.png`;

  if (dataUrl.startsWith('data:image/png;')) {
    triggerLinkDownload(dataUrl, safeName);
    return;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image for PNG export.'));
      el.src = dataUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      triggerLinkDownload(dataUrl, safeName);
      return;
    }
    ctx.drawImage(img, 0, 0);
    const pngUrl = canvas.toDataURL('image/png');
    triggerLinkDownload(pngUrl, safeName);
  } catch {
    triggerLinkDownload(dataUrl, safeName);
  }
}

function triggerLinkDownload(href: string, filename: string) {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
