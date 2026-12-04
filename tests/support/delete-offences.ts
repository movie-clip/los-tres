// S3.9 (D-21): a demo feed row on /admin/tiendas carries one note, "Un feed de demostración no se puede eliminar.",
// and nothing else on the page offers or names a delete. The note's own span is the one place the word may appear;
// everything else is scanned. A delete control on a demo feed (its button, its test id, its confirmation) is an
// offence. Shared by the page test that scans the seeded page and the unit test that shows the scan can fail.
export const DELETE_NOTE = /<span[^>]*data-testid="source-delete-note">[^<]*<\/span>/g;

export function deleteOffences(page: string): string[] {
  const rest = page.replace(DELETE_NOTE, '');
  return [
    ...(rest.match(/data-testid="(?:source-delete(?:-confirm|-error)?|shop-delete-result)"/g) ?? []),
    ...(rest.match(/(eliminar|borrar|quitar|suprimir|delete|remove)/gi) ?? []),
    ...(rest.match(/href="[^"]*(eliminar|borrar|delete|remove)/gi) ?? []),
  ];
}
