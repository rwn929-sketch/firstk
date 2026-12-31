# -*- coding: utf-8 -*-
"""Tiny Draft 2020-12 JSON Schema subset validator (stdlib only).

The sandbox has no `jsonschema` package, so this covers exactly the keywords used by
kpop-live-hub/schema.json: $ref, oneOf, anyOf, allOf, type, const, enum, required,
properties, additionalProperties, items, minItems, uniqueItems, minProperties,
minLength, maxLength, pattern, format(date-time), minimum, maximum.
It is intentionally strict: unsupported validation keywords are reported as errors
so the schema file cannot silently rely on something this validator ignores.
"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Dict, List

KNOWN_KEYWORDS = {
    "$schema", "$id", "$defs", "$ref", "title", "description", "default", "examples",
    "oneOf", "anyOf", "allOf", "type", "const", "enum", "required", "properties",
    "additionalProperties", "items", "minItems", "maxItems", "uniqueItems",
    "minProperties", "maxProperties", "minLength", "maxLength", "pattern", "format",
    "minimum", "maximum",
}


def resolve_ref(root: Dict[str, Any], ref: str) -> Any:
    if not ref.startswith("#/"):
        raise ValueError("only local refs supported: %r" % ref)
    node: Any = root
    for raw in ref[2:].split("/"):
        part = raw.replace("~1", "/").replace("~0", "~")
        if not isinstance(node, dict) or part not in node:
            raise KeyError("unresolvable $ref: %r" % ref)
        node = node[part]
    return node


def _type_ok(value: Any, expected: str) -> bool:
    if expected == "object":
        return isinstance(value, dict)
    if expected == "array":
        return isinstance(value, list)
    if expected == "string":
        return isinstance(value, str)
    if expected == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if expected == "boolean":
        return isinstance(value, bool)
    if expected == "null":
        return value is None
    return False


def _check_datetime(value: str) -> bool:
    if not re.match(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$", value):
        return False
    try:
        text = value[:-1] + "+00:00" if value.endswith("Z") else value
        datetime.fromisoformat(text)
        return True
    except ValueError:
        return False


def _validate(value: Any, schema: Any, root: Dict[str, Any], path: str, errors: List[str]) -> None:
    if isinstance(schema, bool):
        if not schema:
            errors.append("%s: schema is false" % path)
        return
    if not isinstance(schema, dict):
        errors.append("%s: invalid schema node %r" % (path, schema))
        return

    unknown = set(schema.keys()) - KNOWN_KEYWORDS
    if unknown:
        errors.append("%s: unsupported schema keyword(s) %s" % (path, sorted(unknown)))

    if "$ref" in schema:
        target = resolve_ref(root, schema["$ref"])
        _validate(value, target, root, path, errors)

    if "oneOf" in schema:
        matches = 0
        for sub in schema["oneOf"]:
            sub_errors: List[str] = []
            _validate(value, sub, root, path, sub_errors)
            if not sub_errors:
                matches += 1
        if matches != 1:
            errors.append("%s: oneOf matched %d branches (expected exactly 1)" % (path, matches))

    if "anyOf" in schema:
        ok = False
        for sub in schema["anyOf"]:
            sub_errors = []
            _validate(value, sub, root, path, sub_errors)
            if not sub_errors:
                ok = True
                break
        if not ok:
            errors.append("%s: anyOf matched no branch" % path)

    if "allOf" in schema:
        for sub in schema["allOf"]:
            _validate(value, sub, root, path, errors)

    if "type" in schema:
        expected = schema["type"]
        types = expected if isinstance(expected, list) else [expected]
        if not any(_type_ok(value, t) for t in types):
            errors.append("%s: expected type %s, got %s" % (path, types, type(value).__name__))
            return

    if "const" in schema and value != schema["const"]:
        errors.append("%s: const mismatch (expected %r, got %r)" % (path, schema["const"], value))

    if "enum" in schema and value not in schema["enum"]:
        errors.append("%s: value %r not in enum %r" % (path, value, schema["enum"]))

    if isinstance(value, str):
        if "minLength" in schema and len(value) < schema["minLength"]:
            errors.append("%s: string shorter than minLength %d" % (path, schema["minLength"]))
        if "maxLength" in schema and len(value) > schema["maxLength"]:
            errors.append("%s: string longer than maxLength %d" % (path, schema["maxLength"]))
        if "pattern" in schema and re.search(schema["pattern"], value) is None:
            errors.append("%s: string %r does not match pattern %r" % (path, value, schema["pattern"]))
        if schema.get("format") == "date-time" and not _check_datetime(value):
            errors.append("%s: invalid date-time %r" % (path, value))

    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            errors.append("%s: %r < minimum %r" % (path, value, schema["minimum"]))
        if "maximum" in schema and value > schema["maximum"]:
            errors.append("%s: %r > maximum %r" % (path, value, schema["maximum"]))

    if isinstance(value, dict):
        props = schema.get("properties", {})
        for req in schema.get("required", []):
            if req not in value:
                errors.append("%s: missing required property %r" % (path, req))
        if "minProperties" in schema and len(value) < schema["minProperties"]:
            errors.append("%s: fewer than minProperties %d" % (path, schema["minProperties"]))
        if "maxProperties" in schema and len(value) > schema["maxProperties"]:
            errors.append("%s: more than maxProperties %d" % (path, schema["maxProperties"]))
        for key, sub_value in value.items():
            child_path = "%s.%s" % (path, key)
            if key in props:
                _validate(sub_value, props[key], root, child_path, errors)
            else:
                addl = schema.get("additionalProperties", True)
                if addl is False:
                    errors.append("%s: additional property %r is not allowed" % (path, key))
                elif isinstance(addl, dict):
                    _validate(sub_value, addl, root, child_path, errors)

    if isinstance(value, list):
        if "minItems" in schema and len(value) < schema["minItems"]:
            errors.append("%s: fewer than minItems %d" % (path, schema["minItems"]))
        if "maxItems" in schema and len(value) > schema["maxItems"]:
            errors.append("%s: more than maxItems %d" % (path, schema["maxItems"]))
        if schema.get("uniqueItems"):
            seen = []
            for item in value:
                if item in seen:
                    errors.append("%s: duplicate array item %r" % (path, item))
                    break
                seen.append(item)
        if "items" in schema:
            for idx, item in enumerate(value):
                _validate(item, schema["items"], root, "%s[%d]" % (path, idx), errors)


def validate(instance: Any, schema: Any, root: Any = None) -> List[str]:
    """Return a list of validation error strings (empty list = valid)."""
    if root is None:
        root = schema
    errors: List[str] = []
    _validate(instance, schema, root, "$", errors)
    return errors


def iter_refs(node: Any):
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "$ref" and isinstance(value, str):
                yield value
            else:
                yield from iter_refs(value)
    elif isinstance(node, list):
        for item in node:
            yield from iter_refs(item)


def check_schema_refs(schema: Dict[str, Any]) -> List[str]:
    """Verify every local $ref in the schema resolves."""
    errors: List[str] = []
    for ref in iter_refs(schema):
        try:
            resolve_ref(schema, ref)
        except Exception as exc:  # noqa: BLE001
            errors.append("bad $ref %r: %s" % (ref, exc))
    return errors
