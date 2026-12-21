import { useCallback, useRef, useState } from "react";

import {
  createPaymentOrder,
  verifyPayment,
  fetchCustomerBookings,
} from "../customerApi";

import {
  loadRazorpayCheckout,
  openRazorpayCheckout,
} from "../services/razorpayCheckout";

// =========================================================
// PAYMENT REQUEST STORAGE
// =========================================================

const STORAGE_PREFIX = "ontract-payment-request-v1";

function storageKey(customerId, bookingId) {
  return `${STORAGE_PREFIX}:${customerId}:${bookingId}`;
}

function getIdempotencyKey(customerId, bookingId) {
  const key = storageKey(customerId, bookingId);

  let existing = null;

  try {
    existing = sessionStorage.getItem(key);
  } catch {
    // Session storage may be unavailable.
  }

  if (
    existing &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      existing,
    )
  ) {
    return existing;
  }

  if (!window.crypto?.randomUUID) {
    throw new Error(
      "Secure payment requires HTTPS or localhost.",
    );
  }

  const requestId = window.crypto.randomUUID();

  try {
    sessionStorage.setItem(key, requestId);
  } catch {
    // Backend active-order protection remains available.
  }

  return requestId;
}

function clearIdempotencyKey(customerId, bookingId) {
  try {
    sessionStorage.removeItem(
      storageKey(customerId, bookingId),
    );
  } catch {
    // Storage cleanup must not affect payment success.
  }
}

// =========================================================
// CHECK SERVER-CONFIRMED PAYMENT STATUS
// =========================================================

function isRecordedPayment(booking) {
  return (
    ["PAID", "COMPLETED"].includes(booking?.status) &&
    ["PAID", "TEST_PAID"].includes(booking?.payment_status) &&
    booking?.receipt?.mode === "RAZORPAY"
  );
}

// =========================================================
// REACT PAYMENT HOOK
// =========================================================

export default function useRazorpayPayment({
  user,
  setBookings,
  setError,
  setNotice,
}) {
  const paymentLock = useRef(false);

  const sessionRef = useRef(user);

  sessionRef.current = user;

  const [paymentState, setPaymentState] = useState({
    bookingId: null,
    status: "idle",
    message: "",
  });

  const payBooking = useCallback(
    async (booking) => {
      if (paymentLock.current) return;

      if (!user?.id) {
        setError("Please sign in before making a payment.");
        return;
      }

      if (booking.status !== "SERVICE_COMPLETED") {
        setError("This booking is not eligible for payment.");
        return;
      }

      const customerId = user.id;

      const bookingId = booking.id;

      let checkoutSubmitted = false;

      function sameCustomer() {
        return (
          sessionRef.current?.id === customerId &&
          sessionRef.current?.sessionId === user.sessionId
        );
      }

      function updateState(status, message = "") {
        if (!sameCustomer()) return;

        setPaymentState({
          bookingId,
          status,
          message,
        });
      }

      async function refreshPaymentStatus() {
        if (!sameCustomer()) return null;

        const bookings = await fetchCustomerBookings();

        if (!sameCustomer()) return null;

        if (!Array.isArray(bookings)) {
          throw new Error("Invalid booking history response.");
        }

        setBookings(bookings);

        return (
          bookings.find(
            (item) => item.id === bookingId,
          ) || null
        );
      }

      function completePayment(recordedBooking) {
        clearIdempotencyKey(customerId, bookingId);

        updateState("success", "Payment verified successfully.");

        if (sameCustomer()) {
          setNotice(
            recordedBooking.payment_status === "TEST_PAID"
              ? "Test payment verified successfully. No real money was charged."
              : "Payment verified successfully.",
          );
        }
      }

      paymentLock.current = true;

      setError("");
      setNotice("");

      updateState(
        "creating",
        "Preparing secure payment...",
      );

      try {
        // Load checkout before reserving a gateway order.

        await loadRazorpayCheckout();

        if (!sameCustomer()) return;

        const idempotencyKey = getIdempotencyKey(
          customerId,
          bookingId,
        );

        const order = await createPaymentOrder(
          bookingId,
          idempotencyKey,
        );

        if (!sameCustomer()) return;

        updateState(
          "checkout",
          "Complete your payment in the secure checkout.",
        );

        const result = await openRazorpayCheckout({
          order,
          booking,
          customer: user,

          onFailure: (message) => {
            updateState("checkout", message);
          },
        });

        if (!sameCustomer()) return;

        if (result.status === "dismissed") {
          const latestBooking =
            await refreshPaymentStatus();

          if (isRecordedPayment(latestBooking)) {
            completePayment(latestBooking);
          } else {
            updateState(
              "pending",
              "Checkout closed. Refresh your payment status before trying again.",
            );
          }

          return;
        }

        checkoutSubmitted = true;

        updateState(
          "verifying",
          "Verifying payment with the server...",
        );

        const verifiedBooking = await verifyPayment(
          bookingId,
          result.payment,
        );

        if (!sameCustomer()) return;

        if (!isRecordedPayment(verifiedBooking)) {
          throw new Error(
            "Payment confirmation is still pending.",
          );
        }

        completePayment(verifiedBooking);

        try {
          await refreshPaymentStatus();
        } catch {
          if (sameCustomer()) {
            setNotice(
              "Payment verified. Refresh My bookings to view the updated receipt.",
            );
          }
        }
      } catch (error) {
        if (!sameCustomer()) return;

        // The webhook may already have recorded the payment.

        let latestBooking = null;

        try {
          latestBooking = await refreshPaymentStatus();
        } catch {
          // Preserve the original payment outcome.
        }

        if (!sameCustomer()) return;

        if (isRecordedPayment(latestBooking)) {
          completePayment(latestBooking);
          return;
        }

        if (checkoutSubmitted || error.status === 409) {
          updateState(
            "pending",
            "Payment confirmation is pending. Do not pay again until the payment status is confirmed.",
          );

          setNotice(
            "Refresh your bookings to check the latest payment status.",
          );
        } else {
          updateState(
            "error",
            error.message || "Unable to start payment.",
          );

          setError(
            error.message || "Unable to start payment.",
          );
        }
      } finally {
        paymentLock.current = false;
      }
    },
    [user, setBookings, setError, setNotice],
  );

  const paymentBusy = [
    "creating",
    "checkout",
    "verifying",
  ].includes(paymentState.status);

  return {
    payBooking,
    paymentState,
    paymentBusy,
  };
}