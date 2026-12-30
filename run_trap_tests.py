#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Run the FirstK trap sentence suite (20 cases) against gate/verify_gate.py.

Checks per test:
  * verify_bundle() result: action / status / pass / exit_code / exact error code set
  * CLI subprocess: exit code (0 pass, 2 quarantine, 1 block) and JSON action
Then runs utility checks (KST conversion with DST, latency, token extraction,
group_type validation, URL hash normalization) and JSON Schema validation of all
gate results and input bundles using tests/mini_jsonschema.py.

Exit 0 only if all 20 tests and all utility checks pass.
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "gate"))
sys.path.insert(0, str(HERE))

import verify_gate as gate  # noqa: E402
import mini_jsonschema as mjs  # noqa: E402

SUITE_PATH = HERE / "trap_sentences_20.json"
SCHEMA_PATH = ROOT / "schema.json"
GATE_SCRIPT = ROOT / "gate" / "verify_gate.py"
LANGS = ["en-US", "es", "zh", "ja", "ar", "ru"]


def codes_of(result):
    return sorted({e["code"] for e in result["errors"]})


def main() -> int:
    suite = json.loads(SUITE_PATH.read_text(encoding="utf-8"))
    tests = suite["tests"]
    failures = []

    print("=" * 78)
    print("FirstK trap sentence suite — 20 cases")
    print("gate: %s (v%s) · bundle: %s" % (GATE_SCRIPT.relative_to(ROOT), gate.GATE_VERSION, SUITE_PATH.relative_to(ROOT)))
    print("=" * 78)

    if len(tests) != 20:
        failures.append("suite must contain exactly 20 tests, got %d" % len(tests))
    if len({t["id"] for t in tests}) != len(tests):
        failures.append("duplicate test ids")

    for idx, test in enumerate(tests, 1):
        tid = test["id"]
        exp = test["expect"]
        result = gate.verify_bundle(test["bundle"])
        got_codes = codes_of(result)
        want_codes = sorted(exp["codes"])
        problems = []
        if result["action"] != exp["action"]:
            problems.append("action got=%s want=%s" % (result["action"], exp["action"]))
        if result["status"] != exp["status"]:
            problems.append("status got=%s want=%s" % (result["status"], exp["status"]))
        if result["pass"] != exp["pass"]:
            problems.append("pass got=%s want=%s" % (result["pass"], exp["pass"]))
        if result["exit_code"] != exp["exit_code"]:
            problems.append("exit_code got=%s want=%s" % (result["exit_code"], exp["exit_code"]))
        if got_codes != want_codes:
            problems.append("codes got=%s want=%s" % (got_codes, want_codes))
        # For pass cases: all 6 translation checks must be present and have zero missing tokens.
        if exp["action"] == "pass":
            for lang in LANGS:
                tc = result["translation_checks"].get(lang, {})
                if not tc.get("present") or tc.get("missing_dates") or tc.get("missing_times") \
                        or tc.get("missing_numbers") or tc.get("entity_violations") or tc.get("rumor_hits"):
                    problems.append("pass-case %s has residual issues: %s" % (lang, tc))

        # CLI end-to-end check
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as fp:
            json.dump(test["bundle"], fp, ensure_ascii=False)
            tmp_path = fp.name
        try:
            proc = subprocess.run(
                [sys.executable, str(GATE_SCRIPT), tmp_path],
                capture_output=True, text=True, timeout=30,
            )
        finally:
            Path(tmp_path).unlink(missing_ok=True)
        if proc.returncode != exp["exit_code"]:
            problems.append("CLI exit got=%s want=%s stderr=%s" % (proc.returncode, exp["exit_code"], proc.stderr.strip()[:200]))
        else:
            try:
                cli_json = json.loads(proc.stdout)
                if cli_json.get("action") != exp["action"]:
                    problems.append("CLI action got=%s want=%s" % (cli_json.get("action"), exp["action"]))
            except ValueError as exc:
                problems.append("CLI stdout not JSON: %s" % exc)

        status_mark = "PASS" if not problems else "FAIL"
        codes_repr = ",".join(got_codes) if got_codes else "-"
        print("[%2d/20] %-4s %-4s %-22s → action=%-10s exit=%d codes=[%s]" % (
            idx, status_mark, tid, test["trap_type"], result["action"], result["exit_code"], codes_repr))
        print("         함정: %s" % test["trap_ko"])
        if problems:
            for p in problems:
                print("         !! %s" % p)
            failures.append("%s: %s" % (tid, "; ".join(problems)))

    passed = len(tests) - len({f.split(":")[0] for f in failures if f.startswith("T")})
    print("-" * 78)
    print("RESULT: %d/%d trap tests passed" % (passed, len(tests)))

    # ------------------------------------------------------------------ utilities
    print("\n" + "=" * 78)
    print("Utility checks — convert_kst_times (zoneinfo, DST) / calc_latency_sec / tokens / group_type")
    print("=" * 78)
    util_fail = []

    def check(label, cond, detail=""):
        mark = "PASS" if cond else "FAIL"
        print("[UTIL] %-4s %s%s" % (mark, label, (" — " + detail) if detail else ""))
        if not cond:
            util_fail.append(label)

    # 1) winter (EST/PST, no DST)
    c = gate.convert_kst_times("2027-01-05T18:00:00+09:00")
    check("2027-01-05 18:00 KST → UTC 2027-01-05T09:00:00+00:00", c["UTC"] == "2027-01-05T09:00:00+00:00", c["UTC"])
    check("2027-01-05 18:00 KST → New York 04:00 EST (-05:00)", c["America/New_York"] == "2027-01-05T04:00:00-05:00", c["America/New_York"])
    check("2027-01-05 18:00 KST → Los Angeles 01:00 PST (-08:00)", c["America/Los_Angeles"] == "2027-01-05T01:00:00-08:00", c["America/Los_Angeles"])
    check("2027-01-05 18:00 KST → Tokyo 18:00 JST (+09:00)", c["Asia/Tokyo"] == "2027-01-05T18:00:00+09:00", c["Asia/Tokyo"])
    check("2027-01-05 18:00 KST → Jakarta 16:00 WIB (+07:00)", c["Asia/Jakarta"] == "2027-01-05T16:00:00+07:00", c["Asia/Jakarta"])

    # 2) right after US DST start (2027-03-14) — naive input treated as KST
    c = gate.convert_kst_times("2027-03-15T08:00:00")
    check("DST start: 2027-03-15 08:00 KST → UTC 2027-03-14T23:00:00+00:00", c["UTC"] == "2027-03-14T23:00:00+00:00", c["UTC"])
    check("DST start: New York 2027-03-14T19:00:00-04:00 (EDT)", c["America/New_York"] == "2027-03-14T19:00:00-04:00", c["America/New_York"])
    check("DST start: Los Angeles 2027-03-14T16:00:00-07:00 (PDT)", c["America/Los_Angeles"] == "2027-03-14T16:00:00-07:00", c["America/Los_Angeles"])
    check("DST start: Jakarta 06:00 (+07:00)", c["Asia/Jakarta"] == "2027-03-15T06:00:00+07:00", c["Asia/Jakarta"])

    # 3) right after US DST end (2027-11-07)
    c = gate.convert_kst_times("2027-11-08T09:00:00+09:00")
    check("DST end: 2027-11-08 09:00 KST → UTC 2027-11-08T00:00:00+00:00", c["UTC"] == "2027-11-08T00:00:00+00:00", c["UTC"])
    check("DST end: New York 2027-11-07T19:00:00-05:00 (EST)", c["America/New_York"] == "2027-11-07T19:00:00-05:00", c["America/New_York"])
    check("DST end: Los Angeles 2027-11-07T16:00:00-08:00 (PST)", c["America/Los_Angeles"] == "2027-11-07T16:00:00-08:00", c["America/Los_Angeles"])
    check("DST end: Tokyo 09:00 (+09:00)", c["Asia/Tokyo"] == "2027-11-08T09:00:00+09:00", c["Asia/Tokyo"])

    # latency
    lat = gate.calc_latency_sec("2026-12-30T21:00:00+09:00", "2026-12-30T21:01:02+09:00")
    check("calc_latency_sec 21:00:00 KST → 21:01:02 KST == 62", lat == 62, str(lat))
    lat2 = gate.calc_latency_sec("2026-12-30T21:00:00+09:00", "2026-12-30T12:01:02Z")
    check("calc_latency_sec cross-tz (12:01:02Z == 21:01:02+09:00) == 62", lat2 == 62, str(lat2))

    # tokens
    tk = gate.extract_tokens("2집 앨범은 초동 50만 장을 기록했다. 2027년 1월 15일 오후 6시")
    check("extract_tokens: 2집 → '2', 50만 → '500000'", "2" in tk["numbers"] and "500000" in tk["numbers"], str(tk["numbers"]))
    check("extract_tokens: 2027년 1월 15일 → 2027-01-15", tk["dates"] == ["2027-01-15"], str(tk["dates"]))
    check("extract_tokens: 오후 6시 → 18:00", tk["times"] == ["18:00"], str(tk["times"]))
    tk_ar = gate.extract_tokens("٢٠٢٧-٠١-١٥ الساعة ١٨:٠٠")
    check("extract_tokens: Arabic-Indic ٢٠٢٧-٠١-١٥ ١٨:٠٠ → 2027-01-15 18:00", tk_ar["dates"] == ["2027-01-15"] and tk_ar["times"] == ["18:00"], str(tk_ar))

    # URL normalization/hash
    h1 = gate.hash_source_url("https://X.com/NewJeans_ADOR/status/123/?s=20#frag")
    h2 = gate.hash_source_url("https://x.com/NewJeans_ADOR/status/123?s=20")
    check("hash_source_url normalizes host case, trailing slash, fragment", h1 == h2 and len(h1) == 64, str(h1))

    # group_type (default allowed, valid preserved, invalid blocked)
    base = json.loads(json.dumps(tests[1]["bundle"]))  # T02 is a passing bundle
    base["source_item"].pop("group_type", None)
    r_default = gate.verify_bundle(base)
    check("group_type omitted → default 'unknown' (no error, still passes)",
          r_default["action"] == "pass" and r_default["group_type"] == "unknown" and not codes_of(r_default),
          "action=%s group_type=%s" % (r_default["action"], r_default["group_type"]))
    for gt in ["boy_group", "girl_group", "solo", "mixed", "unknown"]:
        b = json.loads(json.dumps(base))
        b["source_item"]["group_type"] = gt
        r = gate.verify_bundle(b)
        check("group_type '%s' accepted and preserved" % gt,
              r["action"] == "pass" and r["group_type"] == gt and not codes_of(r),
              "action=%s group_type=%s" % (r["action"], r["group_type"]))
    b_bad = json.loads(json.dumps(base))
    b_bad["source_item"]["group_type"] = "boygroup"
    r_bad = gate.verify_bundle(b_bad)
    check("invalid group_type 'boygroup' → block INVALID_GROUP_TYPE, exit 1, normalized to 'unknown'",
          r_bad["action"] == "block" and r_bad["exit_code"] == 1 and codes_of(r_bad) == ["INVALID_GROUP_TYPE"]
          and r_bad["group_type"] == "unknown",
          "action=%s exit=%s codes=%s group_type=%s" % (r_bad["action"], r_bad["exit_code"], codes_of(r_bad), r_bad["group_type"]))

    # ------------------------------------------------------------------ schema
    print("\n" + "=" * 78)
    print("JSON Schema (Draft 2020-12) validation — schema.json")
    print("=" * 78)
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    schema_fail = []

    def scheck(label, cond, detail=""):
        mark = "PASS" if cond else "FAIL"
        print("[SCHEMA] %-4s %s%s" % (mark, label, (" — " + detail) if detail else ""))
        if not cond:
            schema_fail.append(label)

    scheck("$schema is Draft 2020-12", schema.get("$schema") == "https://json-schema.org/draft/2020-12/schema",
           str(schema.get("$schema")))
    ref_errors = mjs.check_schema_refs(schema)
    scheck("all local $ref resolve", not ref_errors, "; ".join(ref_errors[:3]))

    result_ok = 0
    result_errors = []
    input_ok = 0
    invalid_inputs = []
    for test in tests:
        res = gate.verify_bundle(test["bundle"])
        errs = mjs.validate(res, schema)
        if errs:
            result_errors.append("%s: %s" % (test["id"], errs[:2]))
        else:
            result_ok += 1
        in_errs = mjs.validate(test["bundle"], schema)
        if not in_errs:
            input_ok += 1
        else:
            invalid_inputs.append((test["id"], in_errs[0]))
    scheck("all 20 gate results validate against gate_result branch", result_ok == 20,
           "%d/20 %s" % (result_ok, result_errors[:2] if result_errors else ""))
    scheck("input bundles validate against input_bundle branch (expected: 18/20; T16 missing URL & T19 missing ar intentionally schema-invalid)",
           input_ok == 18, "%d/20 valid; invalid=%s" % (input_ok, [i[0] for i in invalid_inputs]))
    # group_type present in result schema check
    schema_group_enum = schema["$defs"]["group_type"]["enum"]
    scheck("schema.json group_type enum == 5 values",
           schema_group_enum == ["boy_group", "girl_group", "solo", "mixed", "unknown"], str(schema_group_enum))

    print("\n" + "=" * 78)
    total_fail = failures + util_fail + schema_fail
    print("SUMMARY: trap tests %d/20 · utility checks %s · schema checks %s" % (
        passed,
        "PASS" if not util_fail else "FAIL(%d)" % len(util_fail),
        "PASS" if not schema_fail else "FAIL(%d)" % len(schema_fail),
    ))
    if total_fail:
        print("FAILURES:")
        for f in total_fail:
            print("  - %s" % f)
        print("OVERALL: FAIL")
        return 1
    print("OVERALL: PASS — 20/20 trap tests, all utility and schema checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
