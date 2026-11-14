# Career Ops Events on Omalauncher for Android

The home-screen widget shows the next Career Ops event, highlights Galway and hackathons, and keeps upcoming events visible when tickets sell out or registration closes. Tap a row to open that event in Career Ops. Tap the heading to open the widget agenda, then choose **Open calendar** for the complete Career Ops calendar and filters.

## Install

1. On your phone, check that your private Career Ops HTTPS address opens in the browser. Open `/api/hermes-events/summary` at the same address and check that it returns JSON with `"state":"ready"`. The widget's request cannot use browser login cookies. The local preview at `127.0.0.1:3011` is accessible only on its host. Keep Career Ops behind private access.
2. Run this from the harness folder, substituting your private Career Ops origin. Use just the scheme and host, without `/events` or any credentials.

   ```powershell
   node integrations/omalauncher/install-link.mjs https://your-career-ops-host
   ```

3. Open the generated link on the Android phone. Choose **Open in Omalauncher** if prompted. Review the Career Ops address in the launcher and tap **Add to page**. The launcher uses its current theme. The link contains the widget and the hostname after `#`, so share it only with devices that should know the hostname. [Omalauncher widget sharing](https://github.com/SimonSchubert/omalauncher/blob/main/app/src/main/assets/widgets/docs/sharing.md)

The widget fetches the summary every five minutes while Omalauncher keeps its home page active. Use **Refresh** in the agenda to fetch immediately. If the dashboard runs on your PC, live updates require the PC and Career Ops to stay online. A private, always-on host with access to the event history can serve the phone while the PC is off.
