# ShopX TRP

Billing, stock and bookkeeping for retail.

## Choose your edition

- **Solo · One operator on one device.** Work in your browser without an account. Your books stay in that browser. [Solo quick start](#start-on-a-computer-or-phone)
- **Team · Multiple staff on one company.** Run your own ShopX server and invite staff with individual logins. [Team repository](https://github.com/justarnavscs/ShopX-TRP-Team) · [Team setup guide](https://github.com/justarnavscs/ShopX-TRP-Team/blob/main/docs/Team-Setup.md)

The editions do not sync with each other.

The Solo edition is standalone and account-free. It uses the browser's IndexedDB for each company and Rust WebAssembly for paise rounding, ledger arithmetic and returns allocation. Business records remain on the device. Each company has its own book and numbering sequences. A fresh browser opens a blank company. Use **Companies** to add or open a second company.

- [Customer Khata and reminder drafts](docs/KHATA.md)
- [Receipt printing and PDF](docs/Receipt-Printing.md)
- [Khazana comparison and reliability checklist](docs/Khazana-Reference.md)

## Start on a computer or phone

**Keep using the original address and browser profile if you already have records.** Changing the hostname, port, browser profile or installed-app storage container can show an empty company even on the same device. Do not clear site data. Use an encrypted backup to move records. This edition has no staff logins, network database or automatic synchronization; use Team for a shared company.

1. **Windows, macOS, Linux:** with Node.js 24.2 or later, open a terminal in this folder and run `node serve.mjs`. Open **http://127.0.0.1:8000/**. No package installation or login is needed to run the desk. The server binds only to this computer. Existing `http://localhost:8000/` users should continue using that exact hostname. Do not double-click the HTML file.
2. **Android, iPhone, iPad, Chromebook or another computer:** open your normal HTTPS deployment in a full browser, not a messaging app’s embedded browser or a private window. In a supporting browser, choose **Install app** or **Add to Home Screen** (in Safari, look under Share). This is a browser app, not an APK, IPA or native desktop package.
3. **First visit:** stay connected until **Ready offline** appears in the footer. On a new installation, open the installed app while still connected and verify both the status and the company list. In **Settings → Offline and storage**, request persistent storage where supported. This can reduce automatic eviction; it does not encrypt the live database or prevent manual deletion. Test a reload offline before relying on it. The counter and accounting work locally; Drive and external message drafts still need a network.
4. **Updating:** finish the sale and export a backup before closing all ShopX windows. Reopen the same URL. Never clear storage to force an update. While the app is visible and connected, it checks for a newer release automatically, including on reconnect. Offline releases use a version-specific cache of public app files, not company records. A downloaded release waits until every ShopX tab or installed window for that address has closed; the app never reloads the counter on its own. Unsaved baskets are not stored across reloads.

### Change the display name and icon

Open **Settings → App branding**, enter a name and choose a code-drawn icon. **Save app branding** changes the ShopX workspace and supported browser tabs for that browser profile. It does not rename a company, change receipts, or override the name and icon of an already-installed home-screen shortcut. Use **Reset app branding** to restore the defaults.

### Checkout and recovery

- In **Settings**, set the company name and receipt fields. In **Inventory**, add a product with a unique SKU, opening stock, cost, selling price, tax and reorder level. Categories filter the catalogue. Optional JPEG/PNG/WebP product images are converted on-device to small JPEG thumbnails.
- Open **New sale → Scan items**. Type a barcode or SKU, use a keyboard-style scanner, or explicitly start the camera. Show one code at a time; move it out of view before rescanning. If permission is declined, continue by typing. Unknown codes can prefill a new product; scan it again to confirm adding it. Confirm quantities and the payment method before **Issue receipt**. Payments here are bookkeeping records, not proof of bank settlement.
- **Print 58 mm** and **Print 80 mm** use narrow receipt layouts in the system print dialog. Select matching paper, minimal margins and disable browser headers/footers if available. There is no direct printer driver. Check actual roll fit on your printer before serving customers.
- At shift end, select **Settings → Encrypted backup**. Use a unique passphrase of 12–256 characters; save it separately. The file uses authenticated AES-GCM encryption with a fresh salt and IV, independent of Google. **Plain JSON export** is unencrypted and asks for confirmation. Use encrypted copies when storing backups in the cloud. The live browser database is not separately encrypted by ShopX; use a device screen lock and disk encryption. Keep copies outside the device. Encrypted snapshots are limited to 20 MB before encryption; the local import file limit is 30 MB. Monitor backup size, especially with product images.
- To recover, use **Settings → Import as a new company**, choose the JSON, click **Review backup**, unlock if encrypted, check the company and counts, then confirm. Review a receipt, balance and stock before treating the restored copy as current. The old company is not overwritten. Copies are independent; do not bill into both. If storage is blocked, allow site data in the original browser, close other tabs and retry. Do not erase the profile. If a different tab posted a sale, refresh and check the receipt list before re-entering it.
- Protect this account-free desk with your device lock and a dedicated browser profile. Anyone with that profile can open the books; role previews are not authentication. Use a trusted deployment on its own HTTPS origin.

## Verify and deploy

For independent online hosting, see the [Vercel deployment and backup guide](docs/Vercel-Deployment.md).

Run `npm test` for domain tests and `node stamp.mjs --check` for the offline release fingerprint. For browser tests, run `npm ci --ignore-scripts`, then `npx playwright install chromium` and `npm run test:browser`. Set `BROWSER=webkit` or `BROWSER=firefox` after installing the corresponding engine to run the same workflows. These are automated browser sessions with synthetic data and phone/desktop viewports, not evidence of physical-device, real printer, camera hardware or live merchant testing.

For a static deployment, publish **only `dist/`** atomically over HTTPS. Serve `.mjs` and `sw.js` as JavaScript, WebAssembly as `application/wasm`, the icon as `image/svg+xml`, and the manifest as `application/manifest+json`. Do not rewrite missing assets to an unrelated HTML fallback or sign-in page. Avoid caching `sw.js` at a proxy. After changing app files (including rebuilding Wasm), review the shell list in `dist/sw.js`. Run `npm ci --ignore-scripts` once, then `npm run build:release` to regenerate the install icons and fingerprint the offline files. The editable icon geometry lives in `dist/branding.mjs`; the SVG and compatibility PNGs are generated from that one definition. Review the changes, run the checks, and publish the tested `dist/` directory to the same HTTPS address. Editing a file or pushing to a branch does not change installed copies until a release is deployed. Installed icon updates are managed by the browser and may lag or require confirmation.

The Rust engine is included as `dist/shopx-money.wasm`. Rebuild it with:

```sh
rustup target add wasm32-unknown-unknown
cargo test --locked --manifest-path rust-core/Cargo.toml
cargo build --locked --release --target wasm32-unknown-unknown --manifest-path rust-core/Cargo.toml
cp rust-core/target/wasm32-unknown-unknown/release/shopx_money.wasm dist/shopx-money.wasm
```

## Included workflows

| Area | What works |
| --- | --- |
| Billing | Barcode or SKU checkout, customer accounts, flexible item-subtotal discounts, saved quotes, unique receipts, payments, voids, returns and a verification code and phrase |
| Purchases | Supplier master, purchase orders, receiving stock, purchase bills, payables, partial payments and purchase returns |
| Accounting | Configurable account groups and ledgers, four built-in voucher types and custom variants, linked voucher reversals, cash counts, customer credit limits, and a period lock |
| Inventory | SKU and barcode catalogue, stock movements, reorder alerts and moving weighted-average valuation |
| Reports | Date-filtered financial statements, ledger explorer with running balances and source postings, bill aging, day book, close review, and CSV exports |
| Planning | Cost-centre allocations, budget versus actual by ledger or group, and separate scenarios with optional promotion to the live books |
| Bank | Review a CSV before import, skip duplicates, then match a posted non-cash payment. This is a view-only statement workflow |
| WhatsApp | Local reply commands and drafts that the operator can choose to share |
| Privacy | Separate browser-local companies, local exports, optional encrypted Google Drive backups, and module visibility previews |
| Devices | Responsive views with desktop and mobile navigation, glass or solid appearance, and the browser's print and install workflows |

## Accounting workflow

1. In **Chart of accounts**, create the ledgers and account groups that match your business. System control accounts receive automatic postings from their respective registers.
2. In **Vouchers**, fill debit and credit lines. Use the running difference to balance the entry, and allocate a line to a cost centre when needed.
3. In **Planning**, compare income or expense budgets to postings. Scenario vouchers affect the selected projection only until you explicitly post them.
4. From **Reports** or **Accounting**, open a ledger and trace individual postings to source receipts, purchase bills, or vouchers. Use **Close review** to check control balances and cash movement before applying the date lock in Settings.

## Optional encrypted Google Drive backup

Enable the Google Drive API for a Google Cloud project. Create an OAuth 2.0 **Web application** client and put the exact ShopX HTTPS origin under **Authorized JavaScript origins**. If your Google OAuth app is in testing, add the participating Google accounts as test users. Paste the public client ID into **Settings → Google Drive backups**. ShopX needs no OAuth client secret. The Google connection is separate from using ShopX and the token expires in memory.

ShopX asks only for the `drive.file` scope. Backups contain an AES-256-GCM encrypted company snapshot with a fresh salt and IV, keyed locally using PBKDF2-SHA-256. The backup and restore passphrase and its plaintext records are kept on the device. Do not lose the passphrase. Unlocking a Drive backup opens a review with the company name and record counts. Nothing is imported until you confirm. Drive restores create a separate company and leave existing books available. Drive is for snapshots, not automatic sync.


## Scope

The public URL delivers code only. Export a local copy or use optional encrypted Drive backups to recover or transfer a company between devices. Role previews configure the interface and do not isolate users sharing one browser profile. Live banking and automated WhatsApp replies require external provider configuration. Indian statutory GST filings, e-invoicing, payroll, manufacturing and full TallyPrime parity are beyond this edition. Tax fields and printed records are for internal accounting.

The original ShopX implementation is available under **MIT OR Apache-2.0**. See `dist/MIT.txt` and `dist/Apache-2.0.txt`. The bundled ZXing barcode decoder is distributed under its separate Apache-2.0 license in `dist/zxing-counter-LICENSE.txt`.

Project updates: [The Studio ArnX on Instagram](https://www.instagram.com/thestudioarnx/).
