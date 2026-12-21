const CHECKOUT_URL =
  "https://checkout.razorpay.com/v1/checkout.js";

const SDK_LOAD_TIMEOUT = 15000;

let sdkPromise = null;

// =========================================================
// LOAD RAZORPAY CHECKOUT SDK
// =========================================================

export function loadRazorpayCheckout() {
  if (typeof window.Razorpay === "function") {
    return Promise.resolve(window.Razorpay);
  }

  if (sdkPromise) {
    return sdkPromise;
  }

  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");

    script.src = CHECKOUT_URL;
    script.async = true;

    let timer;

    function cleanup() {
      clearTimeout(timer);

      script.onload = null;
      script.onerror = null;
    }

    function fail(message) {
      cleanup();

      script.remove();

      reject(new Error(message));
    }

    script.onload = () => {
      if (typeof window.Razorpay !== "function") {
        fail("Payment checkout could not be initialized.");
        return;
      }

      cleanup();

      resolve(window.Razorpay);
    };

    script.onerror = () => {
      fail(
        "Unable to load payment checkout. Check your internet connection.",
      );
    };

    timer = setTimeout(() => {
      fail("Payment checkout loading timed out.");
    }, SDK_LOAD_TIMEOUT);

    document.head.appendChild(script);
  }).catch((error) => {
    sdkPromise = null;

    throw error;
  });

  return sdkPromise;
}

// =========================================================
// VALIDATE SERVER PAYMENT ORDER
// =========================================================

function validatePaymentOrder(order) {
  if (!order || typeof order !== "object") {
    throw new Error("Invalid payment order.");
  }

  if (
    typeof order.gateway_order_id !== "string" ||
    !/^order_[A-Za-z0-9]+$/.test(order.gateway_order_id)
  ) {
    throw new Error("Invalid gateway order reference.");
  }

  if (
    !Number.isSafeInteger(order.amount) ||
    order.amount <= 0
  ) {
    throw new Error("Invalid payment amount.");
  }

  if (order.currency !== "INR") {
    throw new Error("Unsupported payment currency.");
  }

  if (!["test", "live"].includes(order.gateway_mode)) {
    throw new Error("Invalid payment environment.");
  }

  const expectedPrefix =
    order.gateway_mode === "test"
      ? "rzp_test_"
      : "rzp_live_";

  if (
    typeof order.key_id !== "string" ||
    !order.key_id.startsWith(expectedPrefix)
  ) {
    throw new Error("Invalid payment gateway configuration.");
  }
}

// =========================================================
// OPEN RAZORPAY CHECKOUT
// =========================================================

export async function openRazorpayCheckout({
  order,
  booking,
  customer,
  onFailure,
}) {
  validatePaymentOrder(order);

  if (String(order.booking_id) !== String(booking.id)) {
    throw new Error("Payment order does not match the booking.");
  }

  const Razorpay = await loadRazorpayCheckout();

  return new Promise((resolve, reject) => {
    let finished = false;

    function finish(result) {
      if (finished) return;

      finished = true;

      resolve(result);
    }

    const options = {
      key: order.key_id,

      amount: order.amount,

      currency: order.currency,

      order_id: order.gateway_order_id,

      name: "Ontract",

      description: String(
        booking.service_name || "Home service payment",
      ).slice(0, 120),

      prefill: {
        name: customer?.name || "",
        contact: booking.phone || "",
      },

      theme: {
        color: "#055041",
      },

      retry: {
        enabled: true,
      },

      handler: (response) => {
        finish({
          status: "submitted",
          payment: response,
        });
      },

      modal: {
        confirm_close: true,

        ondismiss: () => {
          finish({
            status: "dismissed",
          });
        },
      },
    };

    try {
      const checkout = new Razorpay(options);

      checkout.on("payment.failed", () => {
        if (finished) return;

        onFailure?.(
          "Payment attempt failed. You can retry inside checkout.",
        );
      });

      checkout.open();
    } catch (error) {
      if (finished) return;

      finished = true;

      reject(error);
    }
  });
}