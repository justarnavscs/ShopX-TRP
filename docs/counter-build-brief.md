# ShopX counter checkout build brief

Mode is Production and tier is Growth. This is a release candidate for an existing account-free app. Company books remain in IndexedDB, exact money arithmetic uses the existing Rust WebAssembly engine, and Google Drive remains an optional backup destination.

**Promise** · Turn a real product into a posted retail sale and a reprintable receipt.

**Primary action** · Start a sale from the counter, then search the real catalogue, scan a code, or use a keyboard scanner.

**Audience** · Retail cashiers working one-handed on narrow Android or iOS screens and operators using desktop keyboard scanners. The sale journal stays available to bookkeepers.

**Design** · ShopX evergreen and paper surfaces, with frosted material reserved for floating controls on fine-pointer desktops. The phone uses solid surfaces with safe-area spacing and 44 px touch targets. The counter uses a dense catalogue and bill by necessity. Product cards show real catalogue information. Optional user-supplied product photos are resized into local catalogue thumbnails.

**Pages and data** · Point of sale, scanner dialog, product editor, issued receipts, privacy and storage disclosures. Use company-scoped, tab-local drafts. Reuse the existing inventory commands and transactional, revision-checked sale posting. Camera frames stay in the browser. The system print dialog handles compact receipts.

**Conflicts and decisions**

- Instant camera capture versus privacy and support. Start only on explicit request with local scanning and a manual fallback. Gate native decoding on support and tell the operator when it is unavailable.
- Fast checkout versus data safety. Only an explicit submission posts. The receipt opens after commit. A durable checkout reference lets a recovered tab locate a committed result.
- Glass depth versus phone performance and readability. Use solid mobile controls and honor reduced transparency and motion. This is the only glass treatment added.
- Public deployment versus required evidence. Keep the public release unchanged until the Matrix gates pass. Device-emulation evidence carries an explicit label.

**Excluded** · Direct Bluetooth pairing and model compatibility claims, new statutory tax/payment functionality, reference-app artwork, new analytics, and multi-user sign-in. Each would exceed the scope of the checkout workflow shown.
