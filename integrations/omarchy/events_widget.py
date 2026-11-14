"""Read the Career Ops event summary and open the matching dashboard entry."""

import argparse
import html
import json
import os
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

DEFAULT = "http://127.0.0.1:3011"
TICKETS = {"sold_out": "sold out", "closed": "registration closed", "waitlist": "waitlist"}


def calendar_base():
    config = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    path = config / "career-ops" / "calendar-url"
    value = os.environ.get("CAREER_OPS_CALENDAR_URL") or (path.read_text(encoding="utf-8") if path.is_file() else DEFAULT)
    parsed = urllib.parse.urlsplit(value.strip().rstrip("/"))
    loopback = parsed.hostname in {"127.0.0.1", "localhost", "::1"}
    if not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Invalid calendar URL")
    if parsed.scheme != "https" and not (parsed.scheme == "http" and loopback):
        raise ValueError("Use HTTPS or an SSH tunnel to localhost")
    if parsed.path:
        raise ValueError("Enter the server origin without /events")
    return parsed.geturl()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None


def fetch_summary(base):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    request = urllib.request.Request(base + "/api/hermes-events/summary", headers={"Accept": "application/json"})
    with opener.open(request, timeout=4) as response:
        data = json.loads(response.read(32_768))
    if data["state"] != "ready":
        return data["state"], 0, 0, [], None
    events = data["next"] + data.get("highlights", [])
    return "ready", data["count"], data["hackathons"], events, data.get("updatedAt")


def event_line(item):
    date = item["day"]
    flags = [item.get("city"), "Hackathon" if item.get("isHackathon") else None,
             TICKETS.get(item.get("registrationStatus"))]
    return " · ".join(part for part in [date, item["title"], *flags] if part)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["status", "open", "next"], nargs="?", default="status")
    parser.add_argument("--plain", action="store_true", help="Print plain tooltip text for Quickshell")
    args = parser.parse_args()
    try:
        base = calendar_base()
    except (ValueError, OSError):
        print(json.dumps({"text": "Events ?", "tooltip": "Check Career Ops calendar-url configuration", "class": "offline"}))
        return

    if args.action == "open":
        subprocess.Popen(["xdg-open", base + "/events"], start_new_session=True)
        return

    try:
        state, count, hackathons, events, updated = fetch_summary(base)
    except (OSError, ValueError, KeyError, TypeError, urllib.error.URLError):
        state, count, hackathons, events, updated = "offline", 0, 0, [], None

    if args.action == "next":
        query = "?" + urllib.parse.urlencode({"event": events[0]["id"]}) if events else ""
        subprocess.Popen(["xdg-open", base + "/events" + query], start_new_session=True)
        return

    if state == "ready":
        description = f"{count} upcoming · {hackathons} hackathons"
        lines = [description, *[event_line(event) for event in events]]
        if updated:
            lines.append(f"Calendar data updated {updated[:10]}")
        lines.append("Click to open calendar")
        body = "\n".join(lines)
        label = f"Events {count}"
    else:
        label = "Events ?"
        body = ("Career Ops is offline" if state == "offline" else "No calendar snapshot is available") + "\nClick to open calendar"
    print(json.dumps({"text": label, "tooltip": body if args.plain else html.escape(body), "class": state}))


if __name__ == "__main__":
    main()
