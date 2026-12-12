# Licence record: Open Food Facts

| Item | Record |
|---|---|
| Source | Open Food Facts (Open Food Facts association), a crowd-sourced database of food products |
| Database licence | Open Database License (ODbL) 1.0 |
| Contents licence | Database Contents License (DbCL) 1.0 for the individual contents |
| Product photos | Creative Commons Attribution ShareAlike (CC BY-SA). **Not bundled and not read**: no image column, photo URL or contributor field enters the repository or the database (owner decision D9) |
| Where the licences are stated | https://world.openfoodfacts.org/terms-of-use (sha256 of the bytes fetched `53c3753b2cd7e29b2641436363a14daadc963f32fe9f68719485c5c1861e3307`) and https://world.openfoodfacts.org/legal (`b4a63c19746c9e8cf848ed37207bce14279db8349799b71e4a4496a6dffa4bac`), both retrieved 12 December 2026 |
| Statement (verbatim) | "The Open Food Facts database is available under the Open Database License. Individual contents of the database are available under the Database Contents License. Products images are available under the Creative Commons Attribution ShareAlike licence." and "The individuals and entities who reproduce or re-use information, data and/or photos from the Open Food Facts site or database have to mention the licence and to attribute the authorship to Open Food Facts with a link to https://openfoodfacts.org, the appropriate local version (e.g. https://en.openfoodfacts.org) or the product page, when the information and data reproduced or re-used pertain to a specific product. Such attribution is also necessary for derivative works. Share Alike: Derivative works must be shared under the same conditions." |
| Licence texts | `licence-texts/ODbL-1.0.txt` (https://opendatacommons.org/licenses/odbl/1-0/) and `licence-texts/DbCL-1.0.txt` (https://opendatacommons.org/licenses/dbcl/1-0/), sha256 recorded in each header |
| Version used | the export of 12 December 2026 (server `Last-Modified` Sat, 12 Dec 2026 10:18:30 GMT), sha256 in the acquisition record |
| Where the data lives | its own table `public.food_source_off`, whose licence columns are fixed by constraints to `open-food-facts`, `ODbL-1.0` and `DbCL-1.0`; each record also carries its product page URL (`https://world.openfoodfacts.org/product/<barcode>`), which is the per-product attribution link the terms ask for |
| Credit | `content/catalogue.json` `foodSources["open-food-facts"]` has `creditRequired: true`; the Licences screen (K-10, `apps/mobile/src/features/settings/`) shows "Contains information from Open Food Facts (https://openfoodfacts.org), which is made available here under the Open Database License (ODbL) 1.0 ..." in English and Hindi, and `licences-screen.test.tsx` fails if the credit, the licence name, the link or the source is missing |

What share-alike means here, as the implementer reads it (not legal advice; for the owner and counsel under DEC-16).

1. The committed `content/foods/open-food-facts.json`, the `food_source_off` table and any extract of them are a database made from
   Open Food Facts data. If they are shared outside the repository, they carry ODbL (with the credit above), and any adaptation of
   them does too. Keeping them in their own file and table is what stops that obligation reaching the USDA table (CC0), the
   members' own foods, the FitLog-authored aliases or the app code.
2. Showing a nutrient value from an Open Food Facts record in the app is the use of a "Produced Work" under ODbL 4.3: the notice
   (name, licence, link) has to accompany it. The Licences screen carries it. A per-result "Source: Open Food Facts" line beside an
   Open Food Facts result is also advisable when the search results are shown (G14.app or the food screens); the search function
   returns `source`, `licence`, `sourceVersion` and `sourceUrl` with every item for that purpose.
3. Individual product facts are not what ODbL protects; the database's structure and the substantial extraction are. Whether the
   subset of 498 records counts as a substantial extraction is a question for counsel; the safe course taken here is to treat it as
   covered and comply.

Limits. The terms page says Open Food Facts does not guarantee the accuracy of the data and that photos may carry trademark or
copyright elements; FitLog bundles none. The terms page states no rate limit or contact requirement for the bulk export, which
was used rather than the API. The ledger row DEC-16 stays open (this goal is one of its provers, not the last).
