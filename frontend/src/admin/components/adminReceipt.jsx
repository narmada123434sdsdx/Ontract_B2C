import { jsPDF } from "jspdf";

export function canDownloadAdminReceipt(row) {
  return Boolean(
    row &&
    row.payment_mode === "DEMO" &&
    row.payment_status === "RECORDED" &&
    row.reference &&
    ["PAID", "COMPLETED"].includes(row.booking_status) &&
    row.amount != null &&
    row.amount !== "" &&
    Number.isFinite(Number(row.amount)) &&
    Number(row.amount) >= 0
  );
}

function pdfText(value) {
  return String(value ?? "-")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "?");
}

export function downloadAdminReceipt(row) {
  if (!canDownloadAdminReceipt(row)) {
    throw new Error("A recorded demo payment is required.");
  }

  const bookingId =
    row.booking_reference ||
    "ON-" + String(row.id).padStart(5, "0");

  const orderId =
    row.order_reference ||
    (row.order_id != null
      ? "ORD-" + String(row.order_id).padStart(5, "0")
      : null);

  const paidAt = new Date(row.paid_at);

  const paidDate =
    !row.paid_at || Number.isNaN(paidAt.getTime())
      ? "-"
      : new Intl.DateTimeFormat("en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Asia/Kolkata",
        }).format(paidAt) + " IST";

  const pdf = new jsPDF({
    unit: "mm",
    format: "a4",
  });

  // Header
  pdf.setFillColor(5, 80, 65);
  pdf.rect(0, 0, 210, 38, "F");

  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(26);
  pdf.text("ontract.", 18, 16);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(12);
  pdf.text("HOME SERVICES | DEMO PAYMENT RECEIPT", 18, 28);

  // Receipt title
  pdf.setTextColor(24, 52, 46);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(20);
  pdf.text("Payment receipt - Admin copy", 18, 53);

  let y = 67;

  const detail = (label, value) => {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.setTextColor(90, 111, 105);
    pdf.text(label, 18, y);

    pdf.setTextColor(24, 52, 46);
    pdf.setFontSize(11);

    const lines = pdf.splitTextToSize(
      pdfText(value),
      108
    );

    pdf.text(lines, 78, y);

    y += Math.max(12, lines.length * 5 + 6);

    pdf.setDrawColor(224, 232, 229);
    pdf.line(18, y - 4, 192, y - 4);
  };

  // Receipt details
  detail("Booking ID", bookingId);

  if (orderId) {
    detail("Order ID", orderId);
  }

  detail("Customer", row.customer_name);
  detail("Service", row.service_name);
  detail("Transaction reference", row.reference);
  detail("Payment date", paidDate);
  detail("Payment mode", "Demo payment");
  detail("Payment status", "Recorded (DEMO)");

  // Total amount
  pdf.setFillColor(232, 244, 238);
  pdf.roundedRect(18, y + 2, 174, 24, 3, 3, "F");

  pdf.setTextColor(5, 80, 65);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12);
  pdf.text("Total demo payment", 24, y + 16);

  pdf.setFontSize(20);
  pdf.text(
    "INR " + Number(row.amount).toFixed(2),
    185,
    y + 17,
    { align: "right" }
  );

  // Footer
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.setTextColor(90, 111, 105);

  pdf.text(
    "Test receipt only. No real money was transferred.",
    18,
    y + 38
  );

  pdf.text(
    "Not a tax invoice or proof of a real payment.",
    18,
    y + 44
  );

  pdf.save(bookingId + "-demo-receipt-admin.pdf");
}