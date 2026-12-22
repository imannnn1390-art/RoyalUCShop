import { NextRequest, NextResponse } from "next/server";
import {
  getPaymentResultUrl,
  PaymentConfigurationError,
  verifyPasargadCallback,
} from "@/lib/pasargad";

export async function GET(request: NextRequest) {
  try {
    await verifyPasargadCallback(request.nextUrl);
    return NextResponse.redirect(getPaymentResultUrl("success"), 303);
  } catch (error) {
    if (!(error instanceof PaymentConfigurationError)) {
      console.error("Pasargad callback verification failed.");
    }
    try {
      return NextResponse.redirect(getPaymentResultUrl("failed"), 303);
    } catch {
      return NextResponse.json(
        { error: "تنظیمات درگاه پرداخت کامل نشده است." },
        { status: 503 },
      );
    }
  }
}
