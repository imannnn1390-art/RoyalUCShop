import "server-only";
import {
  createHash,
  createHmac,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { isPackId, UC_PACKS } from "@/lib/packs";
import {
  createOrder,
  getOrder,
  markOrderPaid,
  markOrderPaymentFailed,
} from "@/lib/orders";

const PASARGAD_API = "https://pep.shaparak.ir/Api/v1/Payment";
const PASARGAD_GATEWAY = "https://pep.shaparak.ir/payment.aspx";
const STATE_LIFETIME_SECONDS = 2 * 60 * 60;

type PasargadConfig = {
  merchantCode: string;
  terminalCode: string;
  privateKeyXml: string;
  stateSecret: string;
  siteUrl: string;
};

type PaymentState = {
  orderId: string;
  invoiceNumber: string;
  invoiceDate: string;
  amount: number;
  expiresAt: number;
};

type PasargadResponse = Record<string, unknown>;

export class PaymentConfigurationError extends Error {}

function getConfig(): PasargadConfig {
  const {
    PASARGAD_MERCHANT_CODE,
    PASARGAD_TERMINAL_CODE,
    PASARGAD_PRIVATE_KEY_XML_BASE64,
    PAYMENT_STATE_SECRET,
    PAYMENT_SITE_URL,
  } = process.env;

  if (
    !PASARGAD_MERCHANT_CODE ||
    !PASARGAD_TERMINAL_CODE ||
    !PASARGAD_PRIVATE_KEY_XML_BASE64 ||
    !PAYMENT_STATE_SECRET ||
    !PAYMENT_SITE_URL
  ) {
    throw new PaymentConfigurationError("Pasargad payment configuration is incomplete.");
  }

  if (PAYMENT_STATE_SECRET.length < 32) {
    throw new PaymentConfigurationError("PAYMENT_STATE_SECRET must contain at least 32 characters.");
  }

  let siteUrl: URL;
  try {
    siteUrl = new URL(PAYMENT_SITE_URL);
  } catch {
    throw new PaymentConfigurationError("PAYMENT_SITE_URL must be an absolute URL.");
  }

  if (siteUrl.protocol !== "https:" && siteUrl.hostname !== "localhost") {
    throw new PaymentConfigurationError("The payment callback URL must use HTTPS.");
  }

  let privateKeyXml: string;
  try {
    privateKeyXml = Buffer.from(PASARGAD_PRIVATE_KEY_XML_BASE64, "base64").toString("utf8");
  } catch {
    throw new PaymentConfigurationError("PASARGAD_PRIVATE_KEY_XML_BASE64 is invalid.");
  }

  return {
    merchantCode: PASARGAD_MERCHANT_CODE,
    terminalCode: PASARGAD_TERMINAL_CODE,
    privateKeyXml,
    stateSecret: PAYMENT_STATE_SECRET,
    siteUrl: siteUrl.toString(),
  };
}

function xmlKeyPart(xml: string, name: string): Buffer {
  const match = xml.match(new RegExp(`<${name}>\\s*([^<]+?)\\s*</${name}>`, "i"));
  if (!match) {
    throw new PaymentConfigurationError(`The Pasargad XML key is missing ${name}.`);
  }
  const bytes = Buffer.from(match[1].replace(/\s/g, ""), "base64");
  if (bytes.length === 0) {
    throw new PaymentConfigurationError(`The Pasargad XML key has an invalid ${name}.`);
  }
  return bytes;
}

function bytesToBigInt(bytes: Buffer): bigint {
  const hex = bytes.toString("hex").replace(/^00+/, "");
  if (!hex) throw new PaymentConfigurationError("The Pasargad XML key contains a zero RSA component.");
  return BigInt(`0x${hex}`);
}

function modularExponentiation(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = BigInt(1);
  let factor = base % modulus;
  let remaining = exponent;
  while (remaining > BigInt(0)) {
    if (remaining & BigInt(1)) result = (result * factor) % modulus;
    factor = (factor * factor) % modulus;
    remaining >>= BigInt(1);
  }
  return result;
}

function signPayload(config: PasargadConfig, payload: PasargadResponse): string {
  const modulusBytes = xmlKeyPart(config.privateKeyXml, "Modulus");
  const modulus = bytesToBigInt(modulusBytes);
  const privateExponent = bytesToBigInt(xmlKeyPart(config.privateKeyXml, "D"));
  const keyLength = modulusBytes.length;
  const digest = createHash("sha1").update(JSON.stringify(payload)).digest();
  const paddingLength = keyLength - digest.length - 3;
  if (paddingLength < 8) {
    throw new PaymentConfigurationError("The Pasargad RSA key is too short.");
  }

  const encodedMessage = Buffer.concat([
    Buffer.from([0, 1]),
    Buffer.alloc(paddingLength, 0xff),
    Buffer.from([0]),
    digest,
  ]);
  const signature = modularExponentiation(
    bytesToBigInt(encodedMessage),
    privateExponent,
    modulus,
  );
  return Buffer.from(signature.toString(16).padStart(keyLength * 2, "0"), "hex").toString("base64");
}

async function postPasargad(
  path: string,
  payload: PasargadResponse,
  signature?: string,
): Promise<PasargadResponse> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (signature) headers.Sign = signature;

  const response = await fetch(`${PASARGAD_API}/${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Pasargad returned HTTP ${response.status}.`);
  }

  const result: unknown = await response.json();
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    throw new Error("Pasargad returned an invalid response.");
  }
  const data = result as PasargadResponse;
  if (data.IsSuccess === false) {
    throw new Error("Pasargad rejected the payment request.");
  }
  return data;
}

function newInvoiceNumber(): string {
  return `${Math.floor(Date.now() / 1000)}${randomInt(0, 10_000).toString().padStart(4, "0")}`;
}

function pasargadDate(date: Date): string {
  const part = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}/${part(date.getMonth() + 1)}/${part(date.getDate())} ${part(date.getHours())}:${part(date.getMinutes())}:${part(date.getSeconds())}`;
}

function encodeState(state: PaymentState, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(state)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

function decodeState(value: string, secret: string): PaymentState {
  const [encoded, suppliedSignature, extra] = value.split(".");
  if (!encoded || !suppliedSignature || extra) throw new Error("Invalid payment state.");
  const expectedSignature = createHmac("sha256", secret).update(encoded).digest();
  const receivedSignature = Buffer.from(suppliedSignature, "base64url");
  if (
    expectedSignature.length !== receivedSignature.length ||
    !timingSafeEqual(expectedSignature, receivedSignature)
  ) {
    throw new Error("Invalid payment state signature.");
  }

  const valueFromToken: unknown = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  if (typeof valueFromToken !== "object" || valueFromToken === null) {
    throw new Error("Invalid payment state.");
  }
  const state = valueFromToken as Partial<PaymentState>;
  if (
    typeof state.invoiceNumber !== "string" ||
    typeof state.orderId !== "string" ||
    typeof state.invoiceDate !== "string" ||
    !Number.isSafeInteger(state.amount) ||
    typeof state.expiresAt !== "number" ||
    state.expiresAt < Math.floor(Date.now() / 1000)
  ) {
    throw new Error("Expired or invalid payment state.");
  }
  return state as PaymentState;
}

export async function createPasargadPayment(
  items: Array<{ packId: string; quantity: number }>,
  playerId: string,
): Promise<string> {
  if (!/^\d{6,12}$/.test(playerId)) throw new Error("Invalid player ID.");
  if (items.length < 1 || items.length > 4) throw new Error("Invalid order items.");

  const orderItems: Array<{ packId: keyof typeof UC_PACKS; quantity: number }> = [];
  const seenPackIds = new Set<string>();
  for (const item of items) {
    if (
      !isPackId(item.packId) ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 99 ||
      seenPackIds.has(item.packId)
    ) {
      throw new Error("Invalid order items.");
    }
    seenPackIds.add(item.packId);
    orderItems.push({ packId: item.packId, quantity: item.quantity });
  }

  const config = getConfig();
  const now = new Date();
  const invoiceNumber = newInvoiceNumber();
  const invoiceDate = pasargadDate(now);
  const amountToman = orderItems.reduce(
    (total, { packId, quantity }) => total + UC_PACKS[packId].toman * quantity,
    0,
  );
  const amount = amountToman * 10;
  const order = await createOrder({
    invoiceNumber,
    invoiceDate,
    playerId,
    items: orderItems,
    amountToman,
    amountRial: amount,
    paymentMethod: "pasargad",
    status: "pending",
  });

  const callbackUrl = new URL("/api/payment/callback", config.siteUrl);
  callbackUrl.searchParams.set(
    "state",
    encodeState(
      {
        orderId: order.id,
        invoiceNumber,
        invoiceDate,
        amount,
        expiresAt: Math.floor(Date.now() / 1000) + STATE_LIFETIME_SECONDS,
      },
      config.stateSecret,
    ),
  );

  const payload = {
    amount,
    invoiceNumber,
    invoiceDate,
    action: "1003",
    merchantCode: config.merchantCode,
    terminalCode: config.terminalCode,
    redirectAddress: callbackUrl.toString(),
    timeStamp: pasargadDate(new Date()),
  };
  let token: string;
  try {
    const tokenResponse = await postPasargad("GetToken", payload, signPayload(config, payload));
    if (typeof tokenResponse.Token !== "string" || tokenResponse.Token.length === 0) {
      throw new Error("Pasargad did not return a payment token.");
    }
    token = tokenResponse.Token;
  } catch (error) {
    await markOrderPaymentFailed(order.id);
    throw error;
  }

  const gatewayUrl = new URL(PASARGAD_GATEWAY);
  gatewayUrl.searchParams.set("n", token);
  return gatewayUrl.toString();
}

function firstQueryValue(url: URL, names: string[]): string | null {
  for (const name of names) {
    const value = url.searchParams.get(name);
    if (value) return value;
  }
  return null;
}

export async function verifyPasargadCallback(url: URL): Promise<void> {
  const config = getConfig();
  const signedState = url.searchParams.get("state");
  if (!signedState) throw new Error("Missing payment state.");
  const state = decodeState(signedState, config.stateSecret);

  const invoiceNumber = firstQueryValue(url, ["IN", "iN", "InvoiceNumber"]);
  const invoiceDate = firstQueryValue(url, ["ID", "iD", "InvoiceDate"]);
  const transactionReferenceId = firstQueryValue(url, ["tref", "TransactionReferenceID"]);
  if (
    invoiceNumber !== state.invoiceNumber ||
    invoiceDate !== state.invoiceDate ||
    !transactionReferenceId
  ) {
    throw new Error("Payment callback does not match the invoice.");
  }
  const order = await getOrder(state.orderId);
  if (
    !order ||
    order.invoice_number !== state.invoiceNumber ||
    order.invoice_date !== state.invoiceDate ||
    order.amount_rial !== state.amount
  ) {
    throw new Error("Payment callback does not match a stored order.");
  }
  if (order.status === "paid") {
    if (order.payment_reference === transactionReferenceId) return;
    throw new Error("Order was already paid with a different transaction reference.");
  }
  if (order.status !== "pending") throw new Error("Order is not awaiting payment.");

  const checkResult = await postPasargad("CheckTransactionResult", {
    invoiceNumber: state.invoiceNumber,
    invoiceDate: state.invoiceDate,
    merchantCode: config.merchantCode,
    terminalCode: config.terminalCode,
    transactionReferenceID: transactionReferenceId,
  });
  if (
    checkResult.IsSuccess !== true ||
    Number(checkResult.Amount) !== state.amount ||
    String(checkResult.InvoiceNumber) !== state.invoiceNumber
  ) {
    throw new Error("Pasargad transaction check failed.");
  }

  const payload = {
    amount: state.amount,
    invoiceNumber: state.invoiceNumber,
    invoiceDate: state.invoiceDate,
    merchantCode: config.merchantCode,
    terminalCode: config.terminalCode,
    timeStamp: pasargadDate(new Date()),
  };
  const verifyResult = await postPasargad(
    "VerifyPayment",
    payload,
    signPayload(config, payload),
  );
  if (verifyResult.IsSuccess !== true) {
    throw new Error("Pasargad payment verification failed.");
  }
  await markOrderPaid(order.id, transactionReferenceId);
}

export function getPaymentResultUrl(result: "success" | "failed"): URL {
  const config = getConfig();
  return new URL(`/?payment=${result}`, config.siteUrl);
}
