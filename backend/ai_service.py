import base64
import json
import os
import re
from typing import Any, Dict, List, Optional, Tuple

import httpx

GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.0-flash")
REQUEST_TIMEOUT_SECONDS = float(os.environ.get("GEMINI_TIMEOUT_SECONDS", "25"))

ALLOWED_LAYING_METHODS = [
    "Normal Trenching",
    "Trenchless-HDD",
    "GI Pipe",
    "RCC Pipe",
    "HDPE Pipe",
    "Cable Trough",
    "Cable Tray",
    "Along Bridge",
    "Culvert crossing",
    "Road crossing",
    "Track crossing",
    "Rail crossing",
]

ALLOWED_CABLE_TYPES = [
    "Signalling",
    "Power",
    "Telecom",
    "Optical Fibre",
    "Axle Counter",
    "Block",
]

SKETCH_VALIDATION_PROMPT = (
    "You are a strict image classifier for a railway engineering app. "
    "Is this a hand-drawn technical sketch, layout or route diagram? "
    "Reject selfies, faces, people, animals, food, scenery, random objects, "
    "screenshots of apps, blank paper, memes, and unrelated photos. "
    "Return JSON: {is_technical_sketch: bool, confidence: 0-1, reason: string}"
)

EXTRACTION_SYSTEM_PROMPT = (
    "You are an expert Indian Railways S&T (Signalling & Telecom) specification extractor. "
    "Your ONLY job is to extract structured data from the input (hand sketch image, typed text, or voice transcript). "
    "You do NOT draw anything. "
    "CRITICAL RULE: Extract ONLY what is visible or stated. If a value is not present, return null. "
    "Never guess or invent values. Never assume L1, L12, 500m, 6 cables, 12 core, or any station/engineer name "
    "unless explicitly visible or stated. "
    "Return JSON matching the exact schema, including per-field confidence scores between 0 and 1."
)

SKETCH_VALIDATION_SCHEMA: Dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "is_technical_sketch": {"type": "BOOLEAN"},
        "confidence": {"type": "NUMBER"},
        "reason": {"type": "STRING"},
    },
    "required": ["is_technical_sketch", "confidence", "reason"],
}

DIAGRAM_SPEC_SCHEMA: Dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "points": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "id": {"type": "STRING"},
                    "label": {"type": "STRING"},
                    "kind": {"type": "STRING", "nullable": True},
                    "confidence": {"type": "NUMBER"},
                },
                "required": ["id", "label", "confidence"],
            },
        },
        "connections": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "from": {"type": "STRING"},
                    "to": {"type": "STRING"},
                    "confidence": {"type": "NUMBER"},
                },
                "required": ["from", "to", "confidence"],
            },
        },
        "segments": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "length_m": {"type": "NUMBER", "nullable": True},
                    "trenching_type": {"type": "STRING", "nullable": True, "enum": ALLOWED_LAYING_METHODS},
                    "depth_m": {"type": "NUMBER", "nullable": True},
                    "notes": {"type": "STRING", "nullable": True},
                    "confidence": {"type": "NUMBER"},
                },
                "required": ["confidence"],
            },
        },
        "total_distance_m": {"type": "NUMBER", "nullable": True},
        "cables": {
            "type": "ARRAY",
            "items": {
                "type": "OBJECT",
                "properties": {
                    "cable_type": {"type": "STRING", "nullable": True, "enum": ALLOWED_CABLE_TYPES},
                    "count": {"type": "INTEGER", "nullable": True},
                    "core_count": {"type": "INTEGER", "nullable": True},
                    "conductor_size": {"type": "STRING", "nullable": True},
                    "confidence": {"type": "NUMBER"},
                },
                "required": ["confidence"],
            },
        },
        "labels_notes": {"type": "ARRAY", "items": {"type": "STRING"}},
        "station_section": {"type": "STRING", "nullable": True},
        "work_name": {"type": "STRING", "nullable": True},
        "railway_zone": {"type": "STRING", "nullable": True},
        "division": {"type": "STRING", "nullable": True},
        "field_confidence": {
            "type": "OBJECT",
            "properties": {
                "points": {"type": "NUMBER"},
                "connections": {"type": "NUMBER"},
                "segments": {"type": "NUMBER"},
                "total_distance_m": {"type": "NUMBER"},
                "cables": {"type": "NUMBER"},
            },
            "required": ["points", "connections", "segments", "total_distance_m", "cables"],
        },
    },
    "required": ["points", "connections", "segments", "cables", "labels_notes", "field_confidence"],
}


def get_gemini_api_key() -> str:
    return os.environ.get("GEMINI_API_KEY", "").strip()


def is_ai_configured() -> bool:
    return bool(get_gemini_api_key())


def parse_data_url(data_url: str) -> Tuple[str, str]:
    match = re.match(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$", data_url or "", re.DOTALL)
    if not match:
        raise ValueError("Invalid image data URL. Upload a valid JPG, PNG, or WebP image.")
    mime_type = match.group(1)
    b64_data = match.group(2).strip()
    # Validate base64 decodes cleanly
    base64.b64decode(b64_data, validate=False)
    return mime_type, b64_data


async def _call_gemini_structured(
    parts: List[Dict[str, Any]],
    schema: Dict[str, Any],
) -> Dict[str, Any]:
    api_key = get_gemini_api_key()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured on the backend server.")

    endpoint = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
    payload = {
        "contents": [{"parts": parts}],
        "generationConfig": {
            "temperature": 0.0,
            "responseMimeType": "application/json",
            "responseSchema": schema,
        },
    }

    last_error: Optional[Exception] = None
    # Try once, retry once on transient failure / timeout / invalid JSON
    for _attempt in range(2):
        try:
            async with httpx.AsyncClient(timeout=REQUEST_TIMEOUT_SECONDS) as client:
                resp = await client.post(
                    endpoint,
                    params={"key": api_key},
                    json=payload,
                )
            if resp.status_code != 200:
                last_error = RuntimeError(f"Gemini API returned HTTP {resp.status_code}.")
                continue

            body = resp.json()
            text = (
                body.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
            )
            if not text:
                last_error = ValueError("Gemini API returned an empty response.")
                continue

            cleaned = re.sub(r"^```json\s*|\s*```$", "", str(text).strip(), flags=re.IGNORECASE)
            return json.loads(cleaned)
        except (httpx.TimeoutException, httpx.NetworkError, json.JSONDecodeError, ValueError) as exc:
            last_error = exc
            continue

    raise RuntimeError(f"AI service failed after retry: {last_error}")


async def validate_sketch(image_data_url: str) -> Dict[str, Any]:
    mime_type, b64_data = parse_data_url(image_data_url)
    result = await _call_gemini_structured(
        parts=[
            {"text": SKETCH_VALIDATION_PROMPT},
            {"inline_data": {"mime_type": mime_type, "data": b64_data}},
        ],
        schema=SKETCH_VALIDATION_SCHEMA,
    )
    if not isinstance(result.get("is_technical_sketch"), bool) or not isinstance(
        result.get("confidence"), (int, float)
    ):
        raise ValueError("Model returned invalid sketch validation JSON.")
    return {
        "is_technical_sketch": result["is_technical_sketch"],
        "confidence": max(0.0, min(1.0, float(result["confidence"]))),
        "reason": str(result.get("reason", "")).strip(),
    }


async def extract_spec(
    source_type: str,
    raw_input: str = "",
    image_data_url: Optional[str] = None,
) -> Dict[str, Any]:
    if source_type == "sketch":
        if not image_data_url:
            raise ValueError("image_data_url is required when source_type is 'sketch'.")
        mime_type, b64_data = parse_data_url(image_data_url)
        parts: List[Dict[str, Any]] = [
            {
                "text": (
                    f"{EXTRACTION_SYSTEM_PROMPT}\n\n"
                    "Extract the railway cable route diagram specification from this hand-drawn sketch image."
                )
            },
            {"inline_data": {"mime_type": mime_type, "data": b64_data}},
        ]
    else:
        text = (raw_input or "").strip()
        if not text:
            raise ValueError("raw_input text is required for typed or voice extraction.")
        parts = [
            {
                "text": (
                    f"{EXTRACTION_SYSTEM_PROMPT}\n\n"
                    f"Input type: {source_type}\n"
                    f'Input text:\n"""{text}"""'
                )
            }
        ]

    return await _call_gemini_structured(parts=parts, schema=DIAGRAM_SPEC_SCHEMA)
