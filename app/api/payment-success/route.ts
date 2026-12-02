import { NextResponse } from "next/server";
import crypto from "crypto";
import mongoose from "mongoose";
import { Resend } from "resend";
import Redis from "ioredis";
import Razorpay from "razorpay";
import { getCheckoutAmount, getCheckoutPlanByReportType, planIncludesWhatsAppQuestion, supportsUrgentDelivery, supportsNewYearPrediction } from "@/lib/checkout-plans";
import { buildOrderConfirmationEmail } from "@/lib/order-confirmation-email";
import { formatBirthTime } from "@/lib/birth-time";
import { getPaymentWhatsAppTemplate } from "@/lib/payment-whatsapp-template";
import { getWhatsAppSenderCredentials } from "@/lib/whatsappEnvironment";
import { markRecoveredOrder } from "@/lib/checkout-recovery";
import { attributionFromRazorpayNotes } from "@/lib/order-attribution";
import { enqueueMetaPurchase } from "@/lib/meta-purchase-queue";

// ==========================================
// 1. INITIALIZE SERVICES
// ==========================================
function getResend() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not configured.");
  return new Resend(apiKey);
}
const redis = new Redis(process.env.REDIS_URL!, {
  lazyConnect: true,
  maxRetriesPerRequest: 3
});

async function connectDB() {
  if (mongoose.connection.readyState >= 1) return;
  await mongoose.connect(process.env.MONGODB_URI!, {
    serverSelectionTimeoutMS: 5000,
  });
}

// Define Schema with tracking fields and NEW Partner details
const OrderSchema = new mongoose.Schema({
  paymentId: { type: String, required: true },
  orderId: { type: String, required: true },
  amount: { type: Number, required: true },
  reportType: { type: String },
  urgentDelivery: { type: Boolean, default: false },
  newYearPrediction: { type: Boolean, default: false },
  isTestOrder: { type: Boolean, default: false },
  recoveredFromCart: { type: Boolean, default: false },
  attribution: {
    source: String, utmSource: String, utmMedium: String, utmCampaign: String,
    referrerHost: String, metaClick: Boolean, googleClick: Boolean,
  },
  deliveryDueAt: { type: Date },
  customer: {
    name: String, email: String, phone: String,
    dob: String, tob: String, tobAccuracy: String, tobApproximateRange: String, city: String,
    pinCode: String, gender: String, language: String, 
    challenge: String, // Stores the value from the form
  },
  partner: {
    name: String,
    dob: String,
    tob: String,
    city: String,
    gender: String
  },
  challenge: { type: String }, // Top-level field for easy dashboard access
  status: { type: String, default: "Paid" },
  reportSent: { type: Boolean, default: false }, 
  answerSent: { type: Boolean, default: false },
},
  { 
  timestamps: true 
}
);

const Order = mongoose.models.Order || mongoose.model("Order", OrderSchema);

// UPDATED: Added optional templateData parameter while keeping all old logic intact
async function sendWhatsAppMessage(to: string, text: string, buttons?: string[], templateData?: any) {
  const { phoneNumberId, token } = getWhatsAppSenderCredentials();
  const url = `https://graph.facebook.com/v22.0/${phoneNumberId}/messages`;

  let payload: any = { messaging_product: "whatsapp", recipient_type: "individual", to: to };

  // 1. If Template Data is provided, use it (Bypasses 24-hour rule)
  if (templateData) {
    payload.type = "template";
    payload.template = {
      name: templateData.name,
      language: { code: templateData.language },
      components: [
        {
          type: "body",
          parameters: templateData.params.map((param: string) => ({
            type: "text",
            text: param
          }))
        }
      ]
    };
  } 
  // 2. Original Interactive Button Logic
  else if (buttons && buttons.length > 0) {
    payload.type = "interactive";
    payload.interactive = {
      type: "button",
      body: { text: text },
      action: {
        buttons: buttons.slice(0, 3).map((btnTitle, index) => ({
          type: "reply",
          reply: { id: `btn_${index}`, title: btnTitle.substring(0, 20) } 
        }))
      }
    };
  } 
  // 3. Original Standard Text Logic
  else {
    payload.type = "text";
    payload.text = { body: text };
  }

  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  
  if (!response.ok) {
    const err = await response.json();
    throw new Error(`WA API Error: ${JSON.stringify(err)}`);
  }
}

// ==========================================
// 2. MAIN POST HANDLER
// ==========================================
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature } = body;
    if (
      typeof razorpay_payment_id !== "string" ||
      typeof razorpay_order_id !== "string" ||
      typeof razorpay_signature !== "string"
    ) {
      return NextResponse.json({ error: "Invalid payment details." }, { status: 400 });
    }
    
    // A. VERIFY SIGNATURE
    const secret = process.env.RAZORPAY_KEY_SECRET!;
    const generatedSignature = crypto
      .createHmac("sha256", secret)
      .update(razorpay_order_id + "|" + razorpay_payment_id)
      .digest("hex");

    if (
      generatedSignature.length !== razorpay_signature.length ||
      !crypto.timingSafeEqual(Buffer.from(generatedSignature), Buffer.from(razorpay_signature))
    ) {
      return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
    }

    // Confirm against Razorpay's server-side records. The browser's form and
    // success callback are not authoritative for either payment state or price.
    const razorpay = new Razorpay({
      key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID as string,
      key_secret: secret,
    });
    const [gatewayOrder, gatewayPayment] = await Promise.all([
      razorpay.orders.fetch(razorpay_order_id),
      razorpay.payments.fetch(razorpay_payment_id),
    ]);
    const savedFormData = gatewayOrder.notes?.formData;
    const savedForm = typeof savedFormData === "string"
      ? JSON.parse(savedFormData)
      : null;
    const checkoutPlan = getCheckoutPlanByReportType(savedForm?.reportType);
    const urgentDelivery = savedForm?.urgentDelivery === true;
    const newYearPrediction = savedForm?.newYearPrediction === true;
    const expectedAmount = checkoutPlan ? getCheckoutAmount(checkoutPlan, urgentDelivery, newYearPrediction) : 0;

    if (
      gatewayOrder.id !== razorpay_order_id ||
      gatewayPayment.order_id !== razorpay_order_id ||
      gatewayPayment.id !== razorpay_payment_id ||
      gatewayOrder.currency !== "INR" ||
      gatewayPayment.currency !== "INR" ||
      !checkoutPlan ||
      (urgentDelivery && !supportsUrgentDelivery(checkoutPlan)) ||
      (newYearPrediction && !supportsNewYearPrediction(checkoutPlan)) ||
      Number(gatewayOrder.amount) !== expectedAmount * 100 ||
      Number(gatewayPayment.amount) !== expectedAmount * 100
    ) {
      return NextResponse.json({ error: "Payment does not match this order." }, { status: 400 });
    }

    if (gatewayPayment.status !== "captured" || gatewayOrder.status !== "paid") {
      return NextResponse.json({ success: false, pending: true }, { status: 202 });
    }

    const trustedForm = { ...savedForm, reportType: checkoutPlan.reportType, urgentDelivery };
    const finalAmount = expectedAmount;
    const isTestOrder = process.env.VERCEL_ENV === "preview";
    const recoveredFromCart = typeof gatewayOrder.notes?.recoverySourceHash === "string"
      && /^[a-f0-9]{64}$/.test(gatewayOrder.notes.recoverySourceHash);
    const attribution = attributionFromRazorpayNotes(gatewayOrder.notes, recoveredFromCart);

    // B. SAVE TO MONGODB
    await connectDB();
    try {
      await enqueueMetaPurchase({ orderId: razorpay_order_id, amountPaise: Number(gatewayPayment.amount), eventTime: Number(gatewayPayment.created_at), email: savedForm?.email, phone: savedForm?.phone });
    } catch {
      // Payment confirmation must remain available if optional tracking fails.
      console.error("Could not queue Meta purchase from checkout confirmation");
    }
    
    const existingOrder = await Order.findOne({ orderId: razorpay_order_id });
    if (existingOrder && existingOrder.status === "Paid") {
       return NextResponse.json({ success: true, message: "Duplicate" }, { status: 200 });
    }

    const newOrder = await Order.create({
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
      amount: finalAmount,
      reportType: trustedForm.reportType,
      urgentDelivery,
      newYearPrediction,
      isTestOrder,
      recoveredFromCart,
      attribution,
      ...(urgentDelivery ? { deliveryDueAt: new Date(Date.now() + 24 * 60 * 60 * 1000) } : {}),
      customer: trustedForm,
      partner: {
        name: trustedForm.partnerName,
        dob: trustedForm.partnerDob,
        tob: trustedForm.partnerTob,
        city: trustedForm.partnerCity,
        gender: trustedForm.partnerGender
      },
      // CAPTURING THE DYNAMIC CHALLENGE FROM FORM
      challenge: trustedForm.challenge || "No specific challenge provided",
      reportSent: false,
      answerSent: false,
      status: "Paid",
      createdAt: new Date()
    });

    console.log("new order body", newOrder);
    if (!newOrder) {
      console.log("Failed to create order in DB for:", razorpay_order_id);
      throw new Error("Failed to create order in database");
    }

    console.log("Order saved to DB with ID:", newOrder._id);
    await markRecoveredOrder(typeof gatewayOrder.notes?.recoverySourceHash === "string" ? gatewayOrder.notes.recoverySourceHash : undefined, razorpay_order_id, finalAmount);


    // C. PREPARE NOTIFICATION DATA
    const adminEmails = ["synergyinfosoft04@gmail.com", "surabhiastrology9@gmail.com"];
    const senderEmail = process.env.EMAIL_FROM || "Surabhi Astrology <info@surabhiastrology.com>";
    
    let formattedPhone = trustedForm.phone.replace(/\D/g, "");
    if (formattedPhone.length === 10) formattedPhone = `91${formattedPhone}`;

    const reportType = trustedForm.reportType || "Service";
    const isHi = trustedForm.language === "hindi";
    const includesWhatsAppQuestion = planIncludesWhatsAppQuestion(reportType);
    const kundliQuestionCollectedAtCheckout =
      reportType === "Surbhi Kundali - 10-Yr Report + 1Question" ||
      reportType === "Surbhi Kundali - Report + 1Question";
    const isMatchmaking = reportType.toLowerCase().includes("couple match making");

    let replyMessage = `✅ *Payment Confirmed!*\n\n🙏 *Radhe Radhe, ${trustedForm.name || "ji"}!*\nYour order for the *${reportType}* has been successfully confirmed.\n\nSurbhi ji and the team will deliver your detailed analysis right here within *${urgentDelivery ? "24" : "72"} hours*. ⏳`;
    let waButtons: string[] | undefined = undefined;

    if (kundliQuestionCollectedAtCheckout) {
      replyMessage += isHi
        ? `\n\n✨ चेकआउट पर चुना या लिखा गया आपका सवाल हमें मिल गया है।`
        : `\n\n✨ We have your question from checkout. You do not need to send it again.`;
    } else if (includesWhatsAppQuestion) {
      replyMessage += `\n\n✨ *Included:* Please send your one question here on WhatsApp.`;
      waButtons = isHi ? ["प्रश्न पूछें"] : ["Ask Question"];
    }

    const waTemplateData = getPaymentWhatsAppTemplate({
      customerName: trustedForm.name,
      reportType,
      language: trustedForm.language,
      urgentDelivery,
    });

    // D. EXECUTE ALL NOTIFICATIONS
    const results = await Promise.allSettled([
      // 1. Customer Email
      getResend().emails.send({
        from: senderEmail,
        to: trustedForm.email,
        ...buildOrderConfirmationEmail({
          name: trustedForm.name,
          reportType: trustedForm.reportType,
          amount: finalAmount,
          urgentDelivery,
          newYearPrediction,
          orderId: razorpay_order_id,
          paymentId: razorpay_payment_id,
          language: trustedForm.language,
        }),
      }),
      
      // 2. Admin Email
      getResend().emails.send({
        from: senderEmail,
        to: adminEmails,
        subject: `${isTestOrder ? "[TEST ORDER] " : ""}${recoveredFromCart ? "[CART RECOVERY] " : ""}${urgentDelivery ? "⚡ URGENT 24H | " : ""}🚨 NEW PAID ORDER: ${trustedForm.name} [₹${finalAmount}] | ${trustedForm.language}`,
        html: `
          <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e0e0e0; border-radius: 12px; overflow: hidden;">
            ${isTestOrder ? '<div style="background-color: #fff1f2; color: #9f1239; padding: 14px 25px; font-weight: bold; text-align: center;">TEST ORDER — Preview payment, not a live sale</div>' : ''}
            ${recoveredFromCart ? '<div style="background-color: #ecfdf5; color: #065f46; padding: 12px 25px; font-weight: bold; text-align: center;">CONVERTED FROM CART RECOVERY</div>' : ''}
            <div style="background-color: #8B1E1E; padding: 25px; text-align: center;">
              <h1 style="color: #ffffff; margin: 0; font-size: 24px;">New Premium Order! 🚀</h1>
              <p style="color: #F5D98A; margin: 5px 0 0 0; font-weight: bold; letter-spacing: 1px;">SURABHI ASTROLOGY</p>
            </div>
            
            <div style="padding: 30px; background-color: #ffffff;">
              <div style="margin-bottom: 25px; border-bottom: 2px solid #f8f8f8; padding-bottom: 15px;">
                <h3 style="color: #8B1E1E; margin-bottom: 10px; font-size: 18px;">🛒 Transaction Summary</h3>
                <table style="width: 100%; border-collapse: collapse;">
                  <tr><td style="padding: 5px 0; color: #666;">Report Type:</td><td style="padding: 5px 0; font-weight: bold; text-align: right;">${trustedForm.reportType}</td></tr>
                  <tr><td style="padding: 5px 0; color: #666;">Language:</td><td style="padding: 5px 0; font-weight: bold; text-align: right;">${trustedForm.language}</td></tr>
                  <tr><td style="padding: 5px 0; color: #666;">Amount Paid:</td><td style="padding: 5px 0; font-weight: bold; text-align: right; color: #1B4D30;">₹${finalAmount}</td></tr>
                  <tr><td style="padding: 5px 0; color: #666;">Order Source:</td><td style="padding: 5px 0; font-weight: bold; text-align: right;">${attribution.source}</td></tr>
                  ${urgentDelivery ? '<tr><td style="padding: 5px 0; color: #666;">Delivery:</td><td style="padding: 5px 0; font-weight: bold; text-align: right; color: #8B1E1E;">Urgent — within 24 hours (+₹199)</td></tr>' : ''}
                  ${newYearPrediction ? '<tr><td style="padding: 5px 0; color: #666;">Add-on:</td><td style="padding: 5px 0; font-weight: bold; text-align: right;">2027 New Year Prediction (+₹299)</td></tr>' : ''}
                </table>
              </div>

              <div style="margin-bottom: 25px; border-bottom: 2px solid #f8f8f8; padding-bottom: 15px;">
                <h3 style="color: #8B1E1E; margin-bottom: 10px; font-size: 18px;">👤 Person 1 Details</h3>
                <table style="width: 100%; border-collapse: collapse;">
                  <tr><td style="padding: 5px 0; color: #666;">Name:</td><td style="padding: 5px 0; font-weight: bold; text-align: right;">${trustedForm.name}</td></tr>
                  <tr><td style="padding: 5px 0; color: #666;">Birth Info:</td><td style="padding: 5px 0; font-weight: bold; text-align: right;">${trustedForm.dob} | ${formatBirthTime(trustedForm.tob, trustedForm.tobAccuracy, trustedForm.tobApproximateRange)}</td></tr>
                  <tr><td style="padding: 5px 0; color: #666;">Location:</td><td style="padding: 5px 0; font-weight: bold; text-align: right;">${trustedForm.city} (${trustedForm.pinCode})</td></tr>
                </table>
              </div>

              ${isMatchmaking ? `
              <div style="margin-bottom: 25px; border-bottom: 2px solid #f8f8f8; padding-bottom: 15px;">
                <h3 style="color: #8B1E1E; margin-bottom: 10px; font-size: 18px;">💑 Person 2 Details (Partner)</h3>
                <table style="width: 100%; border-collapse: collapse;">
                  <tr><td style="padding: 5px 0; color: #666;">Name:</td><td style="padding: 5px 0; font-weight: bold; text-align: right;">${trustedForm.partnerName}</td></tr>
                  <tr><td style="padding: 5px 0; color: #666;">Birth Info:</td><td style="padding: 5px 0; font-weight: bold; text-align: right;">${trustedForm.partnerDob} | ${trustedForm.partnerTob}</td></tr>
                  <tr><td style="padding: 5px 0; color: #666;">Location:</td><td style="padding: 5px 0; font-weight: bold; text-align: right;">${trustedForm.partnerCity}</td></tr>
                </table>
              </div>
              ` : ''}

              <div style="margin-bottom: 10px;">
                <h3 style="color: #8B1E1E; margin-bottom: 10px; font-size: 18px;">🎯 Current Challenge / Question</h3>
                <p style="background-color: #f4f4f4; padding: 15px; border-radius: 8px; color: #333; line-height: 1.5; font-style: italic;">
                  "${trustedForm.challenge || "No specific challenge provided."}"
                </p>
              </div>

              <div style="text-align: center; margin-top: 30px;">
                <a href="https://wa.me/${formattedPhone}" style="background-color: #1B4D30; color: #ffffff; padding: 12px 25px; text-decoration: none; border-radius: 30px; font-weight: bold; display: inline-block;">Open User WhatsApp</a>
              </div>
            </div>
          </div>
        `,
      }),
      
      // 3. WhatsApp Message (Passes the newly injected Template Data to bypass 24h rule)
      sendWhatsAppMessage(formattedPhone, replyMessage, waButtons, waTemplateData),
      
      // 4. Redis Update
      redis.set(
        `user_state:${formattedPhone}`, 
        JSON.stringify({ 
          step: includesWhatsAppQuestion && !kundliQuestionCollectedAtCheckout ? "F1_START" : "F1_END",
          userData: { 
            name: trustedForm.name,
            intent: reportType, 
            language: isHi ? "hi" : "en",
            challenge: trustedForm.challenge // Sync challenge to Bot state
          } 
        }), 
        "EX", 86400
      )
    ]);

    return NextResponse.json({ success: true }, { status: 200 });

  } catch (error: any) {
    console.error("Critical verification error:", error);
    return NextResponse.json({ error: error.message || "Server error" }, { status: 500 });
  }
}
