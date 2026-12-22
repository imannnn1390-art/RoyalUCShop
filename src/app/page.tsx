"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  addCartItem,
  changeCartQuantity,
  clearCart,
  getCartSnapshot,
  getServerCartSnapshot,
  removeCartItem,
  subscribeToCart,
} from "@/lib/cart";
import { isPackId, UC_PACKS } from "@/lib/packs";

const packs = Object.values(UC_PACKS);
type CardDetails = { bank: string; holder: string; cardNumber: string };

function subscribeToLocation(callback: () => void) {
  window.addEventListener("popstate", callback);
  return () => window.removeEventListener("popstate", callback);
}

function getPaymentResult() {
  return new URLSearchParams(window.location.search).get("payment");
}

export default function Home() {
  const [selected, setSelected] = useState(1);
  const [playerId, setPlayerId] = useState("");
  const [notice, setNotice] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"pasargad" | "card_transfer">("pasargad");
  const [cardDetails, setCardDetails] = useState<CardDetails | null>(null);
  const [cardDetailsError, setCardDetailsError] = useState("");
  const [transferReference, setTransferReference] = useState("");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const paymentResult = useSyncExternalStore(subscribeToLocation, getPaymentResult, () => null);
  const cart = useSyncExternalStore(subscribeToCart, getCartSnapshot, getServerCartSnapshot);
  const pack = packs[selected];
  const totalToman = useMemo(
    () => cart.reduce((total, line) => total + UC_PACKS[line.packId].toman * line.quantity, 0),
    [cart],
  );
  const totalUc = cart.reduce(
    (total, line) => total + (UC_PACKS[line.packId].uc + UC_PACKS[line.packId].bonus) * line.quantity,
    0,
  );
  const cartCount = cart.reduce((total, line) => total + line.quantity, 0);

  useEffect(() => {
    if (paymentResult === "success") clearCart();
  }, [paymentResult]);

  useEffect(() => {
    if (paymentMethod !== "card_transfer") return;
    let active = true;
    fetch("/api/payment/card-transfer/details", { cache: "no-store" })
      .then(async (response) => {
        const result: unknown = await response.json();
        if (
          !response.ok ||
          typeof result !== "object" ||
          result === null ||
          !("bank" in result) ||
          typeof result.bank !== "string" ||
          !("holder" in result) ||
          typeof result.holder !== "string" ||
          !("cardNumber" in result) ||
          typeof result.cardNumber !== "string" ||
          !/^\d{16}$/.test(result.cardNumber)
        ) {
          throw new Error("Card transfer details are not available.");
        }
        if (active) {
          setCardDetails({
            bank: result.bank,
            holder: result.holder,
            cardNumber: result.cardNumber,
          });
        }
      })
      .catch(() => {
        if (active) setCardDetailsError("اطلاعات کارت مقصد تنظیم نشده است؛ فعلاً این روش در دسترس نیست.");
      });
    return () => {
      active = false;
    };
  }, [paymentMethod]);

  async function checkout() {
    if (!/^\d{6,12}$/.test(playerId)) {
      setNotice("شناسه بازیکن را به‌صورت صحیح وارد کنید.");
      return;
    }
    if (paymentMethod === "card_transfer") {
      if (!/^[A-Za-z0-9-]{4,80}$/.test(transferReference.trim()) || !receiptFile) {
        setNotice("کد پیگیری و تصویر رسید را وارد کنید.");
        return;
      }
    }
    setNotice("");
    setIsSubmitting(true);
    try {
      if (paymentMethod === "card_transfer") {
        const formData = new FormData();
        formData.set("items", JSON.stringify(cart.map(({ packId, quantity }) => ({ packId, quantity }))));
        formData.set("playerId", playerId);
        formData.set("transferReference", transferReference.trim());
        if (!receiptFile) {
          setNotice("تصویر رسید را انتخاب کنید.");
          return;
        }
        formData.set("receipt", receiptFile);
        const response = await fetch("/api/payment/card-transfer", {
          method: "POST",
          body: formData,
        });
        const result: unknown = await response.json();
        if (
          !response.ok ||
          typeof result !== "object" ||
          result === null ||
          !("orderNumber" in result) ||
          typeof result.orderNumber !== "string"
        ) {
          const errorMessage =
            typeof result === "object" && result !== null && "error" in result &&
            typeof result.error === "string"
              ? result.error
              : "ثبت سفارش کارت‌به‌کارت انجام نشد.";
          setNotice(errorMessage);
          return;
        }
        clearCart();
        setReceiptFile(null);
        setTransferReference("");
        setNotice(`سفارش ${result.orderNumber} ثبت شد و پس از بررسی رسید تأیید می‌شود.`);
        return;
      }

      const response = await fetch("/api/payment/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cart.map(({ packId, quantity }) => ({ packId, quantity })),
          playerId,
        }),
      });
      const result: unknown = await response.json();
      if (!response.ok || typeof result !== "object" || result === null || !("redirectUrl" in result)) {
        const errorMessage =
          typeof result === "object" && result !== null && "error" in result &&
          typeof result.error === "string"
            ? result.error
            : "شروع پرداخت امکان‌پذیر نشد.";
        setNotice(errorMessage);
        return;
      }
      if (typeof result.redirectUrl !== "string") {
        setNotice("پاسخ درگاه پرداخت معتبر نیست.");
        return;
      }
      window.location.assign(result.redirectUrl);
    } catch {
      setNotice("ارتباط با سرور برقرار نشد. دوباره تلاش کنید.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="site-shell">
      <nav className="navbar">
        <button className="logo" aria-label="صفحه اصلی">
          <span className="logo-mark">UC</span>
          <span>LAND</span>
        </button>
        <div className="nav-links">
          <a href="#packs">پک‌ها</a>
          <a href="#features">چرا ما؟</a>
          <a href="#support">پشتیبانی</a>
        </div>
        <a className="support-button cart-link" href="#cart">
          <span>سبد خرید</span>
          <span className="cart-count">{new Intl.NumberFormat("fa-IR").format(cartCount)}</span>
        </a>
      </nav>

      <section className="hero">
        <div className="hero-copy">
          <div className="status-pill"><span /> تحویل سریع و امن</div>
          <h1>UC پابجی را<br /><em>سریع‌تر بگیر</em></h1>
          <p>پک موردنظر را انتخاب کن، شناسه بازیکن را وارد کن و تحویل را شروع کن.</p>
          <div className="trust-row">
            <div><strong>+۱۲K</strong><span>سفارش موفق</span></div>
            <div className="divider" />
            <div><strong>۲۴/۷</strong><span>پشتیبانی آنلاین</span></div>
            <div className="divider" />
            <div><strong>۹۸٪</strong><span>رضایت کاربران</span></div>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="uc-token">
            <div className="token-inner">
              <span className="uc-mini">UC</span>
              <strong>U</strong>
            </div>
          </div>
          <div className="float-card card-one"><span>⚡</span><b>تحویل فوری</b></div>
          <div className="float-card card-two"><span>✓</span><b>پرداخت امن</b></div>
        </div>
      </section>

      <section className="store" id="packs">
        <div className="section-heading">
          <div>
            <span className="eyebrow">انتخاب پک</span>
            <h2>مقدار UC خود را انتخاب کنید</h2>
          </div>
          <div className="secure-badge"><span>◆</span> قابل اعتماد</div>
        </div>

        <div className="pack-grid">
          {packs.map((item, index) => (
            <button
              className={`pack-card ${selected === index ? "active" : ""}`}
              key={item.uc}
              onClick={() => setSelected(index)}
              type="button"
            >
              {item.tag && <span className="pack-tag">{item.tag}</span>}
              <div className="coin"><span>UC</span></div>
              <strong className="uc-count">{item.uc}</strong>
              <span className="bonus">{item.bonus ? `+ ${item.bonus} هدیه` : "پایه"}</span>
              <b className="pack-price">{new Intl.NumberFormat("fa-IR").format(item.toman)} تومان</b>
              <span className="select-ring">{selected === index ? "✓" : ""}</span>
            </button>
          ))}
        </div>

        <div className="add-cart-row">
          <button
            className="add-cart-button"
            type="button"
            onClick={() => {
              const packId = String(pack.uc);
              if (isPackId(packId)) addCartItem(packId);
            }}
          >
            افزودن {new Intl.NumberFormat("fa-IR").format(pack.uc)} UC به سبد
            <span>＋</span>
          </button>
        </div>

        <section className="cart-panel" id="cart">
          <div className="cart-heading">
            <h3>سبد خرید شما</h3>
            <span>{new Intl.NumberFormat("fa-IR").format(cartCount)} قلم</span>
          </div>
          {cart.length === 0 ? (
            <p className="cart-empty">سبد خرید خالی است؛ یک پک UC انتخاب و اضافه کنید.</p>
          ) : (
            <div className="cart-lines">
              {cart.map((line) => {
                const item = UC_PACKS[line.packId];
                return (
                  <div className="cart-line" key={line.packId}>
                    <div className="cart-product">
                      <strong>{new Intl.NumberFormat("fa-IR").format(item.uc)} UC</strong>
                      <span>
                        {item.bonus > 0 && `+ ${new Intl.NumberFormat("fa-IR").format(item.bonus)} هدیه · `}
                        {new Intl.NumberFormat("fa-IR").format(item.toman * line.quantity)} تومان
                      </span>
                    </div>
                    <div className="cart-actions">
                      <button type="button" aria-label="کم کردن تعداد" onClick={() => changeCartQuantity(line.packId, -1)}>−</button>
                      <b>{new Intl.NumberFormat("fa-IR").format(line.quantity)}</b>
                      <button
                        type="button"
                        aria-label="زیاد کردن تعداد"
                        onClick={() => changeCartQuantity(line.packId, 1)}
                        disabled={line.quantity >= 99}
                      >
                        ＋
                      </button>
                      <button
                        type="button"
                        className="remove-cart-item"
                        aria-label="حذف از سبد خرید"
                        onClick={() => removeCartItem(line.packId)}
                      >
                        حذف
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className="checkout" id="support">
          <div className="form-panel">
            <label>
              شناسه بازیکن
              <span className="hint">شناسه خود را در پروفایل بازی پیدا کنید</span>
              <input
                value={playerId}
                onChange={(event) => setPlayerId(event.target.value.replace(/[^\d]/g, ""))}
                placeholder="مثال: 5123456789"
                inputMode="numeric"
              />
            </label>

            <div className="payment-label">روش پرداخت</div>
            <div className="payment-options">
              <button
                type="button"
                className={paymentMethod === "pasargad" ? "selected" : ""}
                onClick={() => setPaymentMethod("pasargad")}
              >
                <span className="payment-icon">▤</span>
                درگاه پاسارگاد
                <span className="radio">{paymentMethod === "pasargad" ? "✓" : ""}</span>
              </button>
              <button
                type="button"
                className={paymentMethod === "card_transfer" ? "selected" : ""}
                onClick={() => {
                  setCardDetailsError("");
                  setPaymentMethod("card_transfer");
                }}
              >
                <span className="payment-icon">◈</span>
                کارت‌به‌کارت
                <span className="radio">{paymentMethod === "card_transfer" ? "✓" : ""}</span>
              </button>
            </div>
            {paymentMethod === "card_transfer" && (
              <div className="card-transfer-form">
                {cardDetails ? (
                  <>
                    <div className="transfer-card">
                      <span>{cardDetails.bank} · به نام {cardDetails.holder}</span>
                      <strong dir="ltr">{cardDetails.cardNumber.replace(/(\d{4})(?=\d)/g, "$1 ")}</strong>
                    </div>
                    <p className="transfer-instructions">مبلغ دقیق سفارش را واریز کنید، سپس کد پیگیری و تصویر رسید را ثبت کنید.</p>
                    <label className="transfer-field">
                      کد پیگیری تراکنش
                      <input
                        value={transferReference}
                        onChange={(event) => setTransferReference(event.target.value)}
                        placeholder="کد روی رسید بانکی"
                        autoComplete="off"
                      />
                    </label>
                    <label className="transfer-field">
                      تصویر رسید (JPG, PNG یا WebP، حداکثر ۵ مگابایت)
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(event) => setReceiptFile(event.target.files?.[0] ?? null)}
                      />
                    </label>
                  </>
                ) : (
                  <p className="transfer-instructions">
                    {cardDetailsError || "در حال دریافت اطلاعات کارت مقصد..."}
                  </p>
                )}
              </div>
            )}
          </div>

          <aside className="summary">
            <h3>خلاصه سفارش</h3>
            <div className="summary-row"><span>تعداد اقلام</span><b>{new Intl.NumberFormat("fa-IR").format(cartCount)}</b></div>
            <div className="summary-row"><span>مجموع UC با هدیه</span><b>{new Intl.NumberFormat("fa-IR").format(totalUc)} UC</b></div>
            <div className="summary-row">
              <span>پرداخت</span>
              <b>{paymentMethod === "pasargad" ? "پاسارگاد" : "کارت‌به‌کارت"}</b>
            </div>
            <div className="summary-total"><span>مبلغ قابل پرداخت</span><strong>{new Intl.NumberFormat("fa-IR").format(totalToman)} <small>تومان</small></strong></div>
            <button
              className="checkout-button"
              type="button"
              onClick={checkout}
              disabled={
                isSubmitting ||
                cart.length === 0 ||
                (paymentMethod === "card_transfer" && !cardDetails)
              }
            >
              {isSubmitting
                ? "در حال ثبت..."
                : paymentMethod === "pasargad"
                  ? "پرداخت با پاسارگاد"
                  : "ثبت سفارش کارت‌به‌کارت"} <span>←</span>
            </button>
            {(notice || paymentResult === "success" || paymentResult === "failed") && (
              <p className="notice" role="status">
                {notice ||
                  (paymentResult === "success"
                    ? "پرداخت توسط پاسارگاد تأیید شد؛ تحویل UC هنوز در این نسخه فعال نیست."
                    : "پرداخت تأیید نشد یا لغو شد. اگر مبلغی کسر شده، با پشتیبانی تماس بگیرید.")}
              </p>
            )}
          </aside>
        </div>
      </section>

      <section className="features" id="features">
        <div><span className="feature-icon">⚡</span><h3>تحویل سریع</h3><p>پردازش سفارش در کوتاه‌ترین زمان ممکن</p></div>
        <div><span className="feature-icon">◆</span><h3>پرداخت امن</h3><p>روش‌های پرداخت معتبر و شفاف</p></div>
        <div><span className="feature-icon">◎</span><h3>پشتیبانی واقعی</h3><p>پاسخ‌گویی در تمام ساعات شبانه‌روز</p></div>
      </section>
    </main>
  );
}
