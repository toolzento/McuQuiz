export interface ParsedAdsterraBanner {
  key: string;
  format: 'iframe';
  width: number;
  height: number;
  scriptSrc: string;
}

/**
 * Safely parses an Adsterra `atOptions` iframe banner snippet into strictly
 * validated fields. Rejects arbitrary HTML/JS (e.g. `<script>alert(1)</script>`).
 */
export function parseAdsterraBanner(raw: string | null | undefined): ParsedAdsterraBanner | null {
  if (!raw || typeof raw !== 'string') return null;
  const input = raw.trim();
  if (!input || input.length > 1500) return null;

  const keyMatch = input.match(/['"]?key['"]?\s*:\s*['"]([a-f0-9]{16,64})['"]/i);
  const widthMatch = input.match(/['"]?width['"]?\s*:\s*(\d{2,4})/i);
  const heightMatch = input.match(/['"]?height['"]?\s*:\s*(\d{2,4})/i);
  const srcMatch = input.match(/<script[^>]*\bsrc\s*=\s*['"](https:\/\/[^'"\s<>]+)['"][^>]*>\s*<\/script>/i);

  if (!keyMatch || !srcMatch) return null;

  const key = keyMatch[1];
  const width = widthMatch ? Number(widthMatch[1]) : 728;
  const height = heightMatch ? Number(heightMatch[1]) : 90;
  const scriptSrc = srcMatch[1];

  if (!Number.isFinite(width) || width < 100 || width > 1200) return null;
  if (!Number.isFinite(height) || height < 30 || height > 600) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(scriptSrc);
  } catch {
    return null;
  }
  if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname.includes('.')) return null;

  return {
    key,
    format: 'iframe',
    width,
    height,
    scriptSrc: parsedUrl.toString(),
  };
}

/**
 * Builds a minimal sandboxed iframe HTML document using ONLY validated
 * Adsterra parameters serialized safely (never raw pasted HTML).
 */
export function buildAdsterraSrcDoc(banner: ParsedAdsterraBanner): string {
  const optionsJson = JSON.stringify({
    key: banner.key,
    format: banner.format,
    height: banner.height,
    width: banner.width,
    params: {},
  });
  const escapedSrc = banner.scriptSrc
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  html,body{margin:0;padding:0;background:transparent;overflow:hidden;display:flex;align-items:center;justify-content:center;width:100%;height:100%;}
</style>
</head>
<body>
<script>atOptions = ${optionsJson};</script>
<script data-cfasync="false" src="${escapedSrc}"></script>
</body>
</html>`;
}
