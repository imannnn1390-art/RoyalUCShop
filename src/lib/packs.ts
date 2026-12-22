export const UC_PACKS = {
  "60": { uc: 60, bonus: 0, toman: 89_000, tag: "" },
  "325": { uc: 325, bonus: 25, toman: 449_000, tag: "پرفروش" },
  "660": { uc: 660, bonus: 60, toman: 899_000, tag: "محبوب" },
  "1800": { uc: 1800, bonus: 180, toman: 2_390_000, tag: "بهترین" },
} as const;

export function isPackId(value: string): value is keyof typeof UC_PACKS {
  return Object.hasOwn(UC_PACKS, value);
}

export type CheckoutItem = {
  packId: keyof typeof UC_PACKS;
  quantity: number;
};

export function parseCheckoutItems(value: unknown): CheckoutItem[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 4) return null;

  const items: CheckoutItem[] = [];
  const seenPackIds = new Set<string>();
  for (const item of value) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("packId" in item) ||
      typeof item.packId !== "string" ||
      !isPackId(item.packId) ||
      !("quantity" in item) ||
      typeof item.quantity !== "number" ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 99 ||
      seenPackIds.has(item.packId)
    ) {
      return null;
    }
    seenPackIds.add(item.packId);
    items.push({ packId: item.packId, quantity: item.quantity });
  }
  return items;
}

export function isValidPlayerId(value: string): boolean {
  return /^\d{6,12}$/.test(value);
}
