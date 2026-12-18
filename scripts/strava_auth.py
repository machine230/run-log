#!/usr/bin/env python3
"""One-time helper: get the Strava refresh token the auto refresh needs.

1. Make a Strava API app at https://www.strava.com/settings/api
   (set "Authorization Callback Domain" to localhost).
2. Run:  python3 scripts/strava_auth.py
3. Paste your Client ID and Client Secret when asked. Open the link it prints,
   click Authorize, then copy the address your browser ends up on (it starts
   with http://localhost and will not load; that's fine) and paste it back here.
4. It prints your refresh token. Put it in your GitHub repository's secrets.
   Don't save it in any file in this project.

It asks Strava for read-only access: your public and followers-only
activities, and your shoes. Activities you set to "Only you" are not shared.
"""
import getpass
import json
import urllib.parse
import urllib.request

SCOPE = "read,activity:read,profile:read_all"


def main():
    cid = input("Client ID: ").strip()
    secret = getpass.getpass("Client Secret (hidden): ").strip()
    url = "https://www.strava.com/oauth/authorize?" + urllib.parse.urlencode({
        "client_id": cid, "redirect_uri": "http://localhost", "response_type": "code",
        "approval_prompt": "force", "scope": SCOPE})
    print("\nOpen this link, click Authorize, then copy the address you land on:\n\n" + url + "\n")
    back = input("Paste that address here: ").strip()
    code = urllib.parse.parse_qs(urllib.parse.urlparse(back).query).get("code", [back])[0]
    data = urllib.parse.urlencode({"client_id": cid, "client_secret": secret, "code": code, "grant_type": "authorization_code"}).encode()
    with urllib.request.urlopen(urllib.request.Request("https://www.strava.com/oauth/token", data=data, method="POST"), timeout=30) as r:
        t = json.load(r)
    print("\nYour refresh token (keep it secret, add it as STRAVA_REFRESH_TOKEN in GitHub):\n\n" + t["refresh_token"] + "\n")


if __name__ == "__main__":
    main()
