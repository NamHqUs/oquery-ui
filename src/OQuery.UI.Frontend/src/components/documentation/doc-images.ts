// Resolves a documentation screenshot to its built URL. Vite rewrites each entry at build time, so the
// URL stays correct under the nested /documentation/:pageId routes and the relative build base.
const imageUrls = import.meta.glob<string>("./images/*.png", { eager: true, query: "?url", import: "default" });

const urlByName = new Map(
  Object.entries(imageUrls).map(([path, url]) => [path.slice("./images/".length), url]),
);

export function docImage(name: string): string {
  const url = urlByName.get(name);
  if (!url) throw new Error(`Missing documentation image: ${name}`);
  return url;
}
