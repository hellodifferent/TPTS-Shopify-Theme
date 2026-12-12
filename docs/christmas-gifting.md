# Christmas gifting UX

Branch: `feature/christmas-gifting-ux`, based on main `205497ebc5edbee3e55f2236088d6eba72df39cb`.

## Offers

- One eligible play set: one free Mini Play Blocks or Quilted Play Mat gift.
- Two eligible play sets: 20% off the two sets. No free gift; this offer cannot combine with the single-set gift.
- Bouclé Play Corner: four Shopify bundle products, with no balls or 200 balls in Cloud, Ocean or Pink Blossom. All prices and compare-at prices come from those products. Excluded from the free-gift and two-set offers.

The curated eligible list contains the six play-set families and their colours. Ball pits, Mini Play Blocks and play mats are not qualifying sets. Unavailable colours are omitted from the builder. Products resolve through Shopify's current-market resource settings. This first campaign is AUD only.

## Included

- `page.christmas-gifting` template and section, three offer cards and a simple set/colour/gift builder.
- An inline product-page gift selector using native details/summary and the existing ball-pit selector proportions. Customers choose a gift and colour, then the normal product Add to Cart sends the current variant, quantity, properties and one gift in a single request. Without a gift selected, the native product form is untouched. Product express checkout is hidden while a gift must be included, and restored when the choice is cleared. An existing cart gift is retained rather than duplicated.
- Gift selection in the cart drawer and full cart. Existing gift choices are preserved. Removing qualifying sets leaves an explicit message and a remove-gift control, never an automatic removal of paid merchandise.
- Multi-item Ajax add, duplicate set quantities combined, current-cart gift check, shared request lock, stock/error handling and existing cart refresh events.
- Theme settings for campaign visibility, page link, eligible sets, gifts, bundle and readiness. All content is translated through locale keys.

## Design

The design uses TPS heading and body font variables, cream backgrounds, warm brown accents and borderless offer columns. The centred Christmas Bundles hero uses the full-width supplied wreath-and-bow SVG below the subcopy, small gold stars and a dark green Prata heading. The Prata regular font is served locally from theme assets, with its SIL Open Font License in `docs/Prata-OFL.txt`. The artwork is not cropped or masked, and there are no corner wreaths. Decorations are hidden from assistive technology and scale down on mobile. The builder shows all six set families in a three-column desktop grid and two-column mobile grid, using current product swatch metafields, visual gift choices, keyboard-visible focus and a restrained price summary. The builder is one continuous flow: choose a play set, optionally add a second set for 20% off both, choose the single free gift, then review. A photo-led introduction explains the combined offers. The builder uses a full-width catalogue grid with the existing store card proportions, sand-coloured selected states, and gift choices and totals below the grid. The fixed Bouclé bundle has its own image-and-copy section. There are no nested stage panels or numbered progress badges. The optional second set starts empty, so the two-set saving appears only after both sets are chosen. First/second slot controls keep each chosen set and colour independent, including two colours of the same style. Swatches on an unselected family preview its colour before the shopper selects it; a swatch on the active selected family updates that slot directly. Sold-out families stay visible but cannot be selected. Cart and product callouts use the same typography and palette.

## Before a storefront trial

Theme changes must go through GitHub. Connect this branch to a separate unpublished theme. Do not change the live theme or main branch to preview it. Create a Shopify page with handle `christmas-gifting` and assign the `christmas-gifting` template when ready to make it accessible in that preview.

Campaign visibility and offer readiness are merchant-controlled settings; their latest Shopify-synced values are preserved. Keep readiness off until the actual Shopify automatic discounts are configured and verified. Frontend properties never make an item free.

The merchant needs automatic discount rules that:

1. Give one configured gift per order only with an eligible set.
2. Apply 20% to two qualifying play sets, including two of the same variant.
3. Prevent the free gift and two-set saving from combining.
4. Exclude the Play Corner and other non-eligible products.
5. Recalculate correctly after quantities change or sets are removed.

Check Shopify discount combination support for these exact rules before enabling. Test checkout and cart totals with a two sets without a gift, an existing paid gift product, duplicate sets, quantity removal, sold-out stock, and the Play Corner in a mixed cart. The existing Mini Play Blocks pair offer remains $180 and needs a stacking test as well. The builder total covers the selected sets and assumes the configured campaign; checkout remains the source of truth. It does not claim the gift or saving is applied without evidence.

## Catalog issue to resolve

The four Play Corner products are connected in Theme settings > Christmas gifting > Bouclé Play Corner setups. This shared list powers the native product-page setup selector and the Christmas offer builder. The no-balls product is identified by its title without ` Balls - `; the three mixes use the existing ball-pit naming convention. Changing setup on a product page links to that actual product. In the builder it updates the photo, price and selected bundle variant, then adds exactly that Shopify bundle to the cart. No component products or free gift are added. Unavailable products remain visible but cannot be added. The offer list shows the lowest available price and the matching compare-at price.

Catalogue checked on 2 December 2026: no balls $380 / $510 compare-at; Cloud and Pink Blossom $420 / $560; Ocean $460 / $560. The Ocean difference was flagged to the merchant; pricing was not changed. All four products are unlisted and available through their direct storefront URLs.

## Verification

- `node --test tests/christmas-gifting.cjs`
- `node --check assets/tps-christmas.js`
- Shopify Liquid/theme validation on all changed theme files.
- Local Liquid-rendered page and components preview uses the same section/snippets, styles and JavaScript with catalog snapshots. This validates responsive layout and UI logic; it does not replace a Shopify checkout test.

Inline product submission is covered by unit tests and a separate local cart fixture. These verify one request containing the set and gift, quantity/property preservation, stock errors, and payment-button state. The fixture does not verify Shopify automatic discount amounts. Discount rules and catalog prices are not changed by this implementation.


## Offer-first page

The white Christmas page opens with a four-offer Christmas list. No builder is shown until an offer is selected. The one-set and two-set offers display their matching catalogue and free-gift choices; the Play Corner displays only its existing bundle product; Blocks + Mat displays separate paid colour choices. Switching offers clears the previous gift, second set and paid-bundle selections.

Prices use the store money format and the theme price classes. The six-style catalogue uses the existing collection-card price size. Christmas links and buttons contain no decorative arrows. The hero keeps the supplied wreath and Prata title, without stars.

The new Mini Play Blocks + Quilted Play Mat offer is $180. It adds one of each as ordinary paid cart items, without a Christmas free-gift property. Customers can select both colours and add them to cart immediately. The merchant manages the $180 discount in Shopify; there is no separate theme readiness switch for this paid bundle. Existing free-gift and two-set readiness is independent and unchanged. Theme code does not create or enforce Shopify discounts.

Fixed offer prices show the original total crossed out inline. Blocks + Mat savings use the current prices of the chosen colours (lowest available choices before selection). The floating Reviews tab is hidden only when the Christmas page section is present. Mobile product cards and section headings use tighter spacing.


After an offer is selected, the list becomes a compact selected-offer summary with Change offer. Reopening and reselecting the same offer preserves the set and gift choices. Selecting a different offer resets incompatible choices.

Each product card has a centred Add set control below its swatches. Adding a single set collapses the catalogue to a selected-set summary and focuses the gift choices immediately below. Two-set offers advance to the second set before opening the gift step. Change set reopens the catalogue. Gift cards show their actual selected variant value crossed out beside Free Gift.

Christmas-page Reviews suppression targets the whole Judge.me floating widget, including instances added after page load, in both CSS and the review script. It does not suppress reviews on other templates.


The offer list stays fully visible after selection; choosing an offer smooth-scrolls to its matching section. Mobile list headings are reduced by 20%. Set controls read ADD TO BUNDLE. Original totals include the free gift's selected variant value (lowest available gift value before choosing), while payable totals exclude the gift. The checkout-pricing note appears only in the bottom terms beneath Add to Cart. Purchase buttons across the theme and drawer Checkout use announcement burgundy #8D0A07.


The paid Blocks + Mat offer reuses the set grid's product cards, image aspect ratio, collection title size, component price and colour swatches. The purchase summary occupies the third desktop column and spans the grid below both cards on mobile.

The product gift block introduces the promotion with a native serif heading and explanatory copy before the inline chooser. The cart offer begins as a compact disclosure; expanding it shows horizontal gift rows and colour swatches, preserving its open state while choosing. Card purchase controls in collections and drawer recommendations are white again. Main product/bundle Add to Cart and drawer Checkout remain burgundy.

The product-page promotion is one outlined block. Both gift options are always visible, with no disclosure or repeated selected-product label. Colour choices are rendered inside the selected gift card, as sibling controls to the gift button so buttons are never nested. The cart and bundle-page selectors retain their existing layouts.

Drawer recommendations are temporarily off via the existing Cart drawer > Recommended products > Show recommended products checkbox (enable_cross_sells). Product selections and automatic recommendation settings are retained for re-enabling. Small collection and drawer recommendation Add to Cart controls use uppercase underlined text without a background or border. Main purchase and drawer Checkout buttons remain burgundy.

Product and cart gift selectors share the same contained card renderer. Both use a near-white selected background (#FDFCF9), a subtle selected border, and colour choices inside the active card. The cart offer is always visible in an outlined block rather than a disclosure.

Once a gift is in the drawer, the chooser is suppressed and the confirmation appears immediately above the footer divider. The note has its own native cart merge slot, so quantity changes and gift removal refresh it. No gift heading or extra remove-gift control is shown in this state; the gift remains a normal cart line item. If its qualifying set is removed, the note explains that eligibility is required.


The two-set offer no longer includes a gift. Its builder skips the gift stage, focuses the summary after the second selection and adds only the two sets. Original totals and savings exclude gifts. Cart gift choices appear only for exactly one qualifying set. Product-page multi-quantity requests and additions that bring the cart to two or more qualifying sets do not append a selected gift. Existing gift line items are preserved and receive an eligibility notice; the Shopify discount rules must also prevent the gift discount from combining with the two-set offer.


Eligibility is now sourced from Theme settings > Christmas gifting > Eligible play sets collection, connected to `christmas-bundle-soft-play-sets`. The same collection supplies the builder, product gift blocks and cart eligibility. The merchant confirmed all 36 products, including the ball pit + balls products, qualify. The old manual list is retained only as a fallback when no collection is selected. Keep the curated collection within 50 storefront-visible products. The Bouclé Soft Play Set is not currently a member. Ball pit builder cards separate their colour swatches from the ball setup dropdown; selected summaries identify the chosen mix. This theme connection does not change the discount app's eligible products or rules.


Christmas eligibility is split into two collection settings. Free gift qualifying collection uses `christmas-bundle-soft-play-sets-bundle-save-20-copy` (35 products at setup); 20% off qualifying collection uses `christmas-bundle-soft-play-sets` (36 products). The gift builder and product/cart gift qualification use the gift collection. The two-set builder and discount-priority count use the saving collection. The two terms subsections link to their respective collection pages. Bouclé Ball Pits qualify only for the saving; the Bouclé Soft Play Set is currently gift-only, following the merchant's collection membership. No Shopify discount app rules were changed.


Both Quilted Play Mat product pages have a compact Little Play Set upsell. It reads the current mat variant from the native form and lets customers select an available Mini Play Blocks colour. Its separate Add the bundle action adds one paid mat and one paid blocks set in one request, without gift properties. Normal mat Add to Cart and express checkout stay unchanged. It hides while the current mat is already in the cart as a gift and checks that condition again before adding. The block is not rendered inside the free-gift chooser or Christmas builder.

All configured Mini Play Blocks colours, including Pink Blossom / limited edition, are available as free gift choices while in stock. They also remain available to the paid Blocks + Mat builder and mat upsell. Checkout gift eligibility is managed by Discount Genie and must include these colours too.
