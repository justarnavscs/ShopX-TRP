# ShopX TRP

ShopX is a standalone, account-free retail ERP with an original interface. It uses the browser's IndexedDB for each company and Rust WebAssembly for paise rounding, ledger arithmetic and returns allocation. Business records remain on the device. Each company has its own book and numbering sequences. A fresh browser opens a blank company. Use **Companies** to add or open a second company.

## Run and verify

Use Node.js 24 or newer for the automated checks. Run `node --test test/*.test.mjs`. To open the UI locally, run `python3 -m http.server 8000 --directory dist` and open `http://localhost:8000/`. For deployment, serve the contents of `dist/` over HTTPS. Supported browsers can install it as a web app. Offline use becomes available after the first successful asset cache.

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
| Billing | Camera, keyboard-wedge and typed barcode or SKU checkout, company-scoped tab drafts, 58/80 mm print layouts, customer accounts, flexible item-subtotal discounts, saved quotes, unique receipts, payments, voids, returns and a verification code and phrase |
| Purchases | Supplier master, purchase orders, receiving stock, purchase bills, payables, partial payments and purchase returns |
| Accounting | Configurable account groups and ledgers, four built-in voucher types and custom variants, linked voucher reversals, cash counts, customer credit limits, and a period lock |
| Inventory | SKU and barcode catalogue, stock movements, reorder alerts and moving weighted-average valuation |
| Reports | Date-filtered financial statements, ledger explorer with running balances and source postings, bill aging, day book, close review, and CSV exports |
| Planning | Cost-centre allocations, budget versus actual by ledger or group, and separate scenarios with optional promotion to the live books |
| Bank | Review a CSV before import, skip duplicates, then match a posted non-cash payment. This is a view-only statement workflow |
| WhatsApp | Local reply commands and drafts that the operator can choose to share |
| Privacy | Separate browser-local companies, local exports, optional encrypted Google Drive backups, and module visibility previews |
| Devices | Responsive views with desktop and mobile navigation, glass or solid appearance, and the browser's print and install workflows |

## Counter workflow

Open **Point of sale**. Search by item name, category or SKU, or choose **Scan items**. Inventory supports optional JPEG, PNG and WebP product photos and keeps a smaller copy in the local company backup. You can type a barcode or use a keyboard-style scanner that submits with Enter. Start camera scanning from the same dialog. A rear camera is preferred on supported devices. Camera frames stay on the device. Where native decoding is unavailable, ShopX loads the bundled ZXing decoder on demand.

If ShopX has no matching code, you can prefill the product editor and return to the basket. Review stock, quantity, discount, tax and tender before selecting **Issue receipt**. A reloaded tab can recover its draft or open the saved receipt if the sale already posted. The 58 mm and 80 mm layouts use the system print dialog. The operator selects the printer and matching paper size.

The optional browser test uses Python Playwright Chromium. Start the local server on port 8768, install Python Playwright, run `python -m playwright install chromium`, then run `python test/counter-browser.py`. `CHROMIUM_BIN` can point to a compatible system Chromium. CI runs the same scenarios. Physical devices and printers require separate verification.

## Release and rollback

See the [checkout build brief](docs/counter-build-brief.md), [Council report](docs/counter-council-report.html), and [release certificate](docs/counter-release-certificate.md). Restore the previous static deployment from the earlier published revision when rolling back. IndexedDB keeps the existing schema, and the earlier build ignores the new tab-draft keys. Confirm the same HTTPS origin and export company backups before changing hosts. A different origin has separate browser data.

## Accounting workflow

1. In **Chart of accounts**, create the ledgers and account groups that match your business. System control accounts receive automatic postings from their respective registers.
2. In **Vouchers**, fill debit and credit lines. Use the running difference to balance the entry, and allocate a line to a cost centre when needed.
3. In **Planning**, compare income or expense budgets to postings. Scenario vouchers affect the selected projection only until you explicitly post them.
4. From **Reports** or **Accounting**, open a ledger and trace individual postings to source receipts, purchase bills, or vouchers. Use **Close review** to check control balances and cash movement before applying the date lock in Settings.

## Optional encrypted Google Drive backup

Enable the Google Drive API for a Google Cloud project. Create an OAuth 2.0 **Web application** client and put the exact ShopX HTTPS origin under **Authorized JavaScript origins**. If your Google OAuth app is in testing, add the participating Google accounts as test users. Paste the public client ID into **Settings → Google Drive backups**. ShopX needs no OAuth client secret. The Google connection is separate from using ShopX and the token expires in memory.

ShopX asks only for the `drive.file` scope. Backups contain an AES-256-GCM encrypted company snapshot with a fresh salt and IV, keyed locally using PBKDF2-SHA-256. The backup and restore passphrase and its plaintext records are kept on the device. Do not lose the passphrase. Drive restores create a separate company and leave existing books available.


## Scope

The public URL delivers code only. Export a local copy or use optional encrypted Drive backups to recover or transfer a company between devices. Role previews configure the interface and do not isolate users sharing one browser profile. Live banking and automated WhatsApp replies require external provider configuration. Indian statutory GST filings, e-invoicing, payroll, manufacturing and full TallyPrime parity are beyond this edition. Tax fields and printed records are for internal accounting.

The original ShopX implementation is available under **MIT OR Apache-2.0**. See `dist/MIT.txt` and `dist/Apache-2.0.txt`.

The bundled camera fallback is ZXing JavaScript 0.21.3, distributed under the [included upstream license](dist/vendor/zxing-LICENSE.txt). See [upstream source](https://github.com/zxing-js/library/tree/v0.21.3).
