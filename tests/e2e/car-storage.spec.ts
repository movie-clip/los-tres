import { expect, test, type Page } from '@playwright/test';

import messages from '../../messages/es-ES.json';
import { CAR, CAR_STORAGE_KEY, OTHER_MAKE, carName, changeControlName, cocheValues, storageOf } from '../support/car';

// US-5.7 ACs 31 to 34 and 37 against the Compose stack, journey J6 of 0006 rule 12: the choice on the device
// under the localStorage key "mi-coche" (D-21). Written by the picker only, restored on a page opened without
// coche, cleared by the chip's "×" ("Quitar mi coche"); opening a URL with coche never writes it (D-8). The storage logic itself is
// unit/car-storage.test.ts.

// #339 (0006 rule 12): journey J6, the stored car restored on a later visit, and removed. One browser context holds the whole story, so the storage the picker writes is the storage the later
// visit reads.
test.describe('stored car journey (#339)', () => {
  const ROOT_CATEGORY = '/categoria/mantenimiento-del-coche';
  const picker = (page: Page) => page.getByRole('dialog', { name: messages.CarPicker.title });
  // The home page holds a second car control in its body (S17.4), with the same "Selecciona tu coche" name: every
  // locator of the header's control is scoped to the banner, and the home's own action is found by its test id.
  const header = (page: Page) => page.getByRole('banner');
  // S20.3: the two controls of the header's car chip, by role and name. The change control is a button once hydrated.
  const changeControl = (page: Page, entry: typeof CAR) =>
    header(page)
      .getByRole('group', { name: messages.Car.groupLabel })
      .getByRole('button', { name: changeControlName(entry), exact: true });
  const removeControl = (page: Page) => header(page).getByRole('link', { name: messages.Car.removeLabel, exact: true });
  const startingWith = (text: string): RegExp => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

  // S19.9: the home's recent car chips, found by role and name.
  const recentRow = (page: Page) => page.getByRole('list', { name: messages.Car.recentLabel });
  const chip = (page: Page, entry: typeof CAR) => recentRow(page).getByRole('button', { name: carName(entry), exact: true });

  test('J6: a link with a car stores nothing, picks build a list of recent cars switched and forgotten from the home, a later visit restores the selected car with no history entry, and the header chip removes it', async ({
    page,
    context,
  }) => {
    // A shared link that carries a car shows it and writes nothing.
    await page.goto(`/?coche=${CAR.slug}`);
    await expect(changeControl(page, CAR)).toBeVisible();
    expect(await storageOf(page)).toEqual({});

    // The home states the car with its full name and holds no control of its own (S20.3 ACs 53, 54); the header's chip
    // opens the picker, which writes nothing until a car is picked. Asking for the button waits for hydration.
    await expect(page.getByTestId('home-car-name')).toHaveText(`Para tu ${carName(CAR)}`);
    await expect(page.getByTestId('home-car-action').locator('a, button')).toHaveCount(0);
    await changeControl(page, CAR).click();
    await expect(picker(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    expect(await storageOf(page)).toEqual({});
    // An empty list keeps the statement: no chip row (S19.9 D-24, AC 30).
    await expect(page.getByTestId('home-car-name')).toBeVisible();
    await expect(recentRow(page)).toHaveCount(0);

    // The picker writes the slug, and only the slug, under the one key.
    await page.goto(ROOT_CATEGORY);
    await header(page).getByRole('button', { name: messages.Car.select }).click();
    await picker(page).getByRole('button', { name: CAR.make, exact: true }).click();
    await picker(page).getByRole('button', { name: startingWith(`${CAR.model} ${CAR.generation}`) }).click();
    await picker(page).getByRole('button', { name: startingWith(CAR.engine) }).click();
    // The page has reloaded with the car: the chip names it and its change control holds the focus (S20.3 AC 45).
    await expect(changeControl(page, CAR)).toBeFocused();
    expect(await storageOf(page)).toEqual({ [CAR_STORAGE_KEY]: CAR.slug });
    // Another key of the site's own is left alone by everything below.
    await page.evaluate(() => window.localStorage.setItem('otra-clave', 'valor'));

    // A later visit to a page opened without a car ends at the same address plus the car, keeping the query and
    // the fragment. The restore replaces the entry: the visit adds one history entry, not two.
    const entriesBefore = await page.evaluate(() => window.history.length);
    await page.goto('/buscar?q=filtro#resultados');
    await page.waitForURL((url) => url.searchParams.get('coche') === CAR.slug);
    const restored = new URL(page.url());
    expect(restored.pathname + restored.search + restored.hash).toBe(`/buscar?q=filtro&coche=${CAR.slug}#resultados`);
    await expect(changeControl(page, CAR)).toBeVisible();
    expect(await page.evaluate(() => window.history.length)).toBe(entriesBefore + 1);
    expect(await storageOf(page)).toEqual({ [CAR_STORAGE_KEY]: CAR.slug, 'otra-clave': 'valor' });

    // S19.9: the home shows the stored car as a pressed chip; "+ Añadir" picks a second car, which goes first.
    await page.goto('/');
    await page.waitForURL((url) => url.searchParams.get('coche') === CAR.slug);
    await expect(recentRow(page).getByRole('button', { pressed: true })).toHaveCount(1);
    await expect(chip(page, CAR)).toHaveAttribute('aria-pressed', 'true');
    await recentRow(page).getByRole('button', { name: messages.Car.addLabel }).click();
    await picker(page).getByRole('button', { name: OTHER_MAKE.make, exact: true }).click();
    await picker(page).getByRole('button', { name: startingWith(`${OTHER_MAKE.model} ${OTHER_MAKE.generation}`) }).click();
    await picker(page).getByRole('button', { name: startingWith(OTHER_MAKE.engine) }).click();
    await page.waitForURL((url) => url.searchParams.get('coche') === OTHER_MAKE.slug);
    // Chips in stored order, newest first, then "+ Añadir".
    const items = recentRow(page).getByRole('listitem');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0).getByRole('button').first()).toHaveAccessibleName(carName(OTHER_MAKE));
    await expect(items.nth(1).getByRole('button').first()).toHaveAccessibleName(carName(CAR));
    await expect(chip(page, OTHER_MAKE)).toHaveAttribute('aria-pressed', 'true');
    await expect(chip(page, CAR)).toHaveAttribute('aria-pressed', 'false');
    expect(await storageOf(page)).toEqual({ [CAR_STORAGE_KEY]: `${OTHER_MAKE.slug},${CAR.slug}`, 'otra-clave': 'valor' });

    // A tap on the second chip switches back to the earlier car (AC 45): it goes first and the page loads with it.
    await chip(page, CAR).click();
    await page.waitForURL((url) => url.searchParams.get('coche') === CAR.slug);
    await expect(chip(page, CAR)).toHaveAttribute('aria-pressed', 'true');
    await expect(chip(page, OTHER_MAKE)).toHaveAttribute('aria-pressed', 'false');
    expect(await storageOf(page)).toEqual({ [CAR_STORAGE_KEY]: `${CAR.slug},${OTHER_MAKE.slug}`, 'otra-clave': 'valor' });

    // The x of a car that is not in the address forgets that one car in place, with no page load.
    await page.evaluate(() => ((window as unknown as { j6: number }).j6 = 1));
    await recentRow(page).getByRole('button', { name: `${messages.Car.forgetLabel.replace('{car}', carName(OTHER_MAKE))}`, exact: true }).click();
    await expect(chip(page, OTHER_MAKE)).toHaveCount(0);
    await expect(chip(page, CAR)).toHaveAttribute('aria-pressed', 'true');
    expect(cocheValues(page.url())).toEqual([CAR.slug]);
    expect(await page.evaluate(() => (window as unknown as { j6?: number }).j6)).toBe(1);
    expect(await storageOf(page)).toEqual({ [CAR_STORAGE_KEY]: CAR.slug, 'otra-clave': 'valor' });

    // Back on the search page opened without a car, the selected car is restored again.
    await page.goto('/buscar?q=filtro');
    await page.waitForURL((url) => url.searchParams.get('coche') === CAR.slug);
    await expect(changeControl(page, CAR)).toBeVisible();

    // The chip's "×", reached by Tab from the change control and pressed by keyboard, drops the car from the address (the
    // query stays) and from storage (the other key stays).
    await changeControl(page, CAR).focus();
    await page.keyboard.press('Tab');
    await expect(removeControl(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await page.waitForURL((url) => !url.searchParams.has('coche'));
    expect(new URL(page.url()).search).toBe('?q=filtro');
    await expect(header(page).getByRole('button', { name: messages.Car.select })).toBeVisible();
    expect(await storageOf(page)).toEqual({ 'otra-clave': 'valor' });

    // And it stays removed: after a reload has hydrated, no car is put back.
    await page.reload();
    await expect(header(page).getByRole('button', { name: messages.Car.select })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(cocheValues(page.url())).toEqual([]);

    // With no car, the home's own select action opens the picker too.
    await page.goto('/');
    await page.getByTestId('home-car-action').getByRole('button', { name: messages.Car.select }).click();
    await expect(picker(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    expect(await storageOf(page)).toEqual({ 'otra-clave': 'valor' });
    expect(await context.cookies()).toEqual([]);
  });
});
