export type ProductOption = { id: string; name: string; available: boolean; note?: string };

/** Products offered in the UI. A product is selectable only after its rulebook is loaded. */
export const PRODUCTS: ProductOption[] = [
  { id: 'cinnamon', name: 'Ceylon Cinnamon', available: true },
  { id: 'pepper', name: 'Black Pepper', available: false, note: 'Rulebook coming' },
];

export const DEFAULT_PRODUCT = 'cinnamon';
