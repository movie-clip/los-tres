import { getTranslations } from 'next-intl/server';
import { cache } from 'react';

import type { CarControlProps, CarStrings } from '@/components/CarControl';
import { PublicFallbackProvider } from '@/components/PublicFallbackContext';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { getSiteName } from '@/config/site';
import { yearInMadrid } from '@/i18n/year';
import { getCarContext, openedWithCoche, selectedSlug } from '@/server/car/context';
import { buildPickerOptions, type PickerFormat, type PickerMake } from '@/server/car/picker';
import { carLinks } from '@/server/car/return-path';
import { readActiveVehicles } from '@/server/car/vehicles';
import { getOwnPath } from '@/server/catalogue/current-own-path';
import { getFooterCategories } from '@/server/catalogue/footer-categories';
import { pathOnly } from '@/server/catalogue/own-path';
import { categoryPath, SEARCH_PATH, withCar } from '@/server/catalogue/paths';
import { errorCode } from '@/server/error-code';

const PICKER_PATH = '/mi-coche';

/**
 * The picker tree (makes, models, engines) with its display strings finished, once per
 * request: the chrome embeds it for the dialog and the /mi-coche page renders its steps
 * from it. A failed vehicle read gives an empty tree (the picker says there is no car
 * to choose) and logs one fixed line with an error code, never the car or the path.
 */
export const getPickerOptions = cache(async (): Promise<PickerMake[]> => {
  const t = await getTranslations('CarPicker');
  const format: PickerFormat = {
    modelHeading: (make) => t('modelHeading', { make }),
    engineHeading: (model) => t('engineHeading', { model }),
    years: (from, to) => t('years', { from, to }),
    yearsOngoing: (from) => t('yearsOngoing', { from }),
    engineDetail: (fuel, power) => t('engineDetail', { fuel: t(`fuel.${fuel}`), power }),
  };
  try {
    return buildPickerOptions(await readActiveVehicles(), format);
  } catch (error) {
    console.error(
      `car: vehicles failed (${errorCode(error instanceof Error && error.cause !== undefined ? error.cause : error)})`,
    );
    return [];
  }
});

/** The labels every step of the picker needs, finished: shared by the dialog and the page. */
export async function getPickerLabels(): Promise<CarStrings['dialog']['picker']> {
  const t = await getTranslations('CarPicker');
  return {
    counters: [
      t('stepCounter', { step: 1, total: 3 }),
      t('stepCounter', { step: 2, total: 3 }),
      t('stepCounter', { step: 3, total: 3 }),
    ],
    makeHeading: t('makeHeading'),
    backToMakes: t('backToMakes'),
    backToModels: t('backToModels'),
    empty: t('empty'),
  };
}

/**
 * The car control's props for the page whose own address is `ownPath` (#517), finished, once
 * per request. The links' volver and remove are that address, never the raw request query.
 */
const carControlPropsFor = cache(async (ownPath: string | null): Promise<CarControlProps> => {
  const [tCar, tPicker, car, options, pickerLabels] = await Promise.all([
    getTranslations('Car'),
    getTranslations('CarPicker'),
    getCarContext(),
    getPickerOptions(),
    getPickerLabels(),
  ]);
  return {
    car:
      car.state === 'selected'
        ? {
            slug: car.vehicle.slug,
            makeSlug: car.vehicle.makeSlug,
            modelSlug: car.vehicle.modelSlug,
            name: car.vehicle.name,
          }
        : null,
    unrecognised: car.state === 'unrecognised' ? car.raw : null,
    cochePresent: openedWithCoche(car),
    options,
    links: carLinks(car, ownPath),
    strings: {
      groupLabel: tCar('groupLabel'),
      select: tCar('select'),
      selected:
        car.state === 'selected'
          ? tCar.rich('selected', {
              car: car.vehicle.name,
              name: (chunks) => <strong>{chunks}</strong>,
            })
          : null,
      change: tCar('change'),
      changeLabel: tCar('changeLabel'),
      remove: tCar('remove'),
      removeLabel: tCar('removeLabel'),
      dialog: {
        title: tPicker('title'),
        close: tPicker('close'),
        closeLabel: tPicker('closeLabel'),
        picker: pickerLabels,
      },
    },
  };
});

/**
 * The car control's props, finished, once per request: the header's control and the home's
 * car action (S17.4) both read this one build, so the vehicles read, the links and the strings
 * exist once. Always returns props; the chrome decides itself whether the header draws them.
 * The links carry this page's own address (getOwnPath, #517).
 */
export const getCarControlProps = cache(
  async (): Promise<CarControlProps> => carControlPropsFor(await getOwnPath()),
);

/**
 * The public header and footer around a page. Shared by (public)/layout.tsx and
 * the root not-found.tsx, which sits outside that layout and passes `missing`: a
 * missing page read no parameter, so its car links carry its pathname only and no
 * page loader is read. Also hands the public error boundary its finished strings.
 * Not a route file.
 */
export async function PublicChrome({
  children,
  missing = false,
}: {
  children: React.ReactNode;
  missing?: boolean;
}) {
  const [t, tError, tNotFound, tSearch, tTheme, car, footerCategories] = await Promise.all([
    getTranslations('Footer'),
    getTranslations('Error'),
    getTranslations('NotFound'),
    getTranslations('Search'),
    getTranslations('Theme'),
    getCarContext(),
    getFooterCategories(),
  ]);
  const carProps = missing
    ? await carControlPropsFor(pathOnly(car.path))
    : await getCarControlProps();
  // The car control of header row 2. The picker page is the picker itself, so it has none.
  const onPickerPage = car.path !== null && car.path.split('?')[0] === PICKER_PATH;
  const carControl: CarControlProps | null = onPickerPage ? null : carProps;
  // What every internal link carries: the selected car's slug, else nothing (D11).
  const slug = selectedSlug(car);
  // The three legal pages, in the owner's order. Plain paths, no configuration.
  const footerLinks = [
    { href: withCar('/aviso-legal', slug), label: t('legalNotice') },
    { href: withCar('/privacidad', slug), label: t('privacy') },
    { href: withCar('/como-nos-financiamos', slug), label: t('funding') },
  ];
  // The public categories of the footer (S20.3); [] when there is none or the read failed.
  const categoryLink = ({ slug: category, name }: { slug: string; name: string }) => ({
    href: withCar(categoryPath(category), slug),
    label: name,
  });
  const footerGroups = footerCategories.map((group) => ({
    ...categoryLink(group),
    categories: group.categories.map(categoryLink),
  }));
  const siteName = getSiteName();
  return (
    <PublicFallbackProvider
      value={{
        heading: tError('heading'),
        body: tError('body'),
        home: tNotFound('backHome'),
        homeHref: withCar('/', slug),
        retry: tError('retry'),
        retrying: tError('retrying'),
        title: tError('metaTitle', { siteName: getSiteName() }),
      }}
    >
      <SiteHeader
        siteName={getSiteName()}
        search={{
          variant: 'header',
          action: SEARCH_PATH,
          formLabel: tSearch('formLabel'),
          fieldLabel: tSearch('fieldLabel'),
          placeholder: tSearch('headerPlaceholder'),
          button: tSearch('button'),
          hint: null,
          value: null,
          car: slug,
        }}
        car={carControl}
        homeHref={withCar('/', slug)}
        themeLabel={tTheme('toggleLabel')}
      />
      {children}
      <SiteFooter
        siteName={siteName}
        about={t('about')}
        categories={{ label: t('categoriesLabel'), groups: footerGroups }}
        info={{ label: t('infoLabel'), links: footerLinks }}
        copyright={t('copyright', { year: yearInMadrid(new Date()), siteName })}
      />
    </PublicFallbackProvider>
  );
}
