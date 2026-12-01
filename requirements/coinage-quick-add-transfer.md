# Coinage — Quick Add Transfer from Item

## Overview

Repository: [Xtry333/Coinage](https://github.com/Xtry333/Coinage).

**Recommendation:** Implement Quick Add Transfer as an item-centric purchase dialog backed by the existing transfer creation logic. There is no need to introduce a separate type of transfer or a new database entity.

The existing architecture already provides most of the necessary functionality:

- `CreateEditTransferComponent` accepts `initialData` through `NewTransferObject`.
- `ItemShoppingListComponent` supports preselected items, historical prices, packaging, quantities and discounts.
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

*Proposed item details layout using illustrative data.*

| Entry point | Behaviour |
|---|---|
| Add transfer | Opens a purchase dialog with the item preselected. |
| Packaging `+` | Opens the dialog with a specific packaging variant selected. |
| Historical purchase | Reuses the packaging, price and contractor from that purchase. |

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
│ Quantity              Unit price (PLN)      │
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

| Field | Example |
|---|---|
| Discount (PLN) | 0 |
| Description | Coca-Cola Original |
| Category | Groceries / Beverages |
| Transfer tags | Add tags |

Prototype behaviour:

- Packaging options: 500 ml bottle (4.49 PLN), 1.5 L bottle (7.99 PLN), 6 × 330 ml cans (19.99 PLN), unspecified packaging (manual price).
- Quantity can be entered directly or adjusted using increment/decrement controls.
- Account options: main bank account, cash, credit card.
- Contractor options: Lidl, Biedronka, other, unspecified.
- Total updates as `quantity × unit price − discount`.
- Negative totals must be flagged and cannot be saved as ordinary purchases.
- Continue in full editor preserves the current draft.

The ideal workflow for a recurring purchase should require just opening the dialog, verifying the price and saving.

## 3. Intelligent defaults

Coinage should suggest values based on historical usage while avoiding assumptions that could introduce incorrect financial records.

| Field | Default |
|---|---|
| Item | Selected item |
| Description | Item name |
| Date | Today |
| Quantity | 1 |
| Packaging | Preferred variant, otherwise last used |
| Unit price | Last purchase price for selected packaging and currency |
| Category | Item category |
| Origin account | Last used compatible account |
| Target account | Existing expense account resolution |
| Contractor | Last contractor used for this item |
| Discount | 0 |
| Transfer tags | None directly assigned |
| Inherited tags | Automatically derived from item |

### Price resolution

This is particularly important now that Coinage supports multiple packaging variants.

```mermaid
flowchart TD
    A[Same item, packaging, contractor and currency] -->|No match| B[Same item, packaging and currency]
    B -->|No match| C[Require manual price entry]
```

The current `ItemShoppingListComponent.onItemSelected()` simply assigns `item.lastUnitPrice`. This could become problematic when a product is available individually and in multipacks, or has been purchased in different currencies.

Extract this behaviour into a shared price suggestion service that both editors use.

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
    description: string;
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

Use this as the initial integration contract rather than introduce another nearly identical DTO.

In the longer term, a shared draft model could replace it if the full and quick editors need more sophisticated state management.

## 6. Findings from the existing implementation

| Finding | Suggested change |
|---|---|
| `initialData` is processed in both `ngOnInit()` and `clearInputData()` | Consolidate draft initialisation. |
| The editor interprets the route's `id` parameter as a transfer ID | Explicitly distinguish embedded creation from route-based editing. Otherwise, embedding it on an item route risks loading a transfer with the item's ID. |
| Initial items are copied using a shallow array spread | Clone individual draft items to prevent accidental mutation of the original data. |
| Historical price is item-specific, rather than packaging-specific | Resolve price against the selected packaging and currency. |
| `saveSuccess` emits `void` | Return the created transfer ID so the dialog can close, refresh item history and offer navigation. |
| Last used account is stored before save confirmation | Update preferences only after successful creation. |
| Date formatting assumes dot-separated locale output | Use a locale-independent local date formatter. |
| No explicit submission-in-progress guard in the reviewed save method | Prevent accidental duplicate transfers. |

Relevant source files:

- [CreateEditTransferComponent](https://github.com/Xtry333/Coinage/blob/master/packages/coinage-webapp/src/app/create-edit-transfer/create-edit-transfer.component.ts)
- [ItemShoppingListComponent](https://github.com/Xtry333/Coinage/blob/master/packages/coinage-webapp/src/app/create-edit-transfer/item-shopping-list/item-shopping-list.component.ts)
- [TransferItemDetailsComponent](https://github.com/Xtry333/Coinage/blob/master/packages/coinage-webapp/src/app/transfer-item-details/transfer-item-details.component.ts)

## 7. Edge cases specific to Coinage

The existing model is more sophisticated than a typical expense tracker, so the quick workflow must preserve its semantics.

- **Packaging:** Purchasing two six-packs should record quantity `2` with the six-pack packaging ID, not quantity `12` with individual packaging.
- **Signed item prices:** Transfer amounts must remain nonnegative, even though individual item prices can be negative. Refunds should use an explicitly selected money direction rather than silently reversing accounts.
- **Linked items:** The proposed [linked-item rules](https://github.com/Xtry333/Coinage/blob/master/requirements/linked-item-rules.md) could eventually allow bottle deposits or other companion items to be automatically included in the quick-add subtotal.
- **Tags:** Preserve the distinction between directly assigned transfer tags and inherited item tags. Do not copy inherited tags as direct assignments.
- **Archived items:** Disable new purchase creation while retaining historical purchase visibility.
- **Currencies:** Never reuse a numerical historical price from a different currency without explicitly resolving its value.

## 8. Suggested implementation roadmap

### Phase 1 — Prefilled transfer editor

*Low effort · No expected API changes*

Add an item details action that opens the existing editor with preselected item, quantity, category and packaging.

### Phase 2 — Dedicated quick-add dialog

*Medium effort*

Extract shared saving logic and expose only essential purchase fields.

### Phase 3 — Context-aware purchase defaults

*Medium effort · Potential API changes*

Introduce packaging-aware price history, contractor suggestions and compatible account selection.

### Phase 4 — Persistent transfer draft

*Additional feature*

Collect multiple purchases while navigating the item catalogue.

## Final recommendation

Aim for three complementary ways of recording financial activity in Coinage:

| Workflow | Starting point | Best suited for |
|---|---|---|
| Transfer-first | Transfer editor | General expenses and account movements |
| Item-first | Quick Add dialog | Recurring individual purchases |
| Receipt-first | Receipt processing | Large, multi-item purchases |

All three should eventually produce the same transfer draft model and use the same persistence logic. The difference should be how the draft is populated, not how the transfer is stored.

## Review scope

This review is based on the repository's default `master` branch and static source inspection. The application was not run, its tests were not executed and no repository files were modified. The UX examples are proposed designs rather than screenshots of the current implementation.

For this Markdown transcription, interactive UI prototypes have been represented as static text wireframes with behavioural notes, and architecture diagrams as Mermaid flowcharts.
