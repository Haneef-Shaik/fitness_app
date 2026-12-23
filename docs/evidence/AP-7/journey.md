# AP-7 journey on the phone, 23 December 2026

| Item | Record |
|---|---|
| Build | Android release, `com.fitlog.app.journeys` 0.1.0, commit `345d436981d372112ade544e66892fcf2a83a521` (clean), arm64-v8a, 68,868,571 bytes, sha256 `0071a1af3815f5a3460413d33b12d78f9efce9d2b19504ba777923a595323c7d` |
| Device | OnePlus CPH2381, Android 14 |
| Server | disposable replay of the committed migrations (ports 611xx), reference network profile (1 Mbps down, 256 kbps up, 300 ms RTT) between app and server; Open Food Facts reached directly over the phone's Wi-Fi |
| Command | `JOURNEY_PORT_BLOCK=611 JOURNEY_PROJECT_ID=fitlog_ap7_replay pnpm journeys --serial <serial> --apk <apk> --stack-dir <replay> --only AP7` |
| Sample | one run of this build, one account (an earlier run of the build of `004d1af5` also passed) |
| Result | `AP7` passed: all three flows and the server check ([summary.json](summary.json), [junit.xml](junit.xml)) |

## What the run did

1. Food → Add food → **Scan a barcode**; the app's own explanation, then Android's camera prompt, then the live preview.
2. Typed `8901262010320`; **Amul Butter** came back from Open Food Facts (724 kcal per 100 g); portion sheet; added to
   Breakfast. The server holds the member's food (source line with licence, barcode and product page) and one meal of it.
3. Typed the in-store number `2000000000008`; "not in the database", with custom food and quick add; created the food;
   the scanner found it ("From your foods"); added it. The server holds the food and one meal of it.

## MSF, rerun for the moved "Quick add" row

`--only MSF` (same device, ports and command) passed, 1 of 1, 21:52 to 21:55 IST, on the build of `004d1af5`
(sha256 `bf015607cc5fcb8bbe112282cb045c65c5a51678d2dca382592339986220558a`): [summary-msf.json](summary-msf.json). The only app change since that build is in the
scanner's viewfinder, which MSF does not open.

## What it did not do

**The camera never decoded a barcode.** A journey cannot put a packet in front of the lens, and the phone was lying on a
desk. The flows type the number, which joins the scanned path at the same function (`onRead`). That the camera's callback
reads a barcode once and ignores QR codes and misreads is proved only by component tests with a fake camera
(`barcode-screen.test.tsx`). One scan of a real packet on the phone would close this.

## Captures

Taken on the build of `004d1af5`; the change since then alters no screen. Status bar cropped; the camera preview is
blurred because it showed the desk. Figma frame:
[H-17](../../figma-archive/png/10/43-1437__p2-h-17-barcode-scanner.png).

| Capture | Screen |
|---|---|
| [permission-primer.png](permission-primer.png) | before the system prompt |
| [viewfinder.png](viewfinder.png) | camera granted |
| [product.png](product.png) | the looked-up product with its attribution link |
| [portion-review.png](portion-review.png) | the ordinary portion sheet |
| [unknown-barcode.png](unknown-barcode.png) | a barcode no database has |

Turning the camera on in Settings and coming back was not driven; it is covered by a component test.

The licences screen (K-10) section is covered by `licences-screen.test.tsx`, not by this run.
