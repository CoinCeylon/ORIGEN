'use client';

import { PRODUCTS } from '@/lib/products';
import { useProduct } from '@/lib/ProductContext';

export function ProductSwitcher() {
  const { product, setProduct } = useProduct();
  return (
    <label className="block text-xs text-stone-500">
      Product
      <select value={product} onChange={(event) => setProduct(event.target.value)} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white px-2 py-2 text-sm text-stone-800">
        {PRODUCTS.map((item) => <option key={item.id} value={item.id} disabled={!item.available}>{item.name}{item.note ? ` · ${item.note}` : ''}</option>)}
      </select>
    </label>
  );
}
