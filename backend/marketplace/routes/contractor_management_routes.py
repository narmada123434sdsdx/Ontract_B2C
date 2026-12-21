"""Admin-only contractor management. Existing booking/finance routes remain unchanged."""

from django.core.exceptions import ValidationError
from django.db import IntegrityError
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from ..request_serializers import ContractorCreateSerializer, ContractorEditSerializer, ContractorStatusSerializer
from ..services import contractor_management_service as management
from ..exceptions import RecordNotFound, WorkflowError
from .request_helpers import IsMarketplaceAdmin, service_error_response


@api_view(["GET", "POST"])
@permission_classes([IsMarketplaceAdmin])
def contractor_management(request):
    if request.method == "GET":
        return Response(management.list_contractors())

    serializer = ContractorCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        result = management.create_contractor(serializer.validated_data, request.user)
    except ValidationError as error:
        return Response(
            error.message_dict if hasattr(error, "message_dict")
            else {"detail": " ".join(error.messages)},
            status=400,
        )
    except IntegrityError:
        return Response({"detail": "Email already registered or account could not be created."}, status=409)
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(result, status=201)


@api_view(["GET", "POST"])
@permission_classes([IsMarketplaceAdmin])
def contractor_management_detail(request, pk):
    if request.method == "GET":
        try:
            return Response(management.detail_record(pk))
        except RecordNotFound as error:
            return service_error_response(error)

    serializer = ContractorEditSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        result = management.edit_contractor(pk, serializer.validated_data)
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(result)


@api_view(["POST"])
@permission_classes([IsMarketplaceAdmin])
def contractor_management_status(request, pk):
    serializer = ContractorStatusSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        result = management.set_active(pk, serializer.validated_data["active"])
    except (RecordNotFound, WorkflowError) as error:
        return service_error_response(error)
    return Response(result)
