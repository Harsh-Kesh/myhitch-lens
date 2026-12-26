"use client";

import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button, buttonClasses } from "@/components/ui/Button";
import { dashCard, dashHeading } from "@/components/ui/DashboardKit";

import { startCheckout } from "./actions";

type Ready = { clientSecret: string; stripe: Promise<Stripe | null>; livemode: boolean; returnPath: string };

/** Asks the server for this order's Portal payment, then shows Stripe's card form for it. */
export function OrderCheckout({ orderId, description, amount, backHref }: { orderId: string; description: string; amount: string; backHref: string }) {
  const [ready, setReady] = useState<Ready | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    let live = true;
    startCheckout(orderId).then((r) => {
      if (!live) return;
      if ("error" in r) setError(r.error);
      else if ("paid" in r) router.replace(`${r.returnPath}?order=${encodeURIComponent(orderId)}`);
      else setReady({ clientSecret: r.clientSecret, stripe: loadStripe(r.publishableKey), livemode: r.livemode, returnPath: r.returnPath });
    });
    return () => {
      live = false;
    };
  }, [orderId, router]);

  return (
    <div className={`${dashCard} max-w-[560px]`}>
      <h3 className={dashHeading}>{description}</h3>
      <p className="mb-5 text-[22px] font-bold text-text-main">
        {amount} <span className="text-[13px] font-normal text-text-muted">one-time</span>
      </p>

      {error ? (
        <>
          <p className="mb-4 rounded-lg bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</p>
          <Link href={backHref} className={buttonClasses("secondary", "md")}>
            Back
          </Link>
        </>
      ) : !ready ? (
        <p className="text-[13px] text-text-muted">Preparing a secure payment…</p>
      ) : (
        <>
          {!ready.livemode && (
            <p className="mb-4 rounded-lg bg-warning/10 px-3 py-2 text-[12.5px] text-text-main">
              Test mode: no real money is taken. Use card 4242 4242 4242 4242, any future date and any CVC.
            </p>
          )}
          <Elements
            stripe={ready.stripe}
            options={{
              clientSecret: ready.clientSecret,
              appearance: { theme: "stripe", variables: { colorPrimary: "#28abdf", colorText: "#020c3f", colorDanger: "#dc2626", borderRadius: "8px" } },
            }}
          >
            <PayForm orderId={orderId} amount={amount} returnPath={ready.returnPath} backHref={backHref} />
          </Elements>
        </>
      )}
    </div>
  );
}

function PayForm({ orderId, amount, returnPath, backHref }: { orderId: string; amount: string; returnPath: string; backHref: string }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    // Back on Lens, the payment is checked with the Portal before anything is published or booked.
    const { error: failed } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: `${window.location.origin}${returnPath}?order=${encodeURIComponent(orderId)}` },
    });
    // Only reached when the payment didn't go through (a success leaves the page for return_url).
    setError(failed?.message ?? "The payment didn't go through. Please try again.");
    setBusy(false);
  }

  return (
    <form onSubmit={submit}>
      <PaymentElement />
      {error && <p className="mt-3 text-[13px] text-danger">{error}</p>}
      <div className="mt-5 flex items-center gap-3">
        <Button type="submit" disabled={!stripe || busy}>
          {busy ? "Paying…" : `Pay ${amount}`}
        </Button>
        <Link href={backHref} className="text-[13px] font-semibold text-text-muted hover:underline">
          Cancel
        </Link>
      </div>
      <p className="mt-4 text-[11.5px] text-text-muted">Payments are processed by Stripe for MYHitch. Lens never sees your card.</p>
    </form>
  );
}
