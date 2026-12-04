# Los Tres — product vision

This page says what Los Tres is for and why. It sits above
[`mvp.md`](mvp.md), which is the approved scope. The vision does not change
that scope: where the two differ, `mvp.md` wins. "Los Tres" is a code name; the
public site name is configuration.

Today Los Tres is a working prototype that runs locally. Nothing here says the
site is live, that shops have agreed to appear on it, or that it has earned
anything.

## Who it is for

A driver in Spain who is buying parts and fluids for their own car: engine oil
and oil, air, fuel and cabin filters. Workshops can use it too. Visitors never
create an account.

## The problem

The same product costs a different amount in different shops, and a driver has
to open several shops to find out how much. It is also hard to know which
product fits the car: the right oil viscosity, or the right filter for a given
make, model and engine. A wrong guess costs a second purchase.

## What makes it different

**From a shop.** Los Tres sells nothing. It lists the shops that sell a product
and sends the visitor to the one they choose. Purchase, delivery and warranty
stay with that shop. No shop pays to appear higher: offers are ordered by
price, lowest first.

**From other comparison sites:**

- **Fit for your car.** The visitor picks make, model and engine, and the pages
  show parts that fit first, then parts with no fitment data, and say whether a
  part fits. The choice stays in the visitor's browser and the page address, and is never stored on a server.
- **Engine oil by the litre.** Oil rows show the price per litre and can be
  sorted by it, and filtered by viscosity, volume and ACEA norm, so different
  bottle sizes can be compared fairly.
- **One product, many shops.** Offers from different shops are merged into one
  product page by EAN, or by brand and part number. When the data disagrees,
  the offer stays separate instead of being merged wrongly.
- **Clear prices.** Every price is the final price with IVA included, with the
  date it was last updated, and the page says how large the gap between shops
  is.
- **Curated by people.** Only offers from shops and feeds an admin has approved
  are public, and an admin can hide any product or offer.
- **Little personal data.** No cookie, IP address or user agent is stored for
  visitors, and there are no ads.

## How it earns

Affiliate links. A visitor goes to a shop through a Los Tres link, and if they
buy there, the shop pays a commission. The visitor pays no more. Products and
prices come from feeds that affiliate networks or shops provide, and the click
log holds no personal data. See
[decision 0007](../decisions/0007-affiliate-feeds-no-scraping.md).

## Where it goes after the MVP

These are directions, not commitments or dates. Each needs the owner's
decision before work starts.

- **More categories** beyond the five car-maintenance ones.
- **Shops uploading their own feeds**, so a shop can join without going through
  a network.
- **Per-click billing**, for shops that upload their own feed.
