import { create } from 'zustand';

export interface CartItem {
  sku: string;
  slug: string;
  name: string;
  retailPricePaise: number;
  qty: number;
  imageUrl?: string | null;
}

interface CartState {
  items: CartItem[];
  addItem: (item: Omit<CartItem, 'qty'>, qty?: number) => void;
  updateQty: (sku: string, qty: number) => void;
  removeItem: (sku: string) => void;
  clearCart: () => void;
  getTotalItems: () => number;
  getTotalPricePaise: () => number;
}

const STORAGE_KEY = 'customer_cart_items';

function loadCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveCart(items: CartItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export const useCartStore = create<CartState>((set, get) => ({
  items: loadCart(),

  addItem: (item, qty = 1) => {
    set((state) => {
      const existing = state.items.find((i) => i.sku === item.sku);
      let updated: CartItem[];
      if (existing) {
        updated = state.items.map((i) =>
          i.sku === item.sku ? { ...i, qty: i.qty + qty } : i
        );
      } else {
        updated = [...state.items, { ...item, qty }];
      }
      saveCart(updated);
      return { items: updated };
    });
  },

  updateQty: (sku, qty) => {
    set((state) => {
      let updated: CartItem[];
      if (qty <= 0) {
        updated = state.items.filter((i) => i.sku !== sku);
      } else {
        updated = state.items.map((i) => (i.sku === sku ? { ...i, qty } : i));
      }
      saveCart(updated);
      return { items: updated };
    });
  },

  removeItem: (sku) => {
    set((state) => {
      const updated = state.items.filter((i) => i.sku !== sku);
      saveCart(updated);
      return { items: updated };
    });
  },

  clearCart: () => {
    saveCart([]);
    set({ items: [] });
  },

  getTotalItems: () => {
    return get().items.reduce((sum, item) => sum + item.qty, 0);
  },

  getTotalPricePaise: () => {
    return get().items.reduce((sum, item) => sum + item.qty * item.retailPricePaise, 0);
  }
}));
