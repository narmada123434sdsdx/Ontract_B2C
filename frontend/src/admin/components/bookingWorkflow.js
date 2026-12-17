export const stages = [
    ["PENDING", "Requested", "Admin"],
    ["CONFIRMED", "Confirmed", "Admin"],
    ["ASSIGNED", "Assigned", "Contractor"],
    ["IN_PROGRESS", "In progress", "Contractor"],
    ["SERVICE_COMPLETED", "Service complete", "Customer"],
    ["PAID", "Payment received", "Customer / Admin"],
    ["COMPLETED", "Closed", "—"],
];

export const hasRating = booking => Number(booking.rating) >= 1 && Number(booking.rating) <= 5;

export function bookingState(booking) {
    const states = {
        PENDING: ["Pending confirmation", "Admin", "Confirm this booking"],
        CONFIRMED: ["Assignment required", "Admin", "Assign a matching contractor"],
        ASSIGNED: ["Awaiting acceptance", "Contractor", "Contractor needs to accept the job"],
        IN_PROGRESS: ["In progress", "Contractor", "Contractor needs to complete the service"],
        SERVICE_COMPLETED: ["Awaiting payment", "Customer", "Customer needs to record a demo payment"],
        PAID: hasRating(booking)
            ? ["Ready for settlement", "Admin", "Record demo settlement and close"]
            : ["Awaiting rating", "Customer", "Customer needs to submit a rating"],
        COMPLETED: ["Completed", "—", "Booking closed"],
        CANCELLED: ["Cancelled", "—", "No further action"],
    };
    const [label, owner, next] = states[booking.status] || ["Unknown status", "—", "Refresh booking details"];
    return { label, owner, next };
}

export function matchesBookingFilter(booking, filter) {
    if (filter === "ALL") return true;
    if (filter === "READY_TO_SETTLE") return booking.status === "PAID" && hasRating(booking);
    if (filter === "AWAITING_RATING") return booking.status === "PAID" && !hasRating(booking);
    return booking.status === filter;
}

export const bookingFilters = [
    ["ALL", "All bookings"], ["PENDING", "Confirm requests"], ["CONFIRMED", "Assign contractors"],
    ["ASSIGNED", "Awaiting acceptance"], ["IN_PROGRESS", "In progress"], ["SERVICE_COMPLETED", "Awaiting payment"],
    ["AWAITING_RATING", "Awaiting rating"], ["READY_TO_SETTLE", "Ready for settlement"],
    ["PAID", "All paid / unsettled"], ["COMPLETED", "Completed"], ["CANCELLED", "Cancelled"],
];

export function matchingContractors(booking, contractors) {
    return contractors.filter(contractor => contractor.active === true
        && booking.category_id != null && String(contractor.category_id) === String(booking.category_id));
}