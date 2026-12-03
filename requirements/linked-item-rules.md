# Linked-item rules

Status: Implemented for item editing, transfer entry (including Quick Add), and receipt review.

Generic linked-item rules automatically add or suggest companion items when a product is added to a purchase. The existing item/package model supports this approach without special-casing deposits.

## Example

Configure Red Bull with:

> Automatically add **Kaucja**, quantity **1 per purchased unit**, at a configured deposit price.

The resulting purchase lines would be:

```text
Red Bull       × 12
  ↳ Kaucja     × 12
```

For multipacks, distinguish:

- **12 individual cans:** purchase quantity 12 × multiplier 1.
- **One 12-pack:** purchase quantity 1 × declared package count 12.

Missing package counts require configuration—not guessing.

## Rule configuration

Open an item for editing and use **Linked-item rules**, below **Packaging variants**. Each rule has:

| Field                          | Purpose                              |
| ------------------------------ | ------------------------------------ |
| Source item + optional package | When the rule applies                |
| Added item + optional package  | What to add                          |
| Quantity basis and multiplier  | Per purchased unit or declared piece |
| Default unit price + currency  | Optional price suggestion            |
| Mode                           | Automatically add or suggest         |

The same model works for accessories, service charges, disposal fees and other companion items. A package-specific rule replaces the item default for the same companion item; defaults for other companions still apply.

Use **Per purchased unit** for individual cans and **Per declared piece** for multipacks. A piece-based rule uses the declared count, including counts derived from package containment. When the selected package has no count, the purchase editor asks for packaging with a count or a rule change. Default prices apply only in the payment account's currency. Automatic rules without a usable default are shown as suggestions and need an entered price.

## Required behavior

- Keep the generated item as a **separate financial line**, displayed below its parent.
- Link it to the **specific purchase line**, not merely the product.
- Changing the parent quantity updates linked quantities.
- Allow users to unlink, override, or remove companions without silently recreating them.
- Prevent duplicates and recursive rule chains.
- Preserve saved quantities and prices: changing a rule must **not rewrite historical purchases**.
- Receipt imports should offer linking an already-detected deposit instead of adding another.
- Deposit returns remain independent negative-price lines.

## Saving purchases

Linked items follow the parent into the same transfer, even when the companion has a different catalog category. Receipt review can link a detected companion using its receipt quantity and price; it does not add a duplicate. Negative-price returns remain separate. Only original purchase lines get rules, so companions never generate more companions.

Saved links use the quantity factor and price recorded at purchase time. Editing a companion's quantity keeps the link with a fixed quantity. Unlinking keeps the financial line independent. Removing the parent also leaves saved companions as independent lines. Rule edits apply to new purchases.

The database migration adds rule storage and links between purchase lines. Run `yarn migration:run` for local development; production startup applies pending migrations.
