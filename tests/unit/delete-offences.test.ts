import { describe, expect, it } from 'vitest';

import messages from '../../messages/es-ES.json';
import { deleteOffences } from '../support/delete-offences';

// The scan admin-source-pages.test.ts runs over the seeded /admin/tiendas page, shown here to fail on a delete
// control. It reads literal strings only: no page, no database (0006 rule 9).

const copy = messages.Admin.Sources;

describe('deleteOffences', () => {
  it('is shown to fail on a delete control on a demo feed: its button, its test id and its confirmation are each an offence', () => {
    const control = '<button type="button" class="x" aria-label="Eliminar feed 3 de Tienda Demo Uno" data-testid="source-delete">Eliminar feed</button>';
    expect(deleteOffences(`<li>${control}</li>`).length).toBeGreaterThanOrEqual(2);
    expect(deleteOffences('<div role="group" data-testid="source-delete-confirm">Sí, eliminar feed</div>')).not.toEqual([]);
    expect(deleteOffences('<form><button>Borrar feed</button></form>')).not.toEqual([]);
    // The demo note alone is let through, so the rule is not "no such word".
    expect(deleteOffences(`<span class="n" data-testid="source-delete-note">${copy.feedDeleteDemoNote}</span>`)).toEqual([]);
  });
});
