"use client";

import { useState } from "react";

type OrderSummary = {
  id: string;
  invoice_number: string;
  player_id: string;
  items: Array<{
    pack_id: string;
    quantity: number;
    uc_per_pack: number;
    bonus_per_pack: number;
    line_total_toman: number;
  }>;
  uc_amount: number;
  amount_toman: number;
  payment_method: "pasargad" | "card_transfer";
  status: "pending" | "pending_verification" | "paid" | "payment_failed";
  fulfillment_status: "unfulfilled" | "fulfilled";
  payment_reference: string | null;
  transfer_reference: string | null;
  receipt_url: string | null;
  created_at: string;
};

const paymentLabels: Record<OrderSummary["status"], string> = {
  pending: "در انتظار پرداخت",
  pending_verification: "در انتظار بررسی رسید",
  paid: "پرداخت‌شده",
  payment_failed: "ناموفق",
};

export default function OrdersAdminPage() {
  const [token, setToken] = useState("");
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [status, setStatus] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadOrders() {
    setBusy(true);
    setMessage("");
    try {
      const query = status ? `?status=${status}` : "";
      const response = await fetch(`/api/admin/orders${query}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const result: unknown = await response.json();
      if (!response.ok || typeof result !== "object" || result === null || !("orders" in result) || !Array.isArray(result.orders)) {
        setMessage("دریافت سفارش‌ها ممکن نشد؛ توکن و تنظیمات را بررسی کنید.");
        return;
      }
      setOrders(result.orders as OrderSummary[]);
    } catch {
      setMessage("ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function updateOrder(
    orderId: string,
    action: "mark-fulfilled" | "verify-payment" | "reject-payment",
  ) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ orderId, action }),
      });
      if (!response.ok) {
        setMessage("به‌روزرسانی سفارش انجام نشد.");
        return;
      }
      await loadOrders();
    } catch {
      setMessage("ارتباط با سرور برقرار نشد.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="orders-admin">
      <header>
        <span className="eyebrow">مدیریت فروشگاه</span>
        <h1>سفارش‌های UC</h1>
        <p>سفارش پرداخت‌نشده را تحویل ندهید. ثبت تحویل فقط برای سفارش پرداخت‌شده ممکن است.</p>
      </header>

      <section className="orders-toolbar">
        <label>
          توکن مدیر
          <input
            type="password"
            autoComplete="current-password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="ORDERS_ADMIN_TOKEN"
          />
        </label>
        <label>
          وضعیت پرداخت
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">همه</option>
            <option value="pending">در انتظار پرداخت</option>
            <option value="paid">پرداخت‌شده</option>
            <option value="payment_failed">ناموفق</option>
          </select>
        </label>
        <button type="button" onClick={loadOrders} disabled={busy || token.length === 0}>
          {busy ? "در حال دریافت..." : "نمایش سفارش‌ها"}
        </button>
      </section>

      {message && <p className="orders-message" role="status">{message}</p>}

      <section className="orders-list" aria-live="polite">
        {orders.map((order) => (
          <article className="order-card" key={order.id}>
            <div className="order-main">
              <strong>#{order.invoice_number}</strong>
              <span>{new Date(order.created_at).toLocaleString("fa-IR")}</span>
            </div>
            <div className="order-details">
              <span>بازیکن: <b>{order.player_id}</b></span>
              <span>
                پک‌ها: <b>{order.items.map((item) =>
                  `${item.pack_id} UC × ${item.quantity}${item.bonus_per_pack > 0 ? ` (+${item.bonus_per_pack} هدیه)` : ""}`,
                ).join("، ")}</b>
              </span>
              <span>مجموع با هدیه: <b>{order.uc_amount} UC</b></span>
              <span>مبلغ: <b>{new Intl.NumberFormat("fa-IR").format(order.amount_toman)} تومان</b></span>
              <span>روش پرداخت: <b>{order.payment_method === "pasargad" ? "پاسارگاد" : "کارت‌به‌کارت"}</b></span>
              <span>پرداخت: <b>{paymentLabels[order.status]}</b></span>
              {order.payment_reference && <span>کد پیگیری: <b>{order.payment_reference}</b></span>}
              {order.transfer_reference && <span>کد حواله مشتری: <b>{order.transfer_reference}</b></span>}
              <span>تحویل: <b>{order.fulfillment_status === "fulfilled" ? "انجام‌شده" : "در انتظار"}</b></span>
            </div>
            {order.receipt_url && (
              <a className="receipt-link" href={order.receipt_url} target="_blank" rel="noreferrer">
                مشاهده تصویر رسید (لینک ۱۰ دقیقه معتبر است)
              </a>
            )}
            {order.status === "pending_verification" && (
              <div className="order-review-actions">
                <button
                  type="button"
                  onClick={() => updateOrder(order.id, "verify-payment")}
                  disabled={busy}
                >
                  تأیید پرداخت
                </button>
                <button
                  type="button"
                  className="reject-order-button"
                  onClick={() => updateOrder(order.id, "reject-payment")}
                  disabled={busy}
                >
                  رد پرداخت
                </button>
              </div>
            )}
            {order.status === "paid" && order.fulfillment_status === "unfulfilled" && (
              <button
                type="button"
                onClick={() => updateOrder(order.id, "mark-fulfilled")}
                disabled={busy}
              >
                ثبت تحویل UC
              </button>
            )}
          </article>
        ))}
        {orders.length === 0 && <p className="orders-empty">هنوز سفارشی برای نمایش نیست.</p>}
      </section>
    </main>
  );
}
