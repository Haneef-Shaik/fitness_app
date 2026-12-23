# Licence record: the barcode database (AP-7, DEC-16)

The database scanned barcodes are looked up in is **Open Food Facts**, through its public read API. It is the same database
G14.data already uses for 498 catalogue records ([its record](../G14.data/licence-open-food-facts.md)); this page adds what
the live lookup needs.

| Item | Record |
|---|---|
| Source | Open Food Facts, a crowd-sourced product database published by the Open Food Facts association |
| Database licence | Open Database License (ODbL) 1.0 (text: [ODbL-1.0.txt](../G14.data/licence-texts/ODbL-1.0.txt)) |
| Contents licence | Database Contents License (DbCL) 1.0 (text: [DbCL-1.0.txt](../G14.data/licence-texts/DbCL-1.0.txt)) |
| Cost | Free. No account or key for reading |
| Product photos | CC BY-SA. Not requested, not read, not shown: the request names its fields and none is an image |
| What the app requests | `GET https://world.openfoodfacts.org/api/v2/product/<barcode>?fields=product_name,brands,quantity,product_quantity_unit,serving_size,serving_quantity,serving_quantity_unit,categories_tags,nutriments` |
| What the app sends | The barcode and the client name `BarcodeFoodLogger/1.0`. No cookie, token, account, device id or diary data. Like any request made from a phone it carries the phone's internet address |
| Where it is sent from | The member's phone, on a scan or a typed number only; never for a shop's own (restricted circulation) number or a barcode the member already has a food for |

## Terms read

Fetched 23 December 2026 (UTC) with a generic client name.

| Page | sha256 of the bytes fetched |
|---|---|
| https://world.openfoodfacts.org/terms-of-use | `53c3753b2cd7e29b2641436363a14daadc963f32fe9f68719485c5c1861e3307` (the same bytes as G14.data's fetch of 12 December) |
| https://world.openfoodfacts.org/data | `3c11d8f96bcbfdeb193e19ec541b04debce3393d5afa28cc5cbf2462b922659d` |
| https://openfoodfacts.github.io/openfoodfacts-server/api/ | `e8e7a2d7a2c472d90c4edd5ae0b3642a4675fa1e775dfbb0e5eac72758becf42` |

Verbatim:

- Terms of use: "The individuals and entities who reproduce or re-use information, data and/or photos from the Open Food Facts
  site or database have to mention the licence and to attribute the authorship to Open Food Facts with a link to
  https://openfoodfacts.org, the appropriate local version (e.g. https://en.openfoodfacts.org) or the product page, when the
  information and data reproduced or re-used pertain to a specific product."
- Data page: "Prominent UI attribution: Clearly attribute Open Food Facts in your app or website UI (for example, on product
  pages, search screens, and in the "About" or "Settings" sections) with clickable links back to Open Food Facts and the ODbL
  license."
- API: "15 req/min/IP address for all read product queries" and "If your requests come from your users directly (ex: mobile
  app), the rate limits apply per user."
- API: "We ask you to always use a custom User-Agent to identify your app ... in the form of AppName/Version (ContactEmail)."

## How the terms are met

| Term | In the app |
|---|---|
| Attribute Open Food Facts and name the licence, on the product | The scanned product's card says "From Open Food Facts · ODbL" and links to the product's page; the portion sheet repeats the line |
| A link to the product page for data about one product | The card's link, and the source line kept on the member's food: `Open Food Facts (ODbL) · barcode <n> · https://world.openfoodfacts.org/product/<n>` |
| Attribution in Settings, with clickable links to the database and the licence | K-10 licences screen, "Barcode scanning": the notice (ODbL and DbCL named) with links to openfoodfacts.org and the ODbL text, English and Hindi |
| Read rate limit | One request per new barcode, sent by the member's own phone, so the limit is per member; a 429 reads "too many scans, wait a moment" and is retried only when the member asks |
| Custom User-Agent | A custom, generic one. **Not met in full:** no contact address is sent (see below) |

## Left for the owner before a store release

1. The User-Agent form asks for an app name and a contact e-mail. The app sends neither the product name nor any person's
   address; choosing what to publish there is the owner's call. The API page also asks re-users to fill in a short usage
   form. Nothing was submitted.
2. Their data page asks apps that let users add products to send those contributions back. FitLog sends none: a food typed
   in from a label stays the member's private food.

## Share-alike, as the implementer reads it (not legal advice)

- A value shown from a lookup is a "Produced Work" (ODbL 4.3): it carries the notice above.
- When the member logs a scanned product, the app saves the values they reviewed as **their own private food** (one record,
  from their own scan) so the diary keeps what they confirmed. FitLog builds no shared or published database from lookups:
  nothing is cached server-side for other members, and the catalogue tables are not written. Whether private per-member copies
  have any share-alike consequence at scale is a question for counsel with the G14.data one.
- Open Food Facts does not guarantee accuracy. The card says the values were added by the public and to check the pack.
