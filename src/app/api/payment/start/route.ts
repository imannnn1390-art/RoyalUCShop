import { NextResponse, type NextRequest } from "next/server";
import {
  createPasargadPayment,
  PaymentConfigurationError,
} from "@/lib/pasargad";
import { isValidPlayerId, parseCheckoutItems } from "@/lib/packs";
import { OrderConfigurationError } from "@/lib/orders";

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "درخواست خرید نامعتبر است." }, { status: 400 });
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("items" in body) ||
    !("playerId" in body) ||
    typeof body.playerId !== "string"
  ) {
    return NextResponse.json({ error: "اطلاعات سفارش معتبر نیست." }, { status: 400 });
  }

  const items = parseCheckoutItems(body.items);
  if (!items || !isValidPlayerId(body.playerId)) {
    return NextResponse.json({ error: "اطلاعات سفارش معتبر نیست." }, { status: 400 });
  }

  try {
    const redirectUrl = await createPasargadPayment(items, body.playerId);
    return NextResponse.json({ redirectUrl }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PaymentConfigurationError || error instanceof OrderConfigurationError) {
      return NextResponse.json(
        { error: "تنظیمات درگاه یا پایگاه داده سفارش‌ها کامل نشده است." },
        { status: 503 },
      );
    }
    console.error("Could not start Pasargad payment.");
    return NextResponse.json(
      { error: "اتصال به درگاه پرداخت برقرار نشد. کمی بعد دوباره تلاش کنید." },
      { status: 502 },
    );
  }
}
