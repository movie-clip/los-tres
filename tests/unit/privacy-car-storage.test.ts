import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'use-intl/core';
import { describe, expect, it } from 'vitest';

import { PrivacyContent } from '@/app/(public)/privacidad/content';
import type { OwnerIdentity } from '@/config/owner';

import messages from '../../messages/es-ES.json';

// S5.8 follow-ups (D-18, D-22): the privacy page says the selected car is kept in the visitor's own browser,
// under a heading that names local storage too.

const SITE = 'Sitio de Prueba';
const OWNER: OwnerIdentity = {
  name: 'Titular de Prueba S.L.',
  nif: 'B00000000',
  address: 'Calle Falsa 123, 28000 Madrid',
  contactEmail: 'contacto@example.test',
  registry: null,
};

// The ruled wording, typed out: the message file is not the oracle for itself. S19.9 D-13 (option B) replaced
// the D-18 text with the recent cars and the compare picks (US-19.9 § Privacy text); S20.3 D-19 reworded its last
// sentence, because the header shows no word "Quitar" any more.
const D18 =
  `${SITE} no instala cookies en el navegador de los visitantes, por eso no verás ningún aviso de cookies. ` +
  'Guardamos solo dos cosas en tu propio navegador (almacenamiento local), y solo cuando las eliges: ' +
  'tus coches, hasta cuatro, para filtrar los productos y cambiar de coche con un toque, ' +
  'y el tema claro u oscuro, para mostrarte el sitio como lo prefieres. ' +
  'De cada coche guardamos solo su identificador en nuestra lista de vehículos, nunca la matrícula ni nada que escribas. ' +
  'Ninguna de las dos se envía a nuestros servidores ni se guarda en ellos. ' +
  'Mientras la pestaña sigue abierta, también recordamos los productos que marcas para comparar, ' +
  'y tampoco se envían a nuestros servidores. ' +
  'Puedes olvidar un coche cuando quieras con la × de su ficha o con la × de la cabecera, ' +
  'y el tema, borrando los datos del sitio en tu navegador.';

// D-22: the heading names both topics, so on its own it does not read as "nothing is stored".
const HEADING = 'Cookies y almacenamiento local';

const html = renderToStaticMarkup(
  createElement(PrivacyContent, {
    t: createTranslator({ locale: 'es-ES', messages, namespace: 'Privacy' }) as never,
    siteName: SITE,
    owner: OWNER,
  }),
);

describe('the privacy page and the selected car', () => {
  it('shows the D-18 sentence exactly, with the site name filled in', () => {
    expect(html).toContain(D18.replace(/&/g, '&amp;'));
  });

  it('keeps the message file on the ruled wording, with the site name placeholder', () => {
    expect(messages.Privacy.cookiesBody).toBe(D18.replace(SITE, '{siteName}'));
  });

  it('puts the D-22 heading directly above the D-18 sentence', () => {
    expect(messages.Privacy.cookiesHeading).toBe(HEADING);
    const heading = html.indexOf(`>${HEADING}</h2>`);
    expect(heading).toBeGreaterThan(-1);
    // The next heading comes after the sentence, so the sentence sits under this one.
    const sentence = html.indexOf(D18.slice(0, 40));
    expect(sentence).toBeGreaterThan(heading);
    const next = html.indexOf('<h2', heading + 1);
    expect(next === -1 || next > sentence).toBe(true);
    expect(html).not.toContain('No usamos cookies');
  });
});
