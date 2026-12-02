import crypto from "crypto";

/** Build a stable event identifier shared with the browser pixel. */
export function metaPurchaseEventId(orderId: string): string {
  if (!/^order_[a-zA-Z0-9]+$/.test(orderId)) throw new Error("Invalid order ID");
  return `purchase_${orderId}`;
}

/** Meta expects normalized SHA-256 identifiers; never log the input. */
export function hashMetaIdentifier(value: string): string {
  return crypto.createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}

export type ConfirmedPurchase = {
  orderId: string;
  amountPaise: number;
  eventTime: number;
  email?: string;
  phone?: string;
};

/** Build only from a server-verified captured payment, never client totals. */
export function buildMetaPurchaseEvent(purchase: ConfirmedPurchase) {
  if (!Number.isSafeInteger(purchase.amountPaise) || purchase.amountPaise <= 0 ||
      !Number.isSafeInteger(purchase.eventTime) || purchase.eventTime <= 0) {
    throw new Error("Invalid confirmed purchase");
  }
  const userData: { em?: string[]; ph?: string[] } = {};
  const email = purchase.email?.trim().toLowerCase();
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) userData.em = [hashMetaIdentifier(email)];
  const digits = purchase.phone?.replace(/\D/g, "") || "";
  const phone = /^[6-9]\d{9}$/.test(digits) ? `91${digits}` : digits;
  if (/^[1-9]\d{9,14}$/.test(phone)) userData.ph = [hashMetaIdentifier(phone)];
  return {
    event_name: "Purchase",
    event_time: purchase.eventTime,
    event_id: metaPurchaseEventId(purchase.orderId),
    action_source: "website",
    event_source_url: "https://kundalireport.surabhiastrology.com/",
    user_data: userData,
    custom_data: { currency: "INR", value: purchase.amountPaise / 100 },
  };
}
