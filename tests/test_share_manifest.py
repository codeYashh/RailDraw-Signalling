import os
import xml.etree.ElementTree as ET

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ANDROID_NS = "{http://schemas.android.com/apk/res/android}"


def test_manifest_has_share_target_filters_and_single_task():
    manifest_path = os.path.join(ROOT, "manifest_native.xml")
    tree = ET.parse(manifest_path)
    root = tree.getroot()

    # No storage permissions requested (temporary URI grants handle shared files)
    perms = [el.attrib.get(f"{ANDROID_NS}name", "") for el in root.findall("uses-permission")]
    for forbidden in [
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
        "android.permission.READ_MEDIA_IMAGES",
    ]:
        assert forbidden not in perms, f"Unexpected storage permission: {forbidden}"

    app = root.find("application")
    activity = app.find("activity")
    assert activity.attrib.get(f"{ANDROID_NS}launchMode") in ("singleTask", "singleTop")
    assert activity.attrib.get(f"{ANDROID_NS}exported") == "true"

    filters = []
    for f in activity.findall("intent-filter"):
        actions = [a.attrib.get(f"{ANDROID_NS}name") for a in f.findall("action")]
        cats = [c.attrib.get(f"{ANDROID_NS}name") for c in f.findall("category")]
        mimes = [d.attrib.get(f"{ANDROID_NS}mimeType") for d in f.findall("data")]
        filters.append((actions, cats, mimes))

    for expected_action in [
        "android.intent.action.SEND",
        "android.intent.action.SEND_MULTIPLE",
        "android.intent.action.VIEW",
    ]:
        matched = any(
            expected_action in actions
            and "android.intent.category.DEFAULT" in cats
            and "image/*" in mimes
            for actions, cats, mimes in filters
        )
        assert matched, f"Missing intent filter for {expected_action} image/* DEFAULT"


def test_share_handler_uses_safe_api_and_background_copy():
    handler_path = os.path.join(
        ROOT, "android", "shell-java", "in", "gov", "railnet", "raildraw", "ShareIntentHandler.java"
    )
    with open(handler_path, "r", encoding="utf-8") as f:
        code = f.read()

    assert "Build.VERSION.SDK_INT >= 33" in code
    assert "getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)" in code
    assert "inJustDecodeBounds = true" in code
    assert "inSampleSize" in code
    assert "ExifInterface" in code
    assert "shared_incoming" in code
    assert "new Thread(" in code
