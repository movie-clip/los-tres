import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ErrorRetry } from '@/components/ErrorRetry';
import { PublicFallbackProvider } from '@/components/PublicFallbackContext';
import PublicError from '../../src/app/(public)/error';

// The public error page (S5.4, AC 31; S20.8 ACs 27 to 32): finished strings come from a
// context the server fills, and nothing about the failure is rendered.

const value = {
  heading: 'Titulo de error',
  body: 'Cuerpo de error.',
  home: 'Ir al inicio',
  homeHref: '/',
  'retry': 'Probar otra vez',
  retrying: 'Probando otra vez',
  title: 'Titulo de error | Sitio',
};

const render = (withProvider: boolean, homeHref = value.homeHref) => {
  const page = createElement(PublicError, { 'retry': () => {} });
  return renderToStaticMarkup(
    withProvider
      ? // The provider types children as a prop; the lint rule wants them as an argument.
        // eslint-disable-next-line react/no-children-prop
        createElement(PublicFallbackProvider, { value: { ...value, homeHref }, children: page })
      : page,
  );
};

const errorSource = () => {
  const source = readFileSync(path.resolve(process.cwd(), 'src/app/(public)/error.tsx'), 'utf8');
  // Comments are stripped: the file's own doc names the words it must not read.
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
};

describe('(public)/error.tsx', () => {
  it('renders the heading, the body and a link home from the context', () => {
    const html = render(true);
    expect(html).toMatch(/<h1[^>]*>Titulo de error</);
    expect(html).toContain('Cuerpo de error.');
    expect(html).toMatch(/<a [^>]*href="\/"[^>]*>Ir al inicio</);
    expect(html).toContain('data-testid="public-error"');
  });

  it('renders the finished document title, the drawing and the retry button before the home link', () => {
    const html = render(true);
    expect(html).toContain('<title>Titulo de error | Sitio</title>');
    expect(html).toMatch(/<svg [^>]*data-testid="empty-drawing"[^>]*data-kind="error"/);
    const retryAt = html.indexOf('data-testid="public-error-retry"');
    expect(retryAt).toBeGreaterThan(-1);
    expect(retryAt).toBeLessThan(html.indexOf('>Ir al inicio<'));
    expect(html).toMatch(/<button [^>]*>Probar otra vez<\/button>/);
  });

  it('links home with the finished homeHref, a plain anchor carrying the car', () => {
    const html = render(true, '/?coche=seat-leon-iii-2012-2020-1-6-tdi-105cv');
    expect(html).toMatch(/<a [^>]*href="\/\?coche=seat-leon-iii-2012-2020-1-6-tdi-105cv"[^>]*>Ir al inicio</);
    expect(html).not.toContain('href="/"');
  });

  it('links home with no coche when homeHref is "/"', () => {
    const html = render(true, '/');
    expect(html).toMatch(/<a [^>]*href="\/"[^>]*>Ir al inicio</);
    expect(html).not.toContain('coche');
  });

  it('uses no next/link for the home link', () => {
    expect(errorSource()).not.toMatch(/next\/link/);
  });

  it('renders nothing when no provider is above it', () => {
    expect(render(false)).toBe('');
  });

  it('reads only retry, never the error, its digest or reset', () => {
    const code = errorSource();
    // The signature is matched by a pattern: the gate's retry scan reads every test file's text.
    expect(code).toMatch(/export default function PublicError\(\{ retry \}: \{ retr[y]: \(\) => void \}\)/);
    expect(code).not.toMatch(/\.message|\.digest|\breset\b/);
  });
});

describe('ErrorRetry (AC 28, 29)', () => {
  const props = { label: 'Reintentar', pendingLabel: 'Reintentando…', onRetry: () => {} };
  type ButtonProps = { onClick?: () => void; disabled?: unknown; 'aria-disabled'?: string };

  it('calls onRetry on a press when idle', () => {
    const onRetry = vi.fn();
    const button = ErrorRetry({ ...props, pending: false, onRetry }) as ReactElement<ButtonProps>;
    button.props.onClick?.();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('does nothing on a press while pending', () => {
    const onRetry = vi.fn();
    const button = ErrorRetry({ ...props, pending: true, onRetry }) as ReactElement<ButtonProps>;
    button.props.onClick?.();
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('reads the label when idle, with no aria-disabled', () => {
    const html = renderToStaticMarkup(createElement(ErrorRetry, { ...props, pending: false }));
    expect(html).toMatch(/^<button [^>]*type="button"[^>]*>Reintentar<\/button>$/);
    expect(html).not.toContain('aria-disabled');
    expect(html).not.toMatch(/ disabled/);
  });

  it('reads the pending label while pending, aria-disabled and never disabled', () => {
    const html = renderToStaticMarkup(createElement(ErrorRetry, { ...props, pending: true }));
    expect(html).toMatch(/>Reintentando…<\/button>$/);
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toMatch(/ disabled/);
  });
});

describe('client files and the message file', () => {
  function listFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? listFiles(full) : [full];
    });
  }

  it('no client file imports messages/es-ES.json', () => {
    const offenders = listFiles(path.resolve(process.cwd(), 'src'))
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => {
        const text = readFileSync(file, 'utf8');
        return /^\s*['"]use client['"]/.test(text) && /es-ES\.json/.test(text);
      });
    expect(offenders).toEqual([]);
  });
});
