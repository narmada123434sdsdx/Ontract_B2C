
import logging

from django.db import IntegrityError

from rest_framework import status

from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
    parser_classes,
)

from rest_framework.parsers import (
    JSONParser,
    MultiPartParser,
    FormParser,
)

from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from ..serializers import (
    HomepageBannerSerializer,
    AdminHomepageBannerSerializer,
)

from ..services import homepage_service

from .request_helpers import IsMarketplaceAdmin


logger = logging.getLogger(__name__)


# =========================================================
# CUSTOMER: GET PUBLISHED HOMEPAGE BANNERS
# =========================================================

@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def customer_homepage_banners(request):

    banners = homepage_service.list_active_banners()

    serializer = HomepageBannerSerializer(
        banners,
        many=True,
        context={"request": request},
    )

    return Response(serializer.data)


# =========================================================
# ADMIN: LIST AND CREATE HOMEPAGE BANNERS
# =========================================================

@api_view(["GET", "POST"])
@permission_classes([IsMarketplaceAdmin])
@parser_classes([
    JSONParser,
    MultiPartParser,
    FormParser,
])
def admin_homepage_banners(request):

    if request.method == "GET":

        banners = homepage_service.list_admin_banners()

        serializer = AdminHomepageBannerSerializer(
            banners,
            many=True,
            context={"request": request},
        )

        return Response(serializer.data)

    serializer = AdminHomepageBannerSerializer(
        data=request.data,
        context={"request": request},
    )

    serializer.is_valid(
        raise_exception=True
    )

    try:

        banner = serializer.save()

    except IntegrityError:

        logger.exception(
            "Homepage banner creation conflict."
        )

        return Response(
            {
                "detail": (
                    "The banner could not be saved "
                    "because of a database conflict."
                )
            },
            status=status.HTTP_409_CONFLICT,
        )

    logger.info(
        "Admin created homepage banner: "
        "admin_id=%s, banner_id=%s",
        request.user.pk,
        banner.pk,
    )

    return Response(
        serializer.data,
        status=status.HTTP_201_CREATED,
    )


# =========================================================
# ADMIN: GET OR UPDATE A HOMEPAGE BANNER
# =========================================================

@api_view(["GET", "POST", "PATCH"])
@permission_classes([IsMarketplaceAdmin])
@parser_classes([
    JSONParser,
    MultiPartParser,
    FormParser,
])
def admin_homepage_banner_detail(request, pk):

    banner = homepage_service.get_banner(pk)

    if request.method == "GET":

        serializer = AdminHomepageBannerSerializer(
            banner,
            context={"request": request},
        )

        return Response(serializer.data)

    serializer = AdminHomepageBannerSerializer(
        banner,
        data=request.data,
        partial=True,
        context={"request": request},
    )

    serializer.is_valid(
        raise_exception=True
    )

    try:

        updated_banner = serializer.save()

    except IntegrityError:

        logger.exception(
            "Homepage banner update conflict: "
            "banner_id=%s",
            pk,
        )

        return Response(
            {
                "detail": (
                    "The banner could not be updated "
                    "because of a database conflict."
                )
            },
            status=status.HTTP_409_CONFLICT,
        )

    logger.info(
        "Admin updated homepage banner: "
        "admin_id=%s, banner_id=%s",
        request.user.pk,
        updated_banner.pk,
    )

    return Response(
        serializer.data,
        status=status.HTTP_200_OK,
    )
