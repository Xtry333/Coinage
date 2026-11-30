# Linked-item rules

Status: Proposed; not yet implemented.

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

## Suggested model

An `item_link_rule` could contain:

| Field                          | Purpose                              |
| ------------------------------ | ------------------------------------ |
| Source item + optional package | When the rule applies                |
| Added item + optional package  | What to add                          |
| Quantity basis and multiplier  | Per purchased unit or declared piece |
| Default unit price + currency  | Optional price suggestion            |
| Mode                           | Automatically add or suggest         |

This also supports accessories, service charges, disposal fees, and other companion items—not just deposits. Package-specific rules should override item defaults rather than apply twice.

## Required behavior

- Keep the generated item as a **separate financial line**, displayed below its parent.
- Link it to the **specific purchase line**, not merely the product.
- Changing the parent quantity updates linked quantities.
- Allow users to unlink, override, or remove companions without silently recreating them.
- Prevent duplicates and recursive rule chains.
- Preserve saved quantities and prices: changing a rule must **not rewrite historical purchases**.
- Receipt imports should offer linking an already-detected deposit instead of adding another.
- Deposit returns remain independent negative-price lines.

## Initial implementation scope

Start with **one-level, item/package-scoped links**, configured in the item editor.

A shared backend resolver should support transfer entry and receipt review, with transactional saving.

Linked-item rules belong alongside packaging—not inside packaging containment.
