import { NextResponse } from "next/server";
import { getCardTransferDetails } from "@/lib/card-transfer";

export async function GET() {
  const details = getCardTransferDetails();
  if (!details) {
    return NextResponse.json(
      { error: "اطلاعات کارت مقصد هنوز تنظیم نشده است." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json(details, { headers: { "Cache-Control": "no-store" } });
}
