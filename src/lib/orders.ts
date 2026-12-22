import "server-only";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { isPackId, UC_PACKS } from "@/lib/packs";

export type OrderStatus = "pending" | "pending_verification" | "paid" | "payment_failed";
export type PaymentMethod = "pasargad" | "card_transfer";
export type OrderItem = {
  pack_id: keyof typeof UC_PACKS;
  quantity: number;
  uc_per_pack: number;
  bonus_per_pack: number;
  unit_price_toman: number;
  line_total_toman: number;
};

export type Order = {
  id: string;
  invoice_number: string;
  invoice_date: string;
  player_id: string;
  items: OrderItem[];
  uc_amount: number;
  amount_toman: number;
  amount_rial: number;
  payment_method: PaymentMethod;
  status: OrderStatus;
  fulfillment_status: "unfulfilled" | "fulfilled";
  payment_reference: string | null;
  transfer_reference: string | null;
  receipt_path: string | null;
  created_at: string;
  paid_at: string | null;
};

export type NewOrder = {
  id?: string;
  invoiceNumber: string;
  invoiceDate: string;
  playerId: string;
  items: Array<{ packId: keyof typeof UC_PACKS; quantity: number }>;
  amountToman: number;
  amountRial: number;
  paymentMethod: PaymentMethod;
  status: OrderStatus;
  transferReference?: string;
  receiptPath?: string;
};

export class OrderConfigurationError extends Error {}
export class OrderStateError extends Error {}

function getSupabaseConfig() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new OrderConfigurationError("Supabase order storage is not configured.");
  }

  let url: URL;
  try {
    url = new URL(SUPABASE_URL);
  } catch {
    throw new OrderConfigurationError("SUPABASE_URL must be an absolute URL.");
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new OrderConfigurationError("SUPABASE_URL must use HTTPS.");
  }

  return { url: url.toString().replace(/\/$/, ""), serviceKey: SUPABASE_SERVICE_ROLE_KEY };
}

async function supabaseRequest(path: string, init?: RequestInit): Promise<unknown> {
  const { url, serviceKey } = getSupabaseConfig();
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Order storage returned HTTP ${response.status}.`);
  }
  return response.status === 204 ? null : response.json();
}

function isOrder(value: unknown): value is Order {
  if (typeof value !== "object" || value === null) return false;
  const order = value as Partial<Order>;
  const itemsAreValid =
    Array.isArray(order.items) &&
    order.items.length > 0 &&
    order.items.every((item) =>
      typeof item === "object" &&
      item !== null &&
      isPackId(item.pack_id) &&
      Number.isInteger(item.quantity) &&
      item.quantity > 0 &&
      typeof item.uc_per_pack === "number" &&
      typeof item.bonus_per_pack === "number" &&
      typeof item.unit_price_toman === "number" &&
      typeof item.line_total_toman === "number",
    );
  return (
    typeof order.id === "string" &&
    typeof order.invoice_number === "string" &&
    typeof order.invoice_date === "string" &&
    typeof order.player_id === "string" &&
    itemsAreValid &&
    typeof order.uc_amount === "number" &&
    typeof order.amount_toman === "number" &&
    typeof order.amount_rial === "number" &&
    (order.payment_method === "pasargad" || order.payment_method === "card_transfer") &&
    (order.status === "pending" || order.status === "pending_verification" || order.status === "paid" || order.status === "payment_failed") &&
    (order.fulfillment_status === "unfulfilled" || order.fulfillment_status === "fulfilled") &&
    (typeof order.payment_reference === "string" || order.payment_reference === null) &&
    (typeof order.transfer_reference === "string" || order.transfer_reference === null) &&
    (typeof order.receipt_path === "string" || order.receipt_path === null) &&
    typeof order.created_at === "string" &&
    (typeof order.paid_at === "string" || order.paid_at === null)
  );
}

function rowsFromResponse(response: unknown): unknown[] {
  if (!Array.isArray(response)) throw new Error("Order storage returned an invalid response.");
  return response;
}

export async function createOrder(input: NewOrder): Promise<Order> {
  const items = input.items.map(({ packId, quantity }) => {
    const pack = UC_PACKS[packId];
    return {
      pack_id: packId,
      quantity,
      uc_per_pack: pack.uc,
      bonus_per_pack: pack.bonus,
      unit_price_toman: pack.toman,
      line_total_toman: pack.toman * quantity,
    };
  });
  const id = input.id ?? randomUUID();
  const response = rowsFromResponse(
    await supabaseRequest("orders", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        id,
        invoice_number: input.invoiceNumber,
        invoice_date: input.invoiceDate,
        player_id: input.playerId,
        items,
        uc_amount: input.items.reduce((total, { packId, quantity }) => {
          const pack = UC_PACKS[packId];
          return total + (pack.uc + pack.bonus) * quantity;
        }, 0),
        amount_toman: input.amountToman,
        amount_rial: input.amountRial,
        payment_method: input.paymentMethod,
        status: input.status,
        fulfillment_status: "unfulfilled",
        transfer_reference: input.transferReference ?? null,
        receipt_path: input.receiptPath ?? null,
      }),
    }),
  );
  if (response.length !== 1 || !isOrder(response[0])) {
    throw new Error("Order storage did not confirm the new order.");
  }
  return response[0];
}

export async function getOrder(id: string): Promise<Order | null> {
  const query = new URLSearchParams({
    select: "id,invoice_number,invoice_date,player_id,items,uc_amount,amount_toman,amount_rial,payment_method,status,fulfillment_status,payment_reference,transfer_reference,receipt_path,created_at,paid_at",
    id: `eq.${id}`,
    limit: "1",
  });
  const rows = rowsFromResponse(await supabaseRequest(`orders?${query}`));
  if (rows.length === 0) return null;
  if (rows.length !== 1 || !isOrder(rows[0])) {
    throw new Error("Order storage returned an invalid order.");
  }
  return rows[0];
}

export async function markOrderPaymentFailed(id: string): Promise<void> {
  const query = new URLSearchParams({
    id: `eq.${id}`,
    status: "eq.pending",
    payment_method: "eq.pasargad",
  });
  await supabaseRequest(`orders?${query}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ status: "payment_failed" }),
  });
}

export async function markOrderPaid(id: string, paymentReference: string): Promise<void> {
  const query = new URLSearchParams({
    id: `eq.${id}`,
    status: "eq.pending",
    payment_method: "eq.pasargad",
  });
  const rows = rowsFromResponse(
    await supabaseRequest(`orders?${query}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        status: "paid",
        payment_reference: paymentReference,
        paid_at: new Date().toISOString(),
      }),
    }),
  );
  if (rows.length === 1 && isOrder(rows[0]) && rows[0].status === "paid") return;

  const existing = await getOrder(id);
  if (
    existing?.status === "paid" &&
    existing.payment_reference === paymentReference
  ) {
    return;
  }
  throw new Error("Order was not updated to paid.");
}

export async function reviewCardTransfer(
  id: string,
  result: "paid" | "payment_failed",
): Promise<void> {
  const query = new URLSearchParams({
    id: `eq.${id}`,
    status: "eq.pending_verification",
    payment_method: "eq.card_transfer",
  });
  const updated = rowsFromResponse(
    await supabaseRequest(`orders?${query}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        status: result,
        paid_at: result === "paid" ? new Date().toISOString() : null,
      }),
    }),
  );
  if (updated.length === 1 && isOrder(updated[0]) && updated[0].status === result) return;

  const existing = await getOrder(id);
  if (existing?.status === result && existing.payment_method === "card_transfer") return;
  if (!existing) throw new OrderStateError("Order does not exist.");
  throw new OrderStateError("Card-transfer order is not awaiting review.");
}

export async function listRecentOrders(status?: OrderStatus): Promise<Order[]> {
  const query = new URLSearchParams({
    select: "id,invoice_number,invoice_date,player_id,items,uc_amount,amount_toman,amount_rial,payment_method,status,fulfillment_status,payment_reference,transfer_reference,receipt_path,created_at,paid_at",
    order: "created_at.desc",
    limit: "100",
  });
  if (status) query.set("status", `eq.${status}`);
  const rows = rowsFromResponse(await supabaseRequest(`orders?${query}`));
  if (!rows.every(isOrder)) throw new Error("Order storage returned invalid order records.");
  return rows;
}

export async function markOrderFulfilled(id: string): Promise<void> {
  const query = new URLSearchParams({
    id: `eq.${id}`,
    status: "eq.paid",
    fulfillment_status: "eq.unfulfilled",
  });
  const rows = rowsFromResponse(
    await supabaseRequest(`orders?${query}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ fulfillment_status: "fulfilled" }),
    }),
  );
  if (rows.length === 1 && isOrder(rows[0]) && rows[0].fulfillment_status === "fulfilled") return;

  const existing = await getOrder(id);
  if (existing?.status === "paid" && existing.fulfillment_status === "fulfilled") return;
  if (!existing) throw new OrderStateError("Order does not exist.");
  if (existing.status !== "paid") throw new OrderStateError("Order is not paid.");
  throw new OrderStateError("Order is not awaiting fulfillment.");
}

export function isAuthorizedOrderAdmin(authorization: string | null): boolean {
  const configuredToken = process.env.ORDERS_ADMIN_TOKEN;
  if (!configuredToken || configuredToken.length < 32 || !authorization?.startsWith("Bearer ")) {
    return false;
  }
  const supplied = Buffer.from(authorization.slice("Bearer ".length));
  const expected = Buffer.from(configuredToken);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
