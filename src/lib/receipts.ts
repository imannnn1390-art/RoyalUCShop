import "server-only";
import { randomUUID } from "node:crypto";

const BUCKET = "payment-receipts";

function storageConfig() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Supabase receipt storage is not configured.");
  }
  const baseUrl = SUPABASE_URL.replace(/\/$/, "");
  return { baseUrl, serviceKey: SUPABASE_SERVICE_ROLE_KEY };
}

function encodeObjectPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export async function uploadReceipt(orderId: string, file: File): Promise<string> {
  const { baseUrl, serviceKey } = storageConfig();
  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${orderId}/${randomUUID()}.${extension}`;
  const response = await fetch(
    `${baseUrl}/storage/v1/object/${BUCKET}/${encodeObjectPath(path)}`,
    {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": file.type,
        "x-upsert": "false",
      },
      body: await file.arrayBuffer(),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok) throw new Error(`Receipt storage returned HTTP ${response.status}.`);
  return path;
}

export async function deleteReceipt(path: string): Promise<void> {
  const { baseUrl, serviceKey } = storageConfig();
  const response = await fetch(
    `${baseUrl}/storage/v1/object/${BUCKET}/${encodeObjectPath(path)}`,
    {
      method: "DELETE",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) throw new Error(`Receipt cleanup returned HTTP ${response.status}.`);
}

export async function createReceiptViewUrl(path: string): Promise<string> {
  const { baseUrl, serviceKey } = storageConfig();
  const response = await fetch(
    `${baseUrl}/storage/v1/object/sign/${BUCKET}/${encodeObjectPath(path)}`,
    {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn: 600 }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) throw new Error(`Could not create receipt view URL (HTTP ${response.status}).`);
  const result: unknown = await response.json();
  if (typeof result !== "object" || result === null || !("signedURL" in result) || typeof result.signedURL !== "string") {
    throw new Error("Receipt storage returned an invalid signed URL.");
  }
  const signedUrl = result.signedURL.startsWith("/")
    ? `${baseUrl}/storage/v1${result.signedURL}`
    : `${baseUrl}/storage/v1/${result.signedURL}`;
  return new URL(signedUrl).toString();
}
