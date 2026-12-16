// Supabase Edge Function (deployed under the name "super-responder"): marks a player as Pro after a Stripe payment.
// Secrets needed: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically).
// Stripe events to send here: checkout.session.completed and checkout.session.async_payment_succeeded.
//
// Safe to receive the same event twice or out of order: setting pro=true again changes nothing.
// If the player's profile row can't be found yet, we answer 500 so Stripe retries later (it retries for up to 3 days).
import Stripe from "npm:stripe@17.7.0";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  const sig = req.headers.get("stripe-signature");
  if (!sig) return new Response("Missing signature", { status: 400 });
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, sig, Deno.env.get("STRIPE_WEBHOOK_SECRET")!);
  } catch (_e) {
    return new Response("Bad signature", { status: 400 });
  }

  const paidEvent =
    event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded";
  if (!paidEvent) return new Response("ignored");

  const s = event.data.object as Stripe.Checkout.Session;
  // "completed" can arrive before a delayed payment method has actually paid; the async_payment_succeeded event follows.
  if (s.payment_status !== "paid") return new Response("not paid yet");

  const uid = s.client_reference_id;
  if (!uid || !UUID.test(uid)) {
    // Bought without being signed in (or a bad id). Nothing to unlock automatically; log it so it can be fixed by hand.
    console.error(`Paid session ${s.id} has no usable client_reference_id (${uid ?? "none"}); email: ${s.customer_details?.email ?? "?"}`);
    return new Response("no player id");
  }

  const { data, error } = await admin.from("profiles").update({ pro: true }).eq("id", uid).select("id");
  if (error) {
    console.error(`DB error for ${uid}: ${error.message}`);
    return new Response("DB error", { status: 500 });
  }
  if (!data || data.length === 0) {
    console.error(`No profile row for ${uid} yet (session ${s.id}); asking Stripe to retry.`);
    return new Response("profile not found", { status: 500 });
  }
  return new Response("ok");
});
