import apiClient from "../shared/apiClient";

export default function api(path, data) {
  return apiClient(path, data);
}

export function createPaymentOrder(bookingId, idempotencyKey) {
  return api(
    `bookings/${bookingId}/payment/order/`,
    {
      idempotency_key: idempotencyKey,
    },
  );
}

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

export function fetchCustomerBookings() {
  return api("bookings/");
}