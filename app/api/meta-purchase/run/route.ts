import crypto from "crypto";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { processMetaPurchases } from "@/lib/meta-purchase-queue";

export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = process.env.META_PURCHASE_RUN_SECRET;
  const supplied = request.headers.get("authorization") || "";
  const expected = `Bearer ${secret || ""}`;
  if (!secret || Buffer.byteLength(supplied) !== Buffer.byteLength(expected) || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    await connectDB();
    return NextResponse.json(await processMetaPurchases());
  } catch {
    return NextResponse.json({ error: "Sender unavailable or not configured" }, { status: 503 });
  }
}
