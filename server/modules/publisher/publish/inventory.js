// Etsy inventory from the panel's price table: one product per size × frame
// (× style on multi-set listings).
// Sizes / frames with no price at all are left out of the dropdowns; the
// remaining holes are sent as disabled combinations. Every product carries the
// same SKU — the product code — so any order maps straight back to it.

// Etsy's custom variation properties. 516 is the third one (Etsy's
// three-variation launch); multi-set listings use it for "Style".
export const PROPERTY_SIZE = 513;
export const PROPERTY_FRAME = 514;
export const PROPERTY_STYLE = 516;
// Etsy caps listings whose price varies on every property at 400 products.
export const MAX_PRODUCTS_ALL_PROPERTIES = 400;

// style: { label, values } adds the third variation; every style repeats the
// size × frame prices unchanged.
export function buildInventory({ sku, pricing, readinessStateId, quantity, style = null }) {
  const { table, labels } = pricing;
  const priced = (size, frame) => typeof table[size]?.[frame] === "number" && table[size][frame] > 0;
  const sizes = pricing.sizes.filter((s) => pricing.frames.some((f) => priced(s, f)));
  const frames = pricing.frames.filter((f) => sizes.some((s) => priced(s, f)));

  const styles = style ? style.values : [null];
  const combos = styles.flatMap((styleValue) => frames.flatMap((frame) => sizes.map((size) => ({ styleValue, frame, size }))));
  const products = combos.map(({ styleValue, frame, size }) => {
    const enabled = priced(size, frame);
    return {
      sku,
      property_values: [
        { property_id: PROPERTY_FRAME, property_name: labels.frame, values: [frame] },
        { property_id: PROPERTY_SIZE, property_name: labels.size, values: [size] },
        ...(styleValue ? [{ property_id: PROPERTY_STYLE, property_name: style.label, values: [styleValue] }] : [])
      ],
      offerings: [
        {
          // Etsy needs a price on disabled offerings too; it is never shown.
          price: enabled ? table[size][frame] : pricing.min,
          quantity,
          is_enabled: enabled,
          readiness_state_id: readinessStateId
        }
      ]
    };
  });
  // Etsy accepts zero, one or ALL variation properties in *_on_property, so
  // with three variations the price is declared on all three.
  const priceOn = style ? [PROPERTY_FRAME, PROPERTY_SIZE, PROPERTY_STYLE] : [PROPERTY_FRAME, PROPERTY_SIZE];
  return {
    body: {
      products,
      price_on_property: priceOn,
      quantity_on_property: [],
      sku_on_property: []
    },
    // Needed by PUT /inventory to accept a third variation.
    query: style ? { max_variations_supported: 3 } : undefined,
    summary: {
      sizes: sizes.length,
      frames: frames.length,
      styles: style ? style.values.length : 0,
      products: products.length,
      enabled: products.filter((p) => p.offerings[0].is_enabled).length
    }
  };
}
