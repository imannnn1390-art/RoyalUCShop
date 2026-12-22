import { randomInt, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getCardTransferDetails, isValidReceipt } from "@/lib/card-transfer";
import { isValidPlayerId, parseCheckoutItems, UC_PACKS } from "@/lib/packs";
import { createOrder, OrderConfigurationError } from "@/lib/orders";
import { deleteReceipt, uploadReceipt } from "@/lib/receipts";

function invoiceDate(date: Date): string {
  const part = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}/${part(date.getMonth() + 1)}/${part(date.getDate())} ${part(date.getHours())}:${part(date.getMinutes())}:${part(date.getSeconds())}`;
}

export async function POST(request: NextRequest) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "اطلاعات سفارش نامعتبر است." }, { status: 400 });
  }

  const playerId = form.get("playerId");
  const transferReference = form.get("transferReference");
  const rawItems = form.get("items");
  const receipt = form.get("receipt");
  if (
    typeof playerId !== "string" ||
    !isValidPlayerId(playerId) ||
    typeof transferReference !== "string" ||
    !/^[A-Za-z0-9-]{4,80}$/.test(transferReference.trim()) ||
    typeof rawItems !== "string" ||
    !(receipt instanceof File) ||
    !(await isValidReceipt(receipt))
  ) {
    return NextResponse.json(
      { error: "شناسه بازیکن، کد پیگیری و تصویر رسید معتبر الزامی است." },
      { status: 400 },
    );
  }

  let items: ReturnType<typeof parseCheckoutItems>;
  try {
    items = parseCheckoutItems(JSON.parse(rawItems));
  } catch {
    items = null;
  }
  if (!items) {
    return NextResponse.json({ error: "اقلام سبد خرید معتبر نیستند." }, { status: 400 });
  }
  if (!getCardTransferDetails()) {
    return NextResponse.json(
      { error: "اطلاعات کارت مقصد هنوز تنظیم نشده است." },
      { status: 503 },
    );
  }

  const amountToman = items.reduce(
    (total, { packId, quantity }) => total + UC_PACKS[packId].toman * quantity,
    0,
  );
  const now = new Date();
  const orderId = randomUUID();
  const invoiceNumber = `${Date.now()}${randomInt(0, 1_000_000).toString().padStart(6, "0")}`;
  let receiptPath: string | null = null;
  try {
    receiptPath = await uploadReceipt(orderId, receipt);
    const order = await createOrder({
      id: orderId,
      invoiceNumber,
      invoiceDate: invoiceDate(now),
      playerId,
      items,
      amountToman,
      amountRial: amountToman * 10,
      paymentMethod: "card_transfer",
      status: "pending_verification",
      transferReference: transferReference.trim(),
      receiptPath,
    });
    return NextResponse.json(
      { orderNumber: order.invoice_number, status: order.status },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (receiptPath) {
      try {
        await deleteReceipt(receiptPath);
      } catch {
        console.error("Could not clean up an unused payment receipt.");
      }
    }
    if (error instanceof OrderConfigurationError) {
      return NextResponse.json(
        { error: "اتصال پایگاه داده سفارش‌ها تنظیم نشده است." },
        { status: 503 },
      );
    }
    console.error("Could not save card-transfer order.");
    return NextResponse.json(
      { error: "ثبت سفارش کارت‌به‌کارت انجام نشد. دوباره تلاش کنید." },
      { status: 503 },
    );
  }
}
