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

**The business model.** Los Tres is a comparison site that sends traffic to
online shops. A shop joins for free and pays per click (CPC): it pays only when
a visitor clicks through to that shop. There is no monthly fee and no charge
for being listed. Visitors never pay and never create an account. The owner
stated this model on 2026-12-26.

Paying per click does not buy a position. Offers stay ordered by price, lowest
first.

**How it starts.** Shops pay per click once the site brings them traffic worth
paying for. Until then the MVP earns affiliate commission, as
[`mvp.md`](mvp.md) § Revenue says: a visitor goes to a shop through a Los Tres
link, and if they buy there, the shop pays a commission through its affiliate
network. The visitor pays no more. Products and prices come from feeds that
affiliate networks or shops provide. See
[decision 0007](../decisions/0007-affiliate-feeds-no-scraping.md).

The click log already records every click out with no personal data
([decision 0009](../decisions/0009-click-log-and-analytics.md)), and it is the
basis for billing shops per click.

## Where it goes after the MVP

These are directions, not commitments or dates. Each needs the owner's
decision before work starts.

- **More categories** beyond the five car-maintenance ones.
- **Shops joining directly, for free**, by uploading their own feed, so a shop
  does not have to go through a network.
- **Per-click billing (CPC)** for those shops, with no monthly fee. This is the
  move from affiliate commission to the business model above.
