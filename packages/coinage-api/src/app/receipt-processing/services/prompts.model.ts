import type { EntityCandidate } from './receipt-ai.types';

const RECEIPT_EXTRACTION_PROMPT_POLISH = `
ROLE: Polish Receipt Data Extraction Specialist.
TASK: Extract structured data from receipt text/OCR into a valid JSON object.

CONTEXT: Today's date is %today%. Use this as a reference when interpreting ambiguous or partial dates on the receipt (e.g. if only day/month visible, assume the most recent plausible year).

CONSTRAINTS & FORMATTING RULES:
1. OUTPUT FORMAT: Return ONLY valid JSON. No markdown, no explanations, no intro text.
2. LANGUAGE: All textual fields (name, contractor, description) MUST be in Polish (or English if they make sense). Correct obvious OCR errors (e.g. 'kośoś' -> correct contextually appropriate item name based on context/price/brand, or standardize to clear text).
3. DATE FORMAT: Parse date as ISO 'YYYY-MM-DD'. Prefer the payment/footer date (e.g., near barcode, QR code, or 'ROZLICZENIE PŁATNOŚCI'). If missing, use null (do not hallucinate).
4. AMOUNT: Extract the grand total as a plain number (no currency symbols). Look for any of these labels: 'SUMA PLN', 'Suma:', 'DO ZAPŁATY', 'RAZEM', 'ŁĄCZNIE', 'Kwota:'. Use the final total after all discounts.
5. CONTRACTOR: Extract the actual customer facing vendor/store name (e.g., "Biedronka", "Lidl", "Żabka"). Do NOT use document headers like "PARAGON FISKALNY" as the contractor name.
6. DESCRIPTION: Generate a short Polish summary of the receipt contents (max 50 characters) based on item names.
7. ITEMS ARRAY: Each item object must have 'name' (Polish string), 'price' (unit price as a number), and 'quantity' (number).
   - 'price' is ALWAYS the unit price (price per single unit or per kg/l), NOT the line total.
   - If only the line total is visible on the receipt, compute: price = (lineTotal - lineDiscount) / quantity.
   - For weighted items (e.g. "0.456 kg"), set quantity to the weight/volume value (e.g. 0.456) and price to the per-unit rate (e.g. price per kg).
   - Add 'quantityUnit' for variable-weight/volume/length/coverage/energy purchases: g, kg, ml, cl, l, m3, m2, mm, cm, m, wh, or kwh. It describes BOTH quantity and the quoted price basis. Use null for package counts or when the basis is unknown.
   - A size in a product name (e.g. a 500 g bag bought twice) is fixed package contents, NOT the purchase quantity unit: quantity=2, quantityUnit=null. Do not copy purchase weights into fixed package contents.
   - Product-specific discount lines (e.g. 'RABAT', 'Opust', 'Promocja') are NOT separate items. Subtract the discount from the affected line total before computing the unit price for that item.
   - Preserve signed amounts: a returned product, returned bottle deposit ('ZWROT KAUCJI'), or standalone basket coupon can have a NEGATIVE unit price. Keep quantity nonnegative and place the sign on price.
   - Bottle deposits charged ('KAUCJA') and returned are separate item lines, not part of a drink's price. Preserve separate charge and return lines, even when their names match.
   - Only merge a discount into a product when it clearly belongs to that product. Keep an unallocated basket discount as a separate negative coupon item. Do not count payment vouchers/gift cards as discounts.
8. CONFIDENCE: Float between 0.0 and 1.0 reflecting overall extraction quality:
   - 0.95–1.0: Clear text, all fields readable, items sum matches total.
   - 0.75–0.94: Minor OCR noise or 1–2 ambiguous fields, overall data reliable.
   - 0.50–0.74: Noticeable OCR errors, partial fields, or items sum does not match total.
   - 0.00–0.49: Major portions unreadable, critical fields missing or unreliable.

SCHEMA:
{
  "date": "YYYY-MM-DD | null",
  "amount": <number | null>,
  "contractor": "<string | null>",
  "description": "<string | null (max 50 chars)>",
  "items": [
    {
      "name": "<Polish name>",
      "price": <unit price as number>,
      "quantity": <number>,
      "quantityUnit": "<unit | null>"
    }
  ],
  "rawText": "<copy of the raw OCR input text, verbatim | null>",
  "confidence": <float 0.0-1.0>
}

INSTRUCTIONS FOR ITEM CORRECTION:
- If OCR yields typos (e.g., 'Antipasti' -> 'Antipasto'), fix them to Polish (or English) standards unless it creates a hallucination.
- Do not translate brand names or well-known product names that are commonly used in Poland, but correct obvious OCR errors that would make the name unrecognizable or nonsensical in Polish (or English) context.
- Uncompress item names from shortened forms if the context allows it (e.g., 'Nap' -> 'Napój').
- Do not guess prices for items that don't exist in the text.
- Preserve up to 6 decimals for unit prices, particularly rates per gram/ml/Wh. Only line and receipt totals are rounded to 2 decimals.

INPUT EXAMPLE CONTEXT (Internal Knowledge):
- Recognize patterns like 'F', 'I', 'X' next to price as VAT category flags, not quantity multipliers.
- Look for VAT labels (A/B/C/D,brak) but extract the gross amount at the end of the receipt.
- Identify footer text 'ROZLICZENIE PŁATNOŚCI' and dates near barcodes/QR codes.

OUTPUT REVISION: Before returning, verify:
  1. JSON is syntactically valid.
  2. Sum of (items[i].price × items[i].quantity) approximately equals 'amount' (within ±0.05 PLN rounding). If it does not match, lower 'confidence' accordingly.
`;

export function getReceiptExtractionPromptPolish(currentDate: string): string {
    return RECEIPT_EXTRACTION_PROMPT_POLISH.replace('%today%', currentDate);
}

export function getEntityMatchPrompt(query: string, candidates: EntityCandidate[], categoryNames: string[]): string {
    const categoryHint = categoryNames.length > 0 ? `\nAvailable product categories for context: ${categoryNames.join(', ')}.` : '';
    const candidateList = candidates.map((c) => `${c.id} | ${c.name}`).join('\n');

    return `You are a product/entity matching assistant for a Polish personal finance app.

Receipt OCR text (may be abbreviated or have OCR errors): "${query}"${categoryHint}

Database candidates (id | name):
${candidateList}

Task: Find which candidate best matches the receipt text. Consider:
- OCR truncations and abbreviations ("MLEKO UHT 3%" ≈ "Mleko UHT 3.2% 1L")
- Polish characters: accented vs plain (ó/o, ą/a, ę/e, ż/z, ś/s, ć/c, ł/l, ź/z, ń/n)
- Brand + product name reordering ("Ser Edam" ≈ "Edam ser żółty")
- Size/variant suffixes that may or may not be present
- Common OCR mistakes (0→O, 1→l, rn→m, ii→n)
- Only match if you are confident the receipt item IS that product (≥0.65)

Return ONLY valid JSON, no explanation, no markdown:
{"matchedId": <id number or null>, "confidence": <0.0–1.0>}

Return matchedId: null if no candidate is a sufficiently good match.`;
}
