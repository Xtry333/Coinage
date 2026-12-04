# Coinage — Quick Add Transfer from Item

## Overview

Repository: [Xtry333/Coinage](https://github.com/Xtry333/Coinage).

Revised against [`f69832e`](https://github.com/Xtry333/Coinage/commit/f69832ed621869aee00427179b80595134cd8039), following variable purchase quantities, six-decimal unit prices and separate transfer names/descriptions. See [packaging requirements](https://github.com/Xtry333/Coinage/blob/master/requirements/item-packaging.md).

**Recommendation:** Implement Quick Add Transfer as an item-centric purchase dialog backed by the existing transfer creation logic. There is no need to introduce a separate type of transfer or a new database entity.

The existing architecture already provides most of the necessary functionality:

- `CreateEditTransferComponent` accepts `initialData` through `NewTransferObject`.
- `ItemShoppingListComponent` supports preselected items, historical prices, packaging, quantities and discounts.
- `PackagingSelectorComponent` and shared packaging utilities already support variable units and reject lossy compatible-unit conversions.
- The transfer editor supports embedded usage through `redirectAfterSave` and `saveSuccess`.
- The item details page already contains purchase history, packaging variants, category and tags.
- Archived items are explicitly distinguished from items available for new transfers.

The main missing piece is a streamlined entry point and intelligent default selection.

## 1. Proposed UX

Introduce three entry points, all using the same underlying workflow.

```text
┌─────────────────────────────────────────────┐
│ Coca-Cola Original                          │
│ Beverages · Coca-Cola                       │
│                                             │
│ [+ Add transfer]           [Edit item]      │
├─────────────────────────────────────────────┤
│ Available packaging                         │
│ 500 ml bottle                           [+] │
│ Last price: 4.49 PLN                        │
│ 1.5 L bottle                            [+] │
│ Last price: 7.99 PLN                        │
│ 6 × 330 ml cans                         [+] │
│ Last price: 19.99 PLN                       │
├─────────────────────────────────────────────┤
│ Transfers with item                         │
│ Lidl                         4.49 PLN [Copy]│
│ 29 Nov 2026 · 500 ml bottle                 │
│ Biedronka                    4.29 PLN [Copy]│
│ 21 Nov 2026 · 500 ml bottle                 │
└─────────────────────────────────────────────┘
```

_Proposed item details layout using illustrative data._

| Entry point         | Behaviour                                                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add transfer        | Opens a purchase dialog with the item preselected.                                                                                                                               |
| Packaging `+`       | Opens the dialog with a specific packaging variant selected.                                                                                                                     |
| Historical purchase | Suggests the historical packaging, price and contractor; requires confirmation or a replacement for archived packaging. Creates a new line, never reuses the historical line ID. |

Make **Add transfer** the primary action and demote **Edit item** to a secondary action. Recording purchases is likely to be more frequent than modifying product definitions.

## 2. Quick Add dialog

The dialog should prioritise the actual purchase information rather than expose the entire transfer model.

```text
┌─────────────────────────────────────────────┐
│ Add transfer                      Quick add │
│                                             │
│ Coca-Cola Original                          │
│ Groceries / Beverages                       │
├─────────────────────────────────────────────┤
│ Packaging                                   │
│ [500 ml bottle                           ▾] │
│                                             │
│ Packages              Price/package (PLN)   │
│ [−] [1] [+]           [4.49               ] │
│                       Suggested from history│
│                                             │
│ Paid from                                   │
│ [Main bank account · PLN                 ▾] │
│                                             │
│ Contractor            Purchase date         │
│ [Lidl            ▾]   [2026-12-01         ] │
│                                             │
│ Additional details                        ▾ │
│                                             │
├─────────────────────────────────────────────┤
│ Total amount                                │
│ 4.49 PLN                    [Save transfer] │
│                                             │
│          [Continue in full editor]          │
└─────────────────────────────────────────────┘
```

Expanded additional details:

| Field                  | Example               |
| ---------------------- | --------------------- |
| Discount (PLN)         | 0                     |
| Name                   | Coca-Cola Original    |
| Description (optional) | Empty                 |
| Category               | Groceries / Beverages |
| Transfer tags          | Add tags              |

Prototype behaviour:

- Packaging options: 500 ml bottle (4.49 PLN), 1.5 L bottle (7.99 PLN), 6 × 330 ml cans (19.99 PLN), unspecified packaging (manual price).
- Fixed package quantity can be entered directly or adjusted using increment/decrement controls. For variable packages, show decimal input with the selected unit and a price-per-unit label; do not force whole-number increments.
- Rate inputs accept up to six decimal places; show sufficient precision and the currency of the selected account.
- Keep an unknown price distinct from an explicitly confirmed zero price; prevent saving until required numeric inputs are valid.
- Account options: main bank account, cash, credit card.
- Contractor options: Lidl, Biedronka, other, unspecified.
- Total updates as `roundMoney(quantity × unit price) − wholeLineDiscount`; sum rounded net lines using the shared money utilities. Discounts and transfer totals remain two-decimal monetary amounts.
- Negative totals must be flagged and cannot be saved as ordinary purchases.
- Continue in full editor preserves the current draft.

The ideal workflow for a recurring purchase should require just opening the dialog, verifying the price and saving. For weighed or metered items, the actual quantity must also be confirmed.

### Variable-quantity dialog example

```text
Add transfer — Apples
Packaging: Loose / variable quantity · kg
Quantity (kg)          Price (PLN/kg)
[0.420]                [18.000000]
Suggested rate: 18 PLN/kg · matching history
Paid from: Main bank account · PLN
Contractor: Lidl
Total: 7.56 PLN                     [Save transfer]
```

The selected package's `quantityUnit` controls the purchase basis, not its fixed measurements. A 1 kg bag is priced per bag; a variable kg variant is priced per kg. An explicitly unmeasured/no-packaging selection must not imply kg or any other unit.

## 3. Intelligent defaults

Coinage should suggest values based on historical usage while avoiding assumptions that could introduce incorrect financial records.

| Field          | Default                                                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Item           | Selected item                                                                                                                          |
| Name           | Item name                                                                                                                              |
| Description    | Empty; optional note                                                                                                                   |
| Date           | Today                                                                                                                                  |
| Quantity       | 1 for fixed/unspecified packages; blank for variable quantities until entered (historical quantity only for an explicit repeat action) |
| Packaging      | Explicit active variant from entry context; otherwise active preferred variant, then last used active variant. Preserve explicit null. |
| Unit price     | Last compatible purchase rate for selected package, quantity basis and currency; otherwise blank                                       |
| Category       | Item category                                                                                                                          |
| Origin Account | Last used compatible account                                                                                                           |
| Target Account | Existing expense account resolution                                                                                                    |
| Contractor     | Last contractor used for this item                                                                                                     |
| Discount       | 0                                                                                                                                      |
| Transfer tags  | None directly assigned                                                                                                                 |
| Inherited tags | Automatically derived from item                                                                                                        |

### Price resolution

Use exact package identity for fixed packages, including unmeasured named variants. A null packaging selection is its own history group. Never infer a fixed-package price from a normalized comparison rate.

```mermaid
flowchart TD
    A[Exact item, package, contractor and currency] -->|No match| B[Exact item, package and currency]
    B -->|No match| C{Variable quantity?}
    C -->|Yes| D[Optional compatible variable-unit history in same currency]
    C -->|No| E[Require manual price]
    D -->|No safe match| E
```

For compatible variable-unit history, suggest a converted rate only when representable at six decimal places, using the existing unit conversion rules. Label the source unit, price, contractor and date. For a populated draft, use `convertPackagingPurchase` to convert both quantity and rate, rejecting lossy conversion; do not change the discount. Do not silently overwrite an edited price when account, contractor or packaging changes. Clear or mark stale suggestions and require confirmation. On incompatible basis changes require explicit re-entry/confirmation of quantity and rate rather than silently retaining their old meaning.

The current `ItemShoppingListComponent.onItemSelected()` now resets the price and suppresses a last-used variable rate (`lastPackagingQuantityUnit`). However, a last fixed-package price can still be applied to a different fixed variant. `ItemDao.getAllWithLastUsedPrice()` returns one latest price per item and its unit basis, but not the exact packaging ID or currency. It also maps missing prices to zero. `TransferWithItemDetailsDTO` exposes package identity, quantity unit and line ID, but not explicit currency. A robust resolver should use historical lines with confirmed account/transaction currency, or extend the API projection/introduce a dedicated price-suggestion endpoint. For MVP, request the price manually when the historical match cannot be verified. Use deterministic history ordering (date, transfer ID and line ID).

Extract this behaviour into a shared price suggestion service that both editors use. Reuse `PackagingSelectorComponent`, `convertPackagingPurchase`, `packagingQuantityConversion`, `measurementUnitLabel`, `purchaseStandardRates` and `roundMoney` rather than implementing a second unit system.

## 4. Supporting multiple purchases

Another workflow worth supporting is adding several items while browsing the item catalogue.

```text
┌─────────────────────────────────────────────┐
│ Transfer draft                              │
│ Lidl · Main bank account                    │
├─────────────────────────────────────────────┤
│ Coca-Cola Original                 8.98 PLN │
│ 2 × 500 ml                                  │
│ Milk 3.2%                          3.49 PLN │
│ 1 × 1 L                                     │
│ Mayonnaise                         8.99 PLN │
│ 1 × 400 ml                                  │
├─────────────────────────────────────────────┤
│ Total                             21.46 PLN │
│             [Review transfer]               │
│         [Continue browsing items]           │
└─────────────────────────────────────────────┘
```

Rather than creating a separate transfer for each product, Coinage could maintain an active transfer draft.

There would consequently be two distinct actions:

- **Add transfer** — immediately record a standalone purchase.
- **Add to draft** — append the product to an unsaved, multi-item purchase.

Implement the standalone workflow first, then introduce the persistent draft as a separate enhancement.

## 5. Angular architecture

Avoid duplicating the logic from `CreateEditTransferComponent`.

```mermaid
flowchart TD
    A[Item details] --> C[QuickAddTransferDialog]
    B[Item catalogue] --> C
    C --> D[TransferDraftService]
    D --> E[Full transfer editor]
    D --> F[Transfer save service]
    E --> F
    F --> G[Existing API]
```

### Suggested feature structure

```text
features/
└── transfers/
    ├── components/
    │   ├── quick-add-transfer-dialog/
    │   ├── transfer-form/
    │   └── transfer-item-form/
    ├── services/
    │   ├── transfer-draft.service.ts
    │   ├── transfer-defaults.service.ts
    │   └── transfer-save.service.ts
    └── models/
        └── transfer-draft.model.ts
```

This is a proposed feature structure, not a requirement to reorganise the existing project immediately.

### Entry point contract

Rather than passing the entire item DTO to the dialog, introduce a small context object.

```typescript
export interface QuickAddTransferContext {
    itemId: number;
    // undefined: resolve default; null: explicitly no packaging
    packagingId?: number | null;
    sourceTransferItemId?: number;
    contractorId?: number;
}
```

This allows the same dialog to be opened from the item details page, packaging section, catalogue, historical purchase or potentially a barcode scanner in the future.

### Reuse existing initial data

The existing `NewTransferObject` already supports almost everything needed to initialise the full editor:

```typescript
export interface NewTransferObject {
    name: string;
    description?: string | null;
    amount: number;
    date: string;
    categoryId?: number;
    contractorId?: number | null;
    originAccountId?: number;
    targetAccountId?: number | null;
    items?: ShoppingListItem[];
    tagIds?: number[];
}
```

Use this as the initial integration contract rather than introduce another nearly identical DTO. Populate `ShoppingListItem.packagingId` and `ShoppingListItem.packagingQuantityUnit` together when constructing the initial draft. The latter is a client-side numeric basis; the API resolves the stored unit from the selected package ID. Preserve both when handing off to the full editor.

```typescript
// Illustrative variable-quantity purchase; IDs come from the selected catalog item/variant.
const line = Object.assign(new ShoppingListItem(item.id, item.itemName, 0.42, 18, roundMoney(0.42 * 18), 0, item.categoryId, null, item.tags, packaging.id), {
    packagingQuantityUnit: packaging.quantityUnit ?? null,
});
```

Use a new line with no historical `transferItemId`, even when repeating a previous purchase. Fetch active package variants with the existing package endpoint; historical package data is not an authoritative list of currently available variants.

In the longer term, a shared draft model could replace it if the full and quick editors need more sophisticated state management.

## 6. Findings from the existing implementation

| Finding                                                                                                            | Suggested change                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initialData` is processed in both `ngOnInit()` and `clearInputData()`                                             | Consolidate draft initialisation.                                                                                                                        |
| The editor interprets the route's `id` parameter as a transfer ID                                                  | Explicitly distinguish embedded creation from route-based editing. Otherwise, embedding it on an item route risks loading a transfer with the item's ID. |
| Initial items are copied using a shallow array spread                                                              | Clone individual draft items to prevent accidental mutation of the original data.                                                                        |
| Historical price is item-specific; the latest DTO now includes the unit basis but not package identity or currency | Resolve against the selected packaging, currency and compatible unit; preserve unknown versus zero.                                                      |
| Package selector and shopping list already implement safe compatible conversions                                   | Reuse them; add explicit reconfirmation for incompatible/fixed-variable changes.                                                                         |
| `ItemPackagingService.resolve()` checks ownership but does not reject archived variants                            | Filter archived choices for new purchases; decide whether to enforce this server-side for new lines while allowing historical edits/backdated purchases. |
| Transfer line DTO accepts general numeric unit price; database stores six decimals                                 | Validate representability at six decimals at the appropriate boundary and use shared rounding for gross totals.                                          |
| `saveSuccess` emits `void`                                                                                         | Return the created transfer ID so the dialog can close, refresh item history and offer navigation.                                                       |
| Last used account is stored before save confirmation                                                               | Update preferences only after successful creation.                                                                                                       |
| Date formatting assumes dot-separated locale output                                                                | Use a locale-independent local date formatter.                                                                                                           |
| No explicit submission-in-progress guard in the reviewed save method                                               | Prevent accidental duplicate transfers.                                                                                                                  |

Relevant source files:

- [CreateEditTransferComponent](https://github.com/Xtry333/Coinage/blob/master/packages/coinage-webapp/src/app/create-edit-transfer/create-edit-transfer.component.ts)
- [ItemShoppingListComponent](https://github.com/Xtry333/Coinage/blob/master/packages/coinage-webapp/src/app/create-edit-transfer/item-shopping-list/item-shopping-list.component.ts)
- [TransferItemDetailsComponent](https://github.com/Xtry333/Coinage/blob/master/packages/coinage-webapp/src/app/transfer-item-details/transfer-item-details.component.ts)

## 7. Edge cases specific to Coinage

The existing model is more sophisticated than a typical expense tracker, so the quick workflow must preserve its semantics.

- **Fixed packaging:** Purchasing two six-packs should record quantity `2` with the six-pack packaging ID, not quantity `12` with individual packaging. Derive contents from measurement arrays; do not infer pieces from deprecated `itemCount`.
- **Variable packaging:** Purchasing 0.42 kg at 18 PLN/kg records quantity `0.42`, rate `18`, selected kg package ID and gross total `7.56`. Variable variants cannot contain or be contained by other variants and cannot have fixed contents.
- **Compatible units:** Switching kg to g converts 0.42 kg × 18 PLN/kg into 420 g × 0.018 PLN/g. Reject lossy conversions and keep the original selection/values. No automatic conversion between fixed and variable bases or incompatible dimensions.
- **No packaging:** `undefined` means resolve an initial default; `null` explicitly means no packaging. Clearing retains the numeric draft basis for reselection, but saving without a package omits the unit. Display a warning and require confirmation.
- **Archived packaging:** A replaced size or quantity basis has a new ID. Do not automatically copy an archived variant into a new purchase or substitute its successor's rate; show the old history and require an active selection or explicit loose choice. Existing historical edits retain their original selection.
- **Inline packaging creation:** Reuse the existing selector and validation. Packaging is saved independently; cancelling a transfer does not undo a created variant.
- **Quantity summaries:** Keep package counts, kg, litres, etc. separate using `packagingQuantitySummary`; do not sum incompatible bases.
- **Signed item prices:** Transfer amounts must remain nonnegative, even though individual item prices can be negative. Refunds should use an explicitly selected money direction rather than silently reversing accounts.
- **Linked items:** [Linked-item rules](linked-item-rules.md) can include bottle deposits or other companions in the Quick Add subtotal. Review, override or remove the suggested lines before saving.
- **Tags:** Preserve the distinction between directly assigned transfer tags and inherited item tags. Do not copy inherited tags as direct assignments.
- **Archived items:** Disable new purchase creation while retaining historical purchase visibility.
- **Currencies:** Never reuse a numerical historical price from a different currency without explicitly resolving its value.

## 8. Suggested implementation roadmap

### Phase 1 — Prefilled transfer editor

_Low effort · No expected API changes_

Add an item details action that opens the existing editor with preselected item, quantity basis, category and packaging. Update `NewTransferObject` mapping and fix embedded route handling. Do not populate unknown or unverified prices.

### Phase 2 — Dedicated quick-add dialog

_Medium effort_

Extract shared saving logic and expose only essential purchase fields. Reuse the existing package selector, dynamic labels, conversion and rounding helpers.

### Phase 3 — Context-aware purchase defaults

_Medium effort · Potential API changes_

Introduce package-ID-, currency- and quantity-basis-aware price history, contractor suggestions and compatible account selection.

### Phase 4 — Persistent transfer draft

_Additional feature_

Collect multiple purchases while navigating the item catalogue.

## 9. Acceptance tests

| Scenario                                            | Expected behaviour                                                                                 |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Two six-packs at 19.99 PLN                          | Quantity 2, whole-pack rate 19.99, gross 39.98                                                     |
| Weighed item: 0.42 kg at 18 PLN/kg                  | Gross 7.56; kg labels and decimal input                                                            |
| Switch kg to g                                      | Quantity 420, rate 0.018, gross 7.56; discount unchanged                                           |
| Conversion loses six-decimal precision              | Reject; retain selection, rate, quantity and total                                                 |
| Fixed-to-variable or incompatible unit switch       | Require explicit entry/confirmation of quantity and rate                                           |
| Clear a variable package                            | Retain draft basis for reselection; warn that explicit loose save omits unit                       |
| Preferred variant differs from latest fixed variant | Never reuse the other variant's raw price                                                          |
| Historical purchase in another currency             | Do not automatically reuse its rate                                                                |
| Never-purchased item                                | Blank price, not an assumed free purchase                                                          |
| Repeat an archived package                          | Require active package choice; never silently reinterpret old rate                                 |
| Continue in full editor                             | Preserve name, description, item, packaging ID, numeric basis, quantity, precise rate and discount |
| Repeat a historical line                            | New transfer and line IDs; original remains unchanged                                              |
| Signed price/discount produces negative transfer    | Reject ordinary purchase; explicit refund workflow                                                 |
| Double-click Save                                   | At most one transfer is created                                                                    |

## Final recommendation

Aim for three complementary ways of recording financial activity in Coinage:

| Workflow       | Starting point     | Best suited for                        |
| -------------- | ------------------ | -------------------------------------- |
| Transfer-first | Transfer editor    | General expenses and account movements |
| Item-first     | Quick Add dialog   | Recurring individual purchases         |
| Receipt-first  | Receipt processing | Large, multi-item purchases            |

All three should eventually produce the same transfer draft model and use the same persistence logic. The difference should be how the draft is populated, not how the transfer is stored.

## Review scope

This revised review compares the repository's `master` at `f69832e` with the previous review at `5a6adbf` using static source inspection. Proposed stricter confirmation and price-default rules are recommendations, not claims about existing behavior. The application was not run, its tests were not executed and no repository files were modified. The UX examples are proposed designs rather than screenshots of the current implementation.

For this Markdown revision, UI prototypes are static text wireframes and architecture diagrams are Mermaid flowcharts. The repository document has not been overwritten.
