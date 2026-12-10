export const DOC_BASE_PATH = "/documentation";

export function docPagePath(id: string): string {
  return `${DOC_BASE_PATH}/${id}`;
}

export function isDocumentationPath(pathname: string): boolean {
  return pathname === DOC_BASE_PATH || pathname.startsWith(`${DOC_BASE_PATH}/`);
}
