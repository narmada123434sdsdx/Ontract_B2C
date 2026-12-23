import {
  useCallback,
  useRef,
  useState,
} from "react";

import {
  createPaymentOrder,
  verifyPayment,
  fetchCustomerBookings,
  checkPaymentStatus,
} from "../customerApi";

import {
  loadRazorpayCheckout,
  openRazorpayCheckout,
} from "../services/razorpayCheckout";

// =========================================================
// PAYMENT REQUEST STORAGE
// =========================================================

const STORAGE_PREFIX = "ontract-payment-request-v1";

const BUSY_STATES = [
  "creating",
  "checkout",
  "verifying",
  "checking",
];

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
// SERVER-CONFIRMED PAYMENT
// =========================================================

function isRecordedPayment(booking) {
  return (
    ["PAID", "COMPLETED"].includes(booking?.status) &&
    ["PAID", "TEST_PAID"].includes(
      booking?.payment_status,
    ) &&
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

  const [paymentStates, setPaymentStates] = useState({});

  const customerId = user?.id;

  // Keep payment state isolated by customer and booking.
  const paymentState =
    paymentStates[customerId] || {};

  const paymentBusy = Object.values(
    paymentState,
  ).some((state) =>
    BUSY_STATES.includes(state.status),
  );

  // =======================================================
  // SESSION VALIDATION
  // =======================================================

  const sameCustomer = useCallback(() => {
    return (
      customerId != null &&
      sessionRef.current?.id === customerId &&
      sessionRef.current?.sessionId === user?.sessionId
    );
  }, [customerId, user?.sessionId]);

  // =======================================================
  // UPDATE PAYMENT STATE
  // =======================================================

  const updateState = useCallback(
    (bookingId, status, message = "") => {
      if (!sameCustomer()) return;

      setPaymentStates((previous) => ({
        ...previous,

        [customerId]: {
          ...previous[customerId],

          [bookingId]: {
            bookingId,
            status,
            message,
          },
        },
      }));
    },
    [customerId, sameCustomer],
  );

  // =======================================================
  // REFRESH CUSTOMER BOOKINGS
  // =======================================================

  const refreshPaymentStatus = useCallback(
    async (bookingId) => {
      if (!sameCustomer()) return null;

      const bookings = await fetchCustomerBookings();

      if (!sameCustomer()) return null;

      if (!Array.isArray(bookings)) {
        throw new Error(
          "Invalid booking response from server.",
        );
      }

      setBookings(bookings);

      return (
        bookings.find(
          (booking) => booking.id === bookingId,
        ) || null
      );
    },
    [sameCustomer, setBookings],
  );

  // =======================================================
  // SUCCESSFUL PAYMENT
  // =======================================================

  const completePayment = useCallback(
    (booking) => {
      if (!sameCustomer()) return;

      clearIdempotencyKey(
        customerId,
        booking.id,
      );

      updateState(
        booking.id,
        "success",
        "Payment verified successfully.",
      );

      setError("");

      setNotice(
        booking.payment_status === "TEST_PAID"
          ? "Test payment successful. No real money was charged."
          : "Payment completed successfully.",
      );
    },
    [
      customerId,
      sameCustomer,
      updateState,
      setError,
      setNotice,
    ],
  );

  // =======================================================
  // CHECK ACTUAL GATEWAY PAYMENT STATUS
  // =======================================================

  const recoverPayment = useCallback(
    async (booking) => {
      if (!sameCustomer()) return;

      const bookingId = booking.id;

      updateState(
        bookingId,
        "checking",
        "Checking payment status with Razorpay...",
      );

      const result = await checkPaymentStatus(
        bookingId,
      );

      if (!sameCustomer()) return;

      if (result?.booking_id !== bookingId) {
        throw new Error(
          "Invalid payment recovery response.",
        );
      }

      const latestBooking =
        await refreshPaymentStatus(bookingId);

      if (!sameCustomer()) return;

      // The backend may have recovered a captured payment.
      if (isRecordedPayment(latestBooking)) {
        completePayment(latestBooking);
        return;
      }

      // Only the backend can authorize a retry.
      if (
        result.status === "RETRY_ALLOWED" &&
        result.retry_allowed === true &&
        latestBooking?.status === "SERVICE_COMPLETED"
      ) {
        updateState(
          bookingId,
          "retry_allowed",
          "No completed payment found. You may retry safely using the existing order.",
        );

        setNotice("");
        setError("");

        return;
      }

      // Never permit another payment when the result
      // is processing, inconsistent or uncertain.
      updateState(
        bookingId,
        "pending",
        result.status === "PAID"
          ? "Payment recorded. Refresh your bookings to view the receipt."
          : result.message ||
              "Payment confirmation is pending. Please do not pay again.",
      );
    },
    [
      sameCustomer,
      updateState,
      refreshPaymentStatus,
      completePayment,
      setNotice,
      setError,
    ],
  );

  // =======================================================
  // MANUAL PAYMENT STATUS CHECK
  // =======================================================

  const recoverBookingPayment = useCallback(
    async (booking) => {
      if (
        paymentLock.current ||
        !sameCustomer() ||
        !booking?.id
      ) {
        return;
      }

      paymentLock.current = true;

      setError("");
      setNotice("");

      try {
        await recoverPayment(booking);
      } catch {
        updateState(
          booking.id,
          "pending",
          "Unable to confirm payment status. Please check again before paying.",
        );
      } finally {
        paymentLock.current = false;
      }
    },
    [
      sameCustomer,
      recoverPayment,
      updateState,
      setError,
      setNotice,
    ],
  );

  // =======================================================
  // CREATE ORDER AND OPEN CHECKOUT
  // =======================================================

  const payBooking = useCallback(
    async (booking) => {
      if (
        paymentLock.current ||
        !sameCustomer() ||
        !booking?.id ||
        booking.status !== "SERVICE_COMPLETED"
      ) {
        return;
      }

      const bookingId = booking.id;

      if (
        paymentState[bookingId]?.status === "pending"
      ) {
        return;
      }

      paymentLock.current = true;

      let orderRequested = false;

      setError("");
      setNotice("");

      updateState(
        bookingId,
        "creating",
        "Preparing secure payment...",
      );

      try {
        await loadRazorpayCheckout();

        if (!sameCustomer()) return;

        const idempotencyKey =
          getIdempotencyKey(
            customerId,
            bookingId,
          );

        orderRequested = true;

        const order = await createPaymentOrder(
          bookingId,
          idempotencyKey,
        );

        if (!sameCustomer()) return;

        updateState(
          bookingId,
          "checkout",
          "Complete your payment in the secure checkout.",
        );

        const result = await openRazorpayCheckout({
          order,
          booking,
          customer: user,

          onFailure: (message) => {
            updateState(
              bookingId,
              "checkout",
              message,
            );
          },
        });

        if (!sameCustomer()) return;

        // Checkout closed without a success callback.
        // Ask the backend whether retry is allowed.
        if (result.status === "dismissed") {
          await recoverPayment(booking);
          return;
        }

        if (result.status !== "submitted") {
          throw new Error(
            "Unexpected checkout response.",
          );
        }

        updateState(
          bookingId,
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
            "Payment confirmation is pending.",
          );
        }

        completePayment(verifiedBooking);

        try {
          await refreshPaymentStatus(bookingId);
        } catch {
          if (sameCustomer()) {
            setNotice(
              "Payment verified. Refresh My bookings to view the receipt.",
            );
          }
        }
      } catch (error) {
        if (!sameCustomer()) return;

        // An order request or checkout may have succeeded
        // even if the browser did not receive the response.
        if (orderRequested) {
          try {
            await recoverPayment(booking);
          } catch {
            updateState(
              bookingId,
              "pending",
              "Payment status is uncertain. Please check payment status before trying again.",
            );
          }

          return;
        }

        // Failure occurred before requesting an order.
        updateState(
          bookingId,
          "error",
          error.message ||
            "Unable to start payment.",
        );

        setError(
          error.message ||
            "Unable to start payment.",
        );
      } finally {
        paymentLock.current = false;
      }
    },
    [
      user,
      customerId,
      paymentState,
      sameCustomer,
      updateState,
      recoverPayment,
      completePayment,
      refreshPaymentStatus,
      setError,
      setNotice,
    ],
  );

  return {
    payBooking,
    recoverBookingPayment,
    paymentState,
    paymentBusy,
  };
}