# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Confirmed by the owner (December 2026), all four groups:

- **Hong Kong hobby collectors** selling spare cards and buying the ones they are missing, mostly on a phone.
- **Small traders and shops** listing many cards at once. The 10-card scan and the several-cards-in-one-photo flow exist for them.
- **Customers of 日日新格仔鋪**, the DayDayNew consignment-cubby shop.
- **Card Pool players** who also own real cards. They sign in with the same Card Pool name and password.

Their job: get a real card listed from a photo, deal with offers, and finish the trade in person.

## Product Purpose

日日新卡市 (DayDayNew Card Market) is a player-to-player market for real trading cards. A seller photographs a card, the name and number are read from the photo, the seller checks them, sets an asking price and lists it. Buyers offer a price per copy, with a message. When the seller accepts, the two sides contact each other and complete the deal in person. The site never handles the money.

## Positioning

The market is tied to the physical 日日新格仔鋪 shop in Hong Kong: collectors can store their cards at the shop (寄存; the account type is 實體卡寄存帳戶, "collector account") and sell them from there. It is free to use, and listing starts from the phone camera, which reads the card for the seller.

Open decisions (not settled in code or by the owner yet):

- How a stored card reaches the buyer: handed over by shop staff, or collected by the seller first.
- Whether storing cards at the shop is charged. Using the market itself is free (see Brand Commitments).

## Operating Context

- **Phone first.** Sellers shoot cards with the phone camera, front and back, up to 10 in a row, or several cards in one photo laid on a plain dark surface. The camera button sits in the header on every page.
- **WhatsApp and face to face.** After an offer is accepted, both sides see each other's WhatsApp, meet, check the card, pay in person and mark the deal completed.
- **Card Pool underneath.** Accounts, cards, photos, listings and deals live in Card Pool (a separate app and repo, `daydaynew-card-pool`). This app has no database; it proxies Card Pool's API with the session in an httpOnly cookie.
- **Admins** moderate players and listings, and set the backgrounds used on share pictures, per card category.
- **First visit** passes through a scroll-driven 3D intro page (`/intro`, `public/earth.html`) before the market.

## Capabilities and Constraints

- Screens: landing and market (`/`), listing and offer (`/listing/[id]`), my cards (`/sell`), add or edit a card (`/sell/new`, `/sell/[id]`, batch camera at `/sell/batch`), deals and conversation (`/deals`), account (`/account`), sign in and sign up, admin.
- Card reading: name and number are read on the device from the photo. The reading language defaults to English and can be switched; cards are read again when it changes. Pokémon card backs (international and Japanese designs) pick the Pokémon category. Sports player cards read name and number; publisher and year go to the notes.
- Categories come from Card Pool's server.
- Current behaviour, not marked permanent by the owner: a seller's WhatsApp is shown only to the other side of an accepted deal.
- Known limits: no single-listing endpoint upstream (a listing page looks the card up among the newest 200); pools (Quick Sale / Long-term) are managed in Card Pool, not here.
- Stack: Next.js 16 (App Router), TypeScript, Tailwind CSS 4, SWR. Hosted on Vercel, region `sin1`, next to Card Pool.

## Brand Commitments

- **Name:** 日日新卡市 / DayDayNew Card Market, spelled this way. The header shows both on every screen, Chinese first and English under it, with the 卡 mark beside them from tablet width up.
- **Family:** part of DayDayNew (日日新), alongside the 日日新格仔鋪 shop.
- **Voice:** Traditional Chinese with Cantonese wording (影卡, 見面交收, 免費開戶) is the default; English is the alternate. Short, plain, practical sentences.
- **Permanent rules (confirmed by the owner):**
  1. The site never takes payment. Buyer and seller pay each other in person.
  2. The market is free to use: no listing fees, no commission.
  3. Chinese first, English second, on every surface.

## Evidence on Hand

- The live site: https://daydaynew-card-market.vercel.app
- Real card readings and real card-back thumbnails used by the tests: `tests/fixtures/readings.json`, `tests/fixtures/backs.json`.
- No testimonials, user counts, reviews, ratings, prices achieved or press exist. Do not invent them.

## Product Principles

1. **Money never passes through the site.** No design may suggest checkout, escrow, buyer protection or in-app payment.
2. **Free means free.** No fee badges, premium tiers or upsells unless the owner changes the rule.
3. **Chinese leads.** Write and lay out for Traditional Chinese (Cantonese) first, and make sure the English fits the same space.
4. **The camera is the way in.** Listing starts from a photo on a phone; reading the card for the seller is the core promise.
5. **Real cards, real people, a real shop.** In-person hand-over and the 格仔鋪 shop are part of the product, not an afterthought.
