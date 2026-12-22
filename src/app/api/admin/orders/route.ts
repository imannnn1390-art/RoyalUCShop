import { NextRequest, NextResponse } from "next/server";
import {
  isAuthorizedOrderAdmin,
  listRecentOrders,
  markOrderFulfilled,
  OrderStateError,
  reviewCardTransfer,
  type OrderStatus,
} from "@/lib/orders";
import { createReceiptViewUrl } from "@/lib/receipts";

const ORDER_STATUSES: OrderStatus[] = ["pending", "pending_verification", "paid", "payment_failed"];

export async function GET(request: NextRequest) {
  if (!isAuthorizedOrderAdmin(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "دسترسی غیرمجاز است." }, { status: 401 });
  }

  const requestedStatus = request.nextUrl.searchParams.get("status");
  if (requestedStatus && !ORDER_STATUSES.includes(requestedStatus as OrderStatus)) {
    return NextResponse.json({ error: "وضعیت سفارش معتبر نیست." }, { status: 400 });
  }

  try {
    const orders = await listRecentOrders(requestedStatus as OrderStatus | undefined);
    const ordersWithReceipts = await Promise.all(
      orders.map(async (order) => ({
        ...order,
        receipt_url: order.receipt_path
          ? await createReceiptViewUrl(order.receipt_path)
          : null,
      })),
    );
    return NextResponse.json({ orders: ordersWithReceipts }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("Could not read Supabase orders.");
    return NextResponse.json(
      { error: "خواندن سفارش‌ها انجام نشد." },
      { status: 503 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  if (!isAuthorizedOrderAdmin(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "دسترسی غیرمجاز است." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 });
  }
  if (
    typeof body !== "object" ||
    body === null ||
    !("orderId" in body) ||
    typeof body.orderId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.orderId) ||
    !("action" in body) ||
    typeof body.action !== "string" ||
    !["mark-fulfilled", "verify-payment", "reject-payment"].includes(body.action)
  ) {
    return NextResponse.json({ error: "شناسه سفارش معتبر نیست." }, { status: 400 });
  }

  try {
    if (body.action === "verify-payment") {
      await reviewCardTransfer(body.orderId, "paid");
    } else if (body.action === "reject-payment") {
      await reviewCardTransfer(body.orderId, "payment_failed");
    } else {
      await markOrderFulfilled(body.orderId);
    }
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof OrderStateError) {
      return NextResponse.json(
        { error: "فقط سفارش پرداخت‌شده را می‌توان تحویل‌شده ثبت کرد." },
        { status: 409 },
      );
    }
    console.error("Could not update order fulfillment.");
    return NextResponse.json(
      { error: "به‌روزرسانی وضعیت تحویل انجام نشد." },
      { status: 503 },
    );
  }
}
