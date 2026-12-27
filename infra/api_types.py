"""Generate request types and operation mappings from the live FastAPI schema."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def ts(schema):
    if "$ref" in schema:
        return schema["$ref"].split("/")[-1]
    if "enum" in schema:
        return " | ".join(json.dumps(v) for v in schema["enum"])
    if "const" in schema:
        return json.dumps(schema["const"])
    if "anyOf" in schema:
        return " | ".join(ts(v) for v in schema["anyOf"])
    kind = schema.get("type")
    if kind == "array":
        return "Array<" + ts(schema["items"]) + ">"
    if kind == "object":
        return (
            "{ "
            + " ".join(
                json.dumps(k) + (":" if k in schema.get("required", []) else "?:") + " " + ts(v) + ";"
                for k, v in schema.get("properties", {}).items()
            )
            + " }"
        )
    return {
        "integer": "number",
        "number": "number",
        "string": "string",
        "boolean": "boolean",
        "null": "null",
    }.get(kind, "unknown")


def generate(spec):
    lines = ["// Generated from FastAPI OpenAPI. Regenerate with make contracts."]
    for name, schema in spec["components"]["schemas"].items():
        lines.append("export type " + name + " = " + ts(schema) + ";")
    lines.append("export interface OperationInputs {")
    for path, route in spec["paths"].items():
        for method, operation in route.items():
            req = operation.get("requestBody", {}).get("content", {}).get("application/json", {}).get("schema")
            if req:
                lines.append("  " + json.dumps(method.upper() + " " + path) + ": " + ts(req) + ";")
    lines.append("}")
    (ROOT / "apps/web/lib/api.generated.ts").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    generate(json.loads((ROOT / "docs/openapi.json").read_text()))
