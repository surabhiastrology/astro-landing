"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowUpRight, Check, Clock3, ClipboardList, CreditCard, Headset, IndianRupee, LoaderCircle, Mail, MessageCircle, RotateCcw, ShieldCheck, Sparkles, Tag } from "lucide-react";
import { trackVerifiedPurchaseOnce } from "@/lib/meta-checkout-events";

type Receipt = {
  name: string;
  reportType: string;
  amount: number;
  urgentDelivery?: boolean;
  newYearPrediction?: boolean;
  orderId: string;
  paymentId: string | null;
};

type ReceiptState = "checking" | "paid" | "pending" | "unavailable";

function formatAmount(amount: number) {
  return `₹${amount.toLocaleString("en-IN")}`;
}

export default function SuccessPage() {
  const [state, setState] = useState<ReceiptState>("checking");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [orderId, setOrderId] = useState("");
  const [retry, setRetry] = useState(0);
  const [isDemoPreview, setIsDemoPreview] = useState(false);

  const checkReceipt = useCallback(async () => {
    if (process.env.NODE_ENV === "development" &&
        new URLSearchParams(window.location.search).get("preview") === "paid") {
      setIsDemoPreview(true);
      setReceipt({
        name: "Sample Customer",
        reportType: "Surbhi Kundali - 10-Yr Report + 1Question",
        amount: 999,
        orderId: "order_demo_preview",
        paymentId: "pay_demo_preview",
      });
      setState("paid");
      return;
    }

    const id = new URLSearchParams(window.location.search).get("orderId") || "";
    setOrderId(id);

    if (!/^order_[a-zA-Z0-9]+$/.test(id)) {
      setState("unavailable");
      return;
    }

    const token = sessionStorage.getItem(`order-receipt:${id}`);
    if (!token) {
      setState("unavailable");
      return;
    }

    setState("checking");
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const response = await fetch("/api/order-receipt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ orderId: id, receiptToken: token }),
        });

        if (response.status === 404) {
          setState("unavailable");
          return;
        }

        if (response.ok) {
          const result = await response.json() as { status?: string; receipt?: Receipt };
          if (result.receipt) setReceipt(result.receipt);
          if (result.status === "paid" && result.receipt) {
            trackVerifiedPurchaseOnce(result.receipt.orderId, result.receipt.amount, result.receipt.reportType);
            setState("paid");
            return;
          }
        }
      } catch {
        // Retry briefly; a temporary connection issue should not imply failure.
      }

      if (attempt < 7) await new Promise((resolve) => window.setTimeout(resolve, 1800));
    }

    setState("pending");
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void checkReceipt(), 0);
    return () => window.clearTimeout(timer);
  }, [checkReceipt, retry]);

  const isPaid = state === "paid";
  const isChecking = state === "checking";
  const isCallService = /consultation|call/i.test(receipt?.reportType || "");
  const supportText = orderId
    ? `Hi, I completed checkout but need help confirming my payment. Order reference: ${orderId}`
    : "Hi, I need help confirming my checkout payment.";
  const whatsappUrl = `https://wa.me/919828551330?text=${encodeURIComponent(supportText)}`;
  const emailUrl = `mailto:info@surabhiastrology.com?subject=${encodeURIComponent("Help confirming my payment")}&body=${encodeURIComponent(supportText)}`;

  const copy = {
    support: "Support",
    checking: "Confirming your payment",
    paid: "Your order is confirmed",
    pending: "Your payment is still being confirmed",
    unavailable: "Need help confirming your order?",
    checkingBody: "Please stay on this page while we verify your payment with Razorpay. This usually takes a few seconds—please don’t pay again.",
    paidBody: receipt?.urgentDelivery
      ? "Your payment is confirmed. There’s nothing else to pay. Check WhatsApp and email for your order details; your report will arrive on WhatsApp within 24 hours."
      : "Your payment is confirmed. There’s nothing else to pay. Check WhatsApp and email for your order details and next steps.",
    pendingBody: "Razorpay hasn’t confirmed the final status yet. Please don’t pay again; share the order reference below if you contact us.",
    unavailableBody: "If you completed a payment, contact us with your order reference and we’ll help check it.",
    receipt: "Payment receipt",
    report: "Report",
    amount: "Amount paid",
    orderReference: "Order reference",
    paymentReference: "Payment reference",
    next: "What happens next",
    stepOne: "Your payment is confirmed. There is nothing else to pay or submit.",
    stepTwo: isCallService
      ? "Our team will review your details and coordinate your consultation."
      : "Surbhi Gupta and the team will prepare your selected report.",
    stepThree: isCallService
      ? "We’ll contact you on WhatsApp with the next steps for your call."
      : receipt?.urgentDelivery
        ? "We’ll send your report on WhatsApp within 24 hours of confirmed payment."
        : "When it’s ready, we’ll send it to you on WhatsApp.",
    pendingHelp: "Our support team can check the order reference. Please don’t make another payment while confirmation is pending.",
    checkAgain: "Check again",
    checkingButton: "Checking…",
    whatsapp: "WhatsApp support",
    email: "Email support",
    brandLine: "Your Kundali, personally prepared by Surbhi Gupta.",
  };

  const title = isPaid ? copy.paid : isChecking ? copy.checking : state === "pending" ? copy.pending : copy.unavailable;
  const description = isPaid ? copy.paidBody : isChecking ? copy.checkingBody : state === "pending" ? copy.pendingBody : copy.unavailableBody;

  return (
    <main className="min-h-dvh bg-white text-[#2A1400] lg:bg-[#FCF7EE]">
      <header className="sticky top-0 z-50 border-b border-[#E8D8B8] bg-white px-4 py-1">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between">
          <Link href="/" aria-label="Surabhi Astrology home" className="flex items-center gap-2">
            <img src="/surbhi-astrology-logo.png" alt="Surbhi Astrology — Celebrity Astrologer Surbhi Gupta" className="h-12 w-auto object-contain md:h-16" />
          </Link>
          <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" aria-label="Chat with us on WhatsApp" className="flex min-h-10 items-center gap-2.5 rounded-xl border border-[#E8D8B8] bg-white px-2.5 py-1.5 text-[#168A55] shadow-[0_2px_8px_rgba(61,22,0,0.04)] transition-colors hover:bg-[#F5FBF7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#168A55] focus-visible:ring-offset-2 sm:px-3.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E6F5EE]">
              <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M20.52 3.48A11.79 11.79 0 0 0 12.13 0C5.58 0 .25 5.33.25 11.88c0 2.1.55 4.16 1.59 5.98L.15 24l6.29-1.65a11.9 11.9 0 0 0 5.69 1.45h.01c6.55 0 11.88-5.33 11.88-11.88 0-3.17-1.24-6.15-3.5-8.44ZM12.14 21.8h-.01a9.9 9.9 0 0 1-5.04-1.38l-.36-.21-3.73.98 1-3.64-.24-.37a9.88 9.88 0 1 1 8.38 4.62Zm5.42-7.4c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.27-.47-2.42-1.5-.9-.8-1.51-1.78-1.68-2.08-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.49 0 1.47 1.07 2.89 1.22 3.09.15.2 2.1 3.2 5.1 4.49.71.3 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2.01-1.42.25-.7.25-1.3.17-1.42-.07-.13-.27-.2-.57-.35Z" />
              </svg>
            </span>
            <span className="hidden text-left leading-tight sm:block"><span className="block text-[11px] font-medium text-[#475569]">Need Help?</span><span className="block text-xs font-semibold">Chat on WhatsApp →</span></span>
          </a>
        </div>
      </header>

      <div className="px-4 py-5 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-6xl">

        <div className="bg-white lg:overflow-hidden lg:rounded-[26px] lg:border lg:border-[#DCC9A8] lg:bg-[#FFFEFB] lg:shadow-[0_18px_54px_rgba(68,39,17,0.08)]">
          <div className="grid lg:grid-cols-[0.92fr_1.08fr]">
            <section aria-label="Order receipt" className="order-2 bg-white lg:order-1 lg:border-r lg:border-[#E8D8B8] lg:bg-[#FCF8F0]">
              <div className="px-0 py-5 lg:p-8">
                <div className="relative mb-7 hidden aspect-[16/9] overflow-hidden rounded-2xl bg-[#F2E7D4] lg:block">
                  <Image
                    src="/premium-kundali-report-astrology-banner.webp"
                    alt="Surbhi Kundali report prepared by Surabhi Astrology"
                    fill
                    sizes="(min-width: 1024px) 42vw, 0px"
                    className="object-cover"
                  />
                </div>

                <div className="mb-5 flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F4EADF] text-[#8B1E1E]">
                    <ClipboardList size={19} aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8B1E1E]">Order receipt</p>
                    <h2 className="font-sans text-xl font-bold text-[#2A1400]">{copy.receipt}</h2>
                  </div>
                </div>

                {isChecking ? (
                  <div>
                    <div aria-hidden="true" className="space-y-3 motion-safe:animate-pulse">
                      {["w-2/3", "w-1/2", "w-3/4", "w-2/5"].map((width) => (
                        <div key={width} className="flex items-center gap-3 border-b border-dashed border-[#E3D3B7] py-3">
                          <span className="h-9 w-9 shrink-0 rounded-full bg-[#EFE2CE]" />
                          <span className="h-3 w-20 rounded-full bg-[#EFE2CE]" />
                          <span className={`ml-auto h-3 ${width} max-w-[38%] rounded-full bg-[#EFE2CE]`} />
                        </div>
                      ))}
                    </div>
                    <p className="mt-4 text-sm leading-6 text-[#6B4423]">Your verified receipt will appear here automatically.</p>
                    {orderId && <p className="mt-2 break-all font-mono text-xs text-[#6B4423]">Order reference: {orderId}</p>}
                  </div>
                ) : receipt ? (
                  <dl className="divide-y divide-dashed divide-[#E3D3B7]">
                    <div className="flex items-center gap-3 py-3.5 sm:gap-4">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#8B1E1E]"><ClipboardList size={17} aria-hidden="true" /></span>
                      <dt className="shrink-0 text-sm text-[#6B4423]">{copy.report}</dt>
                      <dd className="ml-auto max-w-[62%] text-right text-sm font-medium leading-5 text-[#2A1400] sm:text-[15px]">{receipt.reportType}</dd>
                    </div>
                    <div className="flex items-center gap-3 py-3.5 sm:gap-4">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#8B1E1E]"><IndianRupee size={18} aria-hidden="true" /></span>
                      <dt className="text-sm text-[#6B4423]">{copy.amount}</dt>
                      <dd className="ml-auto text-xl font-semibold tabular-nums text-[#2A1400]">{formatAmount(receipt.amount)}</dd>
                    </div>
                    {receipt.newYearPrediction && <div className="flex items-center justify-between gap-3 py-3.5"><dt className="text-sm text-[#6B4423]">Add-on</dt><dd className="text-right text-sm font-semibold text-[#8B1E1E]">2027 New Year Prediction (+₹299)</dd></div>}
                    {receipt.urgentDelivery && (
                      <div className="flex items-center gap-3 py-3.5 sm:gap-4">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#8B1E1E]"><Clock3 size={18} aria-hidden="true" /></span>
                        <dt className="text-sm text-[#6B4423]">Delivery</dt>
                        <dd className="ml-auto text-right text-sm font-semibold text-[#8B1E1E]">Priority · within 24 hours (+₹199)</dd>
                      </div>
                    )}
                    <div className="flex items-center gap-3 py-3.5 sm:gap-4">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#8B1E1E]"><Tag size={17} aria-hidden="true" /></span>
                      <dt className="shrink-0 text-sm text-[#6B4423]">{copy.orderReference}</dt>
                      <dd className="ml-auto max-w-[62%] break-all text-right font-mono text-[11px] leading-5 text-[#4C392D]">{receipt.orderId}</dd>
                    </div>
                    {isPaid && receipt.paymentId && (
                      <div className="flex items-center gap-3 py-3.5 sm:gap-4">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#8B1E1E]"><CreditCard size={17} aria-hidden="true" /></span>
                        <dt className="shrink-0 text-sm text-[#6B4423]">{copy.paymentReference}</dt>
                        <dd className="ml-auto max-w-[62%] break-all text-right font-mono text-[11px] leading-5 text-[#4C392D]">{receipt.paymentId}</dd>
                      </div>
                    )}
                  </dl>
                ) : orderId ? (
                  <p className="break-all border-t border-dashed border-[#E3D3B7] pt-4 text-sm text-[#6B4423]">{copy.orderReference}: <span className="font-mono text-xs text-[#4C392D]">{orderId}</span></p>
                ) : (
                  <p className="text-sm leading-6 text-[#6B4423]">Your order details will appear here once we can verify your checkout.</p>
                )}

                <div aria-live="polite" className={`mt-6 flex items-center gap-3 rounded-2xl p-4 sm:p-5 ${isPaid ? "bg-[#EEF4E9]" : "bg-[#F7F0E4]"}`}>
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${isPaid ? "bg-[#2D8A58] text-white" : "bg-[#F1E3C8] text-[#8B1E1E]"}`}>
                    {isPaid ? <ShieldCheck size={24} aria-hidden="true" /> : isChecking ? <LoaderCircle size={23} className="motion-safe:animate-spin" aria-hidden="true" /> : state === "pending" ? <Clock3 size={22} aria-hidden="true" /> : <ShieldCheck size={22} aria-hidden="true" />}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#2A1400]">{isPaid ? "Payment successful" : isChecking ? "Verifying with Razorpay" : state === "pending" ? "Payment confirmation pending" : "Need help confirming?"}</p>
                    <p className="mt-0.5 text-sm leading-5 text-[#6B4423]">{isPaid ? "Your payment has been securely processed." : description}</p>
                  </div>
                </div>
              </div>
            </section>

            <section aria-label="Payment confirmation" aria-live="polite" className="order-1 bg-white px-0 py-7 lg:order-2 lg:px-10 lg:py-10">
              <div className="mb-7 flex items-start gap-4 sm:mb-8">
                <span className={`mt-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${isPaid ? "bg-[#19965A] text-white" : "bg-[#F4EADF] text-[#8B1E1E]"}`}>
                  {isPaid ? <Check size={25} strokeWidth={2.5} aria-hidden="true" /> : isChecking ? <LoaderCircle size={26} className="motion-safe:animate-spin" aria-hidden="true" /> : state === "pending" ? <Clock3 size={23} aria-hidden="true" /> : <ShieldCheck size={23} aria-hidden="true" />}
                </span>
                <div className="min-w-0">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8B1E1E]">{isPaid ? "Payment received" : isChecking ? "Secure payment check" : "Payment support"}</p>
                  <h1 className="font-serif text-[30px] font-medium leading-tight text-[#2A1400] sm:text-4xl">{isPaid && receipt?.name ? <>Thank you, <span className="text-[#8B1E1E]">{receipt.name}</span></> : title}</h1>
                  {isPaid && receipt?.name && <p className="mt-1 text-lg font-semibold text-[#C8A84B]">Your order is confirmed!</p>}
                  {isDemoPreview && <p className="mt-2 text-xs font-semibold text-[#8B1E1E]">Design preview only · no payment was made</p>}
                  <p className="mt-3 max-w-xl text-[15px] leading-7 text-[#6B4423]">{description}</p>
                </div>
                {isPaid && <Sparkles className="mt-2 hidden shrink-0 text-[#B9782E] sm:block" size={23} aria-hidden="true" />}
              </div>

              {isChecking ? (
                <div role="status" className="mb-7 rounded-2xl border border-[#E8D8B8] bg-[#FFFCF6] p-5 sm:mb-8 sm:p-6">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F4EADF] text-[#8B1E1E]">
                      <LoaderCircle size={24} className="motion-safe:animate-spin" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="text-base font-semibold text-[#2A1400]">Checking your payment securely</h2>
                      <p className="mt-0.5 text-sm text-[#6B4423]">Your confirmation and next steps will appear here automatically.</p>
                    </div>
                  </div>
                  <div aria-hidden="true" className="mt-6 space-y-3 motion-safe:animate-pulse">
                    <div className="h-3 w-4/5 rounded-full bg-[#EFE2CE]" />
                    <div className="h-3 w-full rounded-full bg-[#EFE2CE]" />
                    <div className="h-3 w-2/3 rounded-full bg-[#EFE2CE]" />
                  </div>
                  <p className="mt-6 border-t border-[#E8D8B8] pt-4 text-sm leading-6 text-[#6B4423]">Please don’t make another payment while this check is in progress.</p>
                </div>
              ) : isPaid ? (
                <div className="mb-7 rounded-2xl border border-[#E8D8B8] bg-[#FFFCF6] p-5 sm:mb-8 sm:p-6">
                  <h2 className="mb-5 flex items-center gap-2.5 font-serif text-2xl font-semibold text-[#2A1400]">
                    <Sparkles size={20} className="text-[#C8A84B]" aria-hidden="true" /> {copy.next}?
                  </h2>
                  <ol className="relative space-y-5 before:absolute before:bottom-5 before:left-[15px] before:top-5 before:border-l-2 before:border-dashed before:border-[#D9B681]">
                    {[
                      { title: "Payment received", detail: copy.stepOne },
                      { title: isCallService ? "Consultation coordinated" : "Your report is prepared", detail: copy.stepTwo },
                      { title: isCallService ? "We contact you on WhatsApp" : "Report delivered to you", detail: copy.stepThree },
                    ].map((step, index) => (
                      <li key={step.title} className="relative flex gap-3.5 sm:gap-4">
                        <span className="z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E6C9A4] bg-[#F9EAE2] text-xs font-semibold text-[#8B1E1E]">0{index + 1}</span>
                        <div className="pt-0.5">
                          <h3 className="font-sans text-base font-bold leading-6 text-[#2A1400] sm:text-lg">{step.title}</h3>
                          <p className="mt-1 text-sm leading-6 text-[#6B4423]">{step.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : (
                <div className="mb-7 rounded-2xl border border-[#E8D8B8] bg-[#FFFCF6] p-5 sm:mb-8 sm:p-6">
                  <p className="mb-5 text-sm leading-6 text-[#6B4423]">{copy.pendingHelp}</p>
                  {state !== "unavailable" && (
                    <button onClick={() => setRetry((count) => count + 1)} disabled={isChecking} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#B99B74] px-4 text-sm font-semibold text-[#5D3522] transition hover:bg-[#FBF5EB] disabled:cursor-wait disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8B1E1E]">
                      <RotateCcw size={16} aria-hidden="true" /> {isChecking ? copy.checkingButton : copy.checkAgain}
                    </button>
                  )}
                </div>
              )}

              {isPaid && (
                <div className="relative mb-7 aspect-[16/9] overflow-hidden rounded-2xl bg-[#F2E7D4] lg:hidden">
                  <Image
                    src="/premium-kundali-report-astrology-banner.webp"
                    alt="Surbhi Kundali report prepared by Surabhi Astrology"
                    fill
                    sizes="(max-width: 1023px) calc(100vw - 32px), 0px"
                    className="object-cover"
                  />
                </div>
              )}

              {isPaid && !isCallService && /surbhi kundali/i.test(receipt?.reportType || "") && (
                <aside aria-labelledby="consultation-invitation-title" className="mb-7 rounded-2xl border border-[#E4D2B4] bg-[#FCF8F0] p-4 sm:p-5">
                  <div className="flex items-center gap-4">
                    <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-[#EEDFCC] sm:h-24 sm:w-24">
                      <Image
                        src="/checkout/surbhi-consultation-session.webp"
                        alt="Surbhi ji at her desk"
                        fill
                        sizes="(max-width: 639px) 80px, 96px"
                        className="object-cover object-center"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#8B1E1E]">Personal guidance</p>
                      <h2 id="consultation-invitation-title" className="mt-1 font-serif text-xl font-semibold leading-6 text-[#2A1400]">Speak with Surbhi ji</h2>
                      <p className="mt-1 text-sm leading-5 text-[#6B4423]">Discuss your report or a question in a private 30-minute voice consultation.</p>
                      <p className="mt-2 text-sm font-bold text-[#8B1E1E]">₹11,000 · 30 minutes</p>
                    </div>
                  </div>
                  <a
                    href="/checkout?service=Surbhi%20Consultation&plan=Voice%20Call"
                    className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#8B1E1E] bg-white px-4 py-2.5 text-sm font-semibold text-[#8B1E1E] transition-colors hover:bg-[#8B1E1E] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8B1E1E] focus-visible:ring-offset-2 sm:w-auto"
                  >
                    Book voice consultation <ArrowUpRight size={16} aria-hidden="true" />
                  </a>
                  <p className="mt-2 text-xs leading-5 text-[#6B4423]">After booking, our team will contact you on WhatsApp to coordinate your call.</p>
                </aside>
              )}

              <div className="border-t border-[#E8D8B8] pt-5 sm:pt-6">
                <div className="mb-4 flex items-center gap-3">
                  <Headset size={22} className="text-[#8B1E1E]" aria-hidden="true" />
                  <div>
                    <h2 className="font-serif text-xl font-semibold text-[#2A1400]">Need Help?</h2>
                    <p className="text-sm text-[#6B4423]">We’re here to assist you with any questions.</p>
                  </div>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <a href={whatsappUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#8B1E1E] px-6 text-sm font-semibold text-white transition hover:bg-[#741818] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8B1E1E] sm:w-auto">
                    <MessageCircle size={17} aria-hidden="true" /> {copy.whatsapp} <span aria-hidden="true">→</span>
                  </a>
                  <a href={emailUrl} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#D7B17D] px-6 text-sm font-semibold text-[#6B3924] underline decoration-[#C8A77D] underline-offset-4 transition hover:bg-[#FBF5EB] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8B1E1E] sm:w-auto">
                    <Mail size={16} aria-hidden="true" /> {copy.email}
                  </a>
                </div>
              </div>
            </section>
          </div>
        </div>

      </div>
      </div>
    </main>
  );
}
