# Razorpay Route contractor settlement

Customer checkout continues to collect the full booking amount through Razorpay Checkout. When an admin submits a contractor batch, Ontract creates one Route transfer from each eligible captured payment to the contractor's Razorpay linked account. The remainder of each payment stays with the platform as its commission.

## Required Razorpay setup

1. Enable Razorpay Route for the merchant account. Contractors submit beneficiary name, bank account number and IFSC in **Profile & bank details**. Ontract sends these values directly to Razorpay's Route composite linked-account API and does not persist the full account number.
2. Admin reviews the masked account suffix and IFSC in Admin Finance and approves or rejects the setup. Admin approval alone does not activate payout; Razorpay must also verify and activate the linked account through its Route webhook.
3. Configure the existing Razorpay webhook URL `/api/payments/webhooks/razorpay/` with `payment.captured`, `transfer.processed`, and `transfer.failed`. The existing webhook secret is used to verify all events.
4. Apply database migrations `0019_razorpay_route_settlements` and `0020_contractor_route_approval`, then use the same test credentials for test payments and Route transfers. Razorpay's current composite API supports bank account settlement details in test mode.

## Finance behavior

- The contractor portal lists customer-paid earnings, unpaid completed work, pending transfers, transfers processing, and transfers cleared. It shows each transfer reference and status.
- Bank setup controls payouts only. Contractors can keep working and see Jobs and Finance while bank setup is pending. A personal profile edit pauses new assignments and work actions until an admin approves the profile change.
- Admin Finance's “Transfer contractor pending dues” submits every eligible booking for that contractor as one admin batch. Razorpay still processes each booking transfer independently, so a batch can partly succeed.
- Eligibility requires a captured Razorpay payment, customer-paid booking, consistent commission split, activated linked account, and no unresolved complaint.
- A transfer is shown as cleared only after Razorpay returns `processed` or sends `transfer.processed`. A failure remains visible for review. A gateway timeout is marked `REVIEW` and must be reconciled before retry, because the gateway may have accepted the transfer even if the response was lost.
- Test mode transfers exercise the real Route API in Razorpay's sandbox; they do not transfer real funds. The linked account must exist in that same sandbox account.

Razorpay docs: [Create transfers from payments](https://razorpay.com/docs/api/payments/route/create-transfers-payments) · [Route webhook events](https://razorpay.com/docs/webhooks/route).
