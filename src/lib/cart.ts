"use client";

import { isPackId, UC_PACKS } from "@/lib/packs";

export type CartLine = {
  packId: keyof typeof UC_PACKS;
  quantity: number;
};

const STORAGE_KEY = "uc-land-cart";
const EMPTY_CART: CartLine[] = [];
let cachedStorageValue: string | null = null;
let cachedCart: CartLine[] = EMPTY_CART;

function normalizeCart(value: unknown): CartLine[] {
  if (!Array.isArray(value)) return EMPTY_CART;
  const lines = new Map<CartLine["packId"], number>();
  for (const entry of value) {
    if (
      typeof entry !== "object" ||
      entry === null ||
      !("packId" in entry) ||
      typeof entry.packId !== "string" ||
      !isPackId(entry.packId) ||
      !("quantity" in entry) ||
      !Number.isInteger(entry.quantity) ||
      typeof entry.quantity !== "number" ||
      entry.quantity < 1 ||
      entry.quantity > 99
    ) {
      continue;
    }
    lines.set(entry.packId, Math.min(99, (lines.get(entry.packId) ?? 0) + entry.quantity));
  }
  return Array.from(lines, ([packId, quantity]) => ({ packId, quantity }));
}

function readStorage(): CartLine[] {
  const storedValue = localStorage.getItem(STORAGE_KEY) ?? "[]";
  if (storedValue !== cachedStorageValue) {
    cachedStorageValue = storedValue;
    try {
      cachedCart = normalizeCart(JSON.parse(storedValue));
    } catch {
      cachedCart = EMPTY_CART;
    }
  }
  return cachedCart;
}

export function getCartSnapshot(): CartLine[] {
  return readStorage();
}

export function getServerCartSnapshot(): CartLine[] {
  return EMPTY_CART;
}

export function subscribeToCart(callback: () => void): () => void {
  const notify = () => callback();
  window.addEventListener("storage", notify);
  window.addEventListener("uc-land-cart-updated", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("uc-land-cart-updated", notify);
  };
}

function writeCart(cart: CartLine[]): void {
  const normalized = normalizeCart(cart);
  const serialized = JSON.stringify(normalized);
  localStorage.setItem(STORAGE_KEY, serialized);
  cachedStorageValue = serialized;
  cachedCart = normalized;
  window.dispatchEvent(new Event("uc-land-cart-updated"));
}

export function addCartItem(packId: CartLine["packId"]): void {
  const cart = readStorage();
  const current = cart.find((line) => line.packId === packId);
  if (current?.quantity === 99) return;
  writeCart(
    current
      ? cart.map((line) => line.packId === packId ? { ...line, quantity: line.quantity + 1 } : line)
      : [...cart, { packId, quantity: 1 }],
  );
}

export function changeCartQuantity(packId: CartLine["packId"], delta: -1 | 1): void {
  const cart = readStorage();
  writeCart(
    cart
      .map((line) => line.packId === packId
        ? { ...line, quantity: Math.max(1, Math.min(99, line.quantity + delta)) }
        : line),
  );
}

export function removeCartItem(packId: CartLine["packId"]): void {
  writeCart(readStorage().filter((line) => line.packId !== packId));
}

export function clearCart(): void {
  writeCart([]);
}
