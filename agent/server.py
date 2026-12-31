from __future__ import annotations

import os
import uuid
from aiohttp import web
from dotenv import load_dotenv
from livekit import api

load_dotenv()

DEFAULT_ROOM = os.getenv("LIVEKIT_ROOM_NAME", "requies-demo")
MAX_IDENTIFIER_LENGTH = 128


def _require_livekit_credentials() -> tuple[str, str, str]:
    url = os.getenv("LIVEKIT_URL", "").strip()
    api_key = os.getenv("LIVEKIT_API_KEY", "").strip()
    api_secret = os.getenv("LIVEKIT_API_SECRET", "").strip()
    if not url or not api_key or not api_secret:
        raise RuntimeError(
            "LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET must all be set."
        )
    return url, api_key, api_secret


async def health_handler(_request: web.Request) -> web.Response:
    return web.json_response({"status": "ok", "service": "requies-token-server"})


async def token_handler(request: web.Request) -> web.Response:
    try:
        url, api_key, api_secret = _require_livekit_credentials()
    except RuntimeError as exc:
        return web.json_response({"error": str(exc)}, status=500)

    try:
        body = await request.json() if request.can_read_body else {}
    except Exception:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    if not isinstance(body, dict):
        return web.json_response({"error": "Expected JSON object"}, status=400)

    raw_room = body.get("room")
    if raw_room is None or raw_room == "":
        room_name = DEFAULT_ROOM
    else:
        if not isinstance(raw_room, str):
            return web.json_response({"error": "room must be a string"}, status=400)
        room_name = raw_room.strip()
        if not room_name:
            return web.json_response({"error": "room must not be blank"}, status=400)
        if len(room_name) > MAX_IDENTIFIER_LENGTH:
            return web.json_response(
                {"error": f"room exceeds maximum length of {MAX_IDENTIFIER_LENGTH}"},
                status=400,
            )

    raw_identity = body.get("identity")
    if raw_identity is None or raw_identity == "":
        identity = f"guest-{uuid.uuid4().hex[:8]}"
    else:
        if not isinstance(raw_identity, str):
            return web.json_response({"error": "identity must be a string"}, status=400)
        trimmed_identity = raw_identity.strip()
        if not trimmed_identity:
            return web.json_response({"error": "identity must not be blank"}, status=400)
        if len(trimmed_identity) > MAX_IDENTIFIER_LENGTH:
            return web.json_response(
                {"error": f"identity exceeds maximum length of {MAX_IDENTIFIER_LENGTH}"},
                status=400,
            )
        identity = trimmed_identity

    grant = api.VideoGrants(
        room_join=True,
        room=room_name,
        can_publish=True,
        can_subscribe=True,
        can_publish_data=True,
    )
    token = (
        api.AccessToken(api_key, api_secret)
        .with_identity(identity)
        .with_name(identity)
        .with_grants(grant)
        .to_jwt()
    )

    return web.json_response(
        {
            "url": url,
            "room": room_name,
            "token": token,
        }
    )


def create_app() -> web.Application:
    app = web.Application()
    app.router.add_get("/health", health_handler)
    app.router.add_post("/token", token_handler)
    return app


if __name__ == "__main__":
    host = os.getenv("TOKEN_SERVER_HOST", "127.0.0.1")
    port = int(os.getenv("TOKEN_SERVER_PORT", "8080"))
    web.run_app(create_app(), host=host, port=port)
