import styles from './EmptyDrawing.module.css';

export type EmptyDrawingKind = 'not-found' | 'no-result' | 'error';

/** A signpost whose second sign is a dashed outline: the page that is not there. */
function Signpost() {
  return (
    <>
      <path className={styles.outline} d="M58 20 V108" />
      <path className={styles.outline} d="M28 30 H84 L94 40 L84 50 H28 Z" />
      <path className={styles.dashed} d="M92 60 H36 L26 70 L36 80 H92 Z" />
      <path className={styles.detail} d="M44 108 H72" />
    </>
  );
}

/** An oil dipstick pulled out clean beside an empty dashed drop. */
function Dipstick() {
  return (
    <>
      <circle className={styles.outline} cx="40" cy="22" r="10" />
      <path className={styles.outline} d="M40 32 V104" />
      <path className={styles.detail} d="M34 86 H46 M34 96 H46" />
      <path className={styles.dashed} d="M82 44 C82 44 66 66 66 78 A16 16 0 0 0 98 78 C98 66 82 44 82 44 Z" />
    </>
  );
}

/** An engine block with a warning mark. */
function Engine() {
  return (
    <>
      <path className={styles.outline} d="M22 50 H40 V40 H72 V50 H88 L98 60 V90 H22 Z" />
      <path className={styles.detail} d="M48 40 V32 H64 V40 M10 64 H22 M10 64 V80 M98 70 H108" />
      <path className={styles.outline} d="M60 56 L76 84 H44 Z" />
      <path className={styles.detail} d="M60 65 V74" />
      <circle className={styles.solid} cx="60" cy="79" r="1.5" />
    </>
  );
}

const DRAWINGS: Record<EmptyDrawingKind, () => React.ReactElement> = {
  'not-found': Signpost,
  'no-result': Dipstick,
  error: Engine,
};

/**
 * The drawing of a dead-end page (S20.8, AC 35, 36): inline SVG only, no text, no file and
 * no request; ink strokes on the surface colour, so it follows the scheme. Decorative:
 * hidden from assistive technology. `hero` is 88 px tall, `card` 72 px.
 */
export function EmptyDrawing({ kind, size }: { kind: EmptyDrawingKind; size: 'hero' | 'card' }) {
  const Drawing = DRAWINGS[kind];
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-testid="empty-drawing"
      data-kind={kind}
      className={size === 'hero' ? styles.hero : styles.card}
      viewBox="0 0 120 120"
    >
      <Drawing />
    </svg>
  );
}
