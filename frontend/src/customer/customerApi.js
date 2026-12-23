import apiClient from "../shared/apiClient";

export default function api(path, data) {
  return apiClient(path, data);
}

// Create or safely reuse a Razorpay order.
export function createPaymentOrder(
  bookingId,
  idempotencyKey,
) {
  return api(
    `bookings/${bookingId}/payment/order/`,
    {
      idempotency_key: idempotencyKey,
    },
  );
}

// Verify the Razorpay checkout response.
export function verifyPayment(bookingId, payment) {
  return api(
    `bookings/${bookingId}/payment/verify/`,
    {
      gateway_order_id: payment.razorpay_order_id,
      gateway_payment_id: payment.razorpay_payment_id,
      signature: payment.razorpay_signature,
    },
  );
}

// Check actual gateway status and recover payment.
export function checkPaymentStatus(bookingId) {
  return api(
    `bookings/${bookingId}/payment/status/`,
    {},
  );
}

// Retrieve the latest customer bookings.
export function fetchCustomerBookings() {
  return api("bookings/");
}