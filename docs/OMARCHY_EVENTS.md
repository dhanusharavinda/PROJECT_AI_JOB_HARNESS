# Career Ops events on Omarchy

The widget shows the number of upcoming events. Hover to see the next four, plus the next Galway event and hackathon when they fall later. The preview includes ticket availability. Click to open the full Career Ops Events calendar. It refreshes every two minutes while your Omarchy session is running.

The widget uses the same saved Calendar data as Career Ops. The Events page includes the calendar filters, registration links and ICS export. An offline widget displays `Events ?`.

## Install on Omarchy

Use the checkout of this harness on your Omarchy machine and run the commands from its root. The widget requires Python 3 and `xdg-open`.

### Omarchy with Quickshell

```bash
omarchy plugin validate ./integrations/omarchy
widget_dir="${XDG_CONFIG_HOME:-$HOME/.config}/omarchy/plugins/careerops.events"
install -Dm644 integrations/omarchy/manifest.json "$widget_dir/manifest.json"
install -Dm644 integrations/omarchy/Widget.qml "$widget_dir/Widget.qml"
install -Dm644 integrations/omarchy/events_widget.py "$widget_dir/events_widget.py"
omarchy-shell shell rescanPlugins
omarchy plugin enable careerops.events
```

Choose where to place **Career Ops Events** if Omarchy prompts you. Use **Setup → Plugins → Disable** to remove the widget from the bar. [Omarchy shell plugins](https://github.com/omacom/omarchy/blob/quattro/manual/32-shell-plugins.md)

### Omarchy with Waybar

```bash
install -Dm644 integrations/omarchy/events_widget.py ~/.config/waybar/scripts/career-ops-events.py
```

Back up `~/.config/waybar/config.jsonc`. Copy the `custom/career-ops-events` entry from `integrations/omarchy/waybar.jsonc` into the top level of the config and add `"custom/career-ops-events"` to `modules-right` or another modules array. Restart Waybar. Right-click the widget to open the next event directly. [Omarchy dotfiles](https://learn.omacom.io/2/the-omarchy-manual/65/dotfiles)

## Connect the calendar

The default origin is `http://127.0.0.1:3011`. If Career Ops is on a separate Windows, Linux or cloud machine, keep its dashboard on loopback. Forward a local port to it over SSH from Omarchy, for example `ssh -N -L 3012:127.0.0.1:3011 user@career-host`. Write `http://127.0.0.1:3012` in `~/.config/career-ops/calendar-url`. For HTTPS use the origin of a private endpoint accessible to the Omarchy machine without a browser-only login.

Preview the data in a terminal with `python3 integrations/omarchy/events_widget.py status --plain`. The helper reports only public event details from the calendar and uses no AI account or credentials.
