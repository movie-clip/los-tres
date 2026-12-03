import { isValidElement } from 'react';

// Support for tests that read the data a server page hands to its client components: the element tree a page
// returns, walked through props and plain objects, before anything is rendered to markup.

/** Every value stored under `key`, at any depth of the props of an element tree (arrays and plain objects included). */
export function propValues(node: unknown, key: string, seen = new Set<unknown>()): unknown[] {
  if (node === null || node === undefined || typeof node !== 'object' || seen.has(node)) return [];
  seen.add(node);
  if (Array.isArray(node)) return node.flatMap((child) => propValues(child, key, seen));
  if (isValidElement(node)) return propValues((node as { props: unknown }).props, key, seen);
  return Object.entries(node as Record<string, unknown>).flatMap(([name, value]) => [
    ...(name === key ? [value] : []),
    ...propValues(value, key, seen),
  ]);
}
