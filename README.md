# UC LAND

Next.js storefront for PUBG Mobile UC packages with a persistent multi-item cart, Supabase order records, and Pasargad's classic XML-key payment API.

## Payment setup

1. Copy `.env.example` to `.env.local`.
2. Set the Pasargad merchant and terminal codes, and base64-encode the XML private key. For example:

   ```bash
   base64 -w 0 /path/to/pasargad-private-key.xml
   ```

3. Generate `PAYMENT_STATE_SECRET` with `openssl rand -base64 32`.
4. Set `PAYMENT_SITE_URL` to the public HTTPS origin of this app.
5. In Supabase SQL Editor, run `supabase/schema.sql`.
6. Set `SUPABASE_URL` and the project's `SUPABASE_SERVICE_ROLE_KEY`.
7. Generate `ORDERS_ADMIN_TOKEN` with `openssl rand -base64 32`.
8. For card-to-card transfers, set `CARD_TRANSFER_BANK`, `CARD_TRANSFER_HOLDER`, and `CARD_TRANSFER_CARD_NUMBER`.
9. Restart the Next.js server.

The private key, Supabase service-role key, and admin token must stay server-side and must never be committed. The recipient card details are shown publicly to customers and are not credentials. Prices are displayed in toman and sent to Pasargad in rial. Pasargad orders are recorded as `pending` before redirecting to the gateway and only change to `paid` after the callback is checked and verified. Card-transfer orders include a transaction reference and private receipt image, and remain `pending_verification` until an admin reviews them. Repeated callbacks for the same verified payment are idempotent. Open `/admin/orders` and enter `ORDERS_ADMIN_TOKEN` to review the latest 100 orders, inspect signed receipt links, approve/reject card-transfer proof, and mark paid orders as fulfilled. UC delivery is not automated; the fulfillment status is an operator record.

The shopping cart is saved in the customer's browser, supports multiple UC packs and quantities, and the server recalculates all prices before creating an order.

## Run locally

```bash
npm run dev
```

The app returns a configuration error until valid Pasargad credentials are set. Use official Pasargad production credentials only on a public HTTPS deployment.

## Deploy to a Node.js host

This app needs a host that supports a running Next.js server and API routes; static-only hosting is not supported. Use Node.js 20.9 or newer.

1. Push the project to your Git provider and connect it to a Next.js-compatible hosting service, or copy it to a Node.js server.
2. Set up Supabase by running `supabase/schema.sql`.
3. Add every required variable from `.env.example` in the host's server-side environment settings. Do not add `NEXT_PUBLIC_` to private credentials or commit real values.
4. Set `PAYMENT_SITE_URL` to the final public HTTPS origin before testing the Pasargad callback.
5. Build with `npm ci && npm run build`, then start with `npm run start`. Configure the host to route HTTPS traffic to the app's assigned port.
6. Test the storefront, card-transfer details, admin order review, and payment callback on the deployed domain.

Do not deploy as a static export: checkout, order management, and private receipt handling require server-side routes.
