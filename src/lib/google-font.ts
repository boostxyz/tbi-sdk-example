/**
 * Fetches a TrueType subset of a Google font, holding only the characters in
 * `text`, for `ImageResponse` (it reads TTF, OTF and WOFF, not the WOFF2 the
 * site itself loads). The share image is generated at build time, so this
 * runs once per build.
 *
 * @param family Google Fonts family and weight, e.g. `"Unbounded:wght@800"`.
 */
export async function googleFont(family: string, text: string): Promise<ArrayBuffer> {
  const cssUrl = `https://fonts.googleapis.com/css2?family=${family}&text=${encodeURIComponent(text)}`;
  const css = await fetch(cssUrl).then((res) => res.text());
  const fontUrl = css.match(/src: url\((.+?)\) format\('(?:opentype|truetype)'\)/)?.[1];
  if (!fontUrl) throw new Error(`Google Fonts returned no TrueType file for ${family}`);
  const font = await fetch(fontUrl);
  if (!font.ok) throw new Error(`Downloading ${family} failed with HTTP ${font.status}`);
  return font.arrayBuffer();
}
