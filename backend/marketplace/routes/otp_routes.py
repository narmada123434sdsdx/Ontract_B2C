import uuid

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_POST

from ..services.otp_service import (
    challenge_data,
    resend_challenge,
    verify_challenge,
)
from .request_helpers import body, complete_login


@require_POST
@csrf_protect
def otp_verify(request):
    data = body(request)
    challenge_id = data.get("challengeId")
    try:
        challenge_id = uuid.UUID(str(challenge_id))
    except (ValueError, TypeError, AttributeError):
        return JsonResponse(
            {"detail": "Invalid or expired verification code."},
            status=400,
        )

    try:
        challenge = verify_challenge(
            challenge_id,
            data.get("otp"),
        )
    except ValueError as error:
        if str(error) == "too_many_attempts":
            return JsonResponse(
                {"detail": "Too many invalid attempts. Request a new code."},
                status=429,
            )
        if str(error) == "invalid":
            return JsonResponse(
                {"detail": "Invalid verification code."},
                status=400,
            )
        if str(error) == "delivery_failed":
            return JsonResponse(
                {"detail": "The verification email was not delivered. Please request a new code."},
                status=503,
            )
        return JsonResponse(
            {"detail": "Invalid or expired verification code."},
            status=400,
        )

    return complete_login(request, challenge.user, challenge.portal)


@require_POST
@csrf_protect
def otp_resend(request):
    data = body(request)
    challenge_id = data.get("challengeId")
    try:
        challenge_id = uuid.UUID(str(challenge_id))
    except (ValueError, TypeError, AttributeError):
        return JsonResponse(
            {"detail": "Invalid or expired verification request."},
            status=400,
        )
    try:
        challenge = resend_challenge(challenge_id)
    except ValueError as error:
        if str(error) == "resend_cooldown":
            return JsonResponse(
                {"detail": "Please wait before requesting another code."},
                status=429,
                headers={"Retry-After": "60"},
            )
        return JsonResponse(
            {"detail": "Invalid or expired verification request."},
            status=400,
        )
    return JsonResponse(challenge_data(challenge), status=200)
