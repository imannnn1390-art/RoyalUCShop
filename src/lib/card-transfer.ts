import "server-only";

export type CardTransferDetails = {
  bank: string;
  holder: string;
  cardNumber: string;
};

export function getCardTransferDetails(): CardTransferDetails | null {
  const bank = process.env.CARD_TRANSFER_BANK?.trim();
  const holder = process.env.CARD_TRANSFER_HOLDER?.trim();
  const cardNumber = process.env.CARD_TRANSFER_CARD_NUMBER?.replace(/[\s-]/g, "");
  if (!bank || !holder || !cardNumber || !/^\d{16}$/.test(cardNumber)) return null;
  return { bank, holder, cardNumber };
}

export async function isValidReceipt(file: File): Promise<boolean> {
  if (file.size < 1 || file.size > 5 * 1024 * 1024) return false;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return false;

  const bytes = Buffer.from(await file.slice(0, 12).arrayBuffer());
  if (file.type === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (file.type === "image/png") {
    return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  return bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
}
