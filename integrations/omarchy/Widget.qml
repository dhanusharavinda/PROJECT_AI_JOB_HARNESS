import QtQuick
import Quickshell.Io

Item {
    id: root
    property var bar
    property string label: "Events"
    property string tooltip: "Open the Career Ops calendar"
    readonly property string helper: decodeURIComponent(Qt.resolvedUrl("events_widget.py").toString().replace(/^file:\/\//, ""))

    implicitWidth: bar && bar.vertical ? bar.barSize : labelText.implicitWidth + 12
    implicitHeight: bar ? bar.barSize : 26

    Process {
        id: refresh
        command: ["python3", root.helper, "status", "--plain"]
        running: true
        stdout: StdioCollector {
            onStreamFinished: {
                try {
                    const result = JSON.parse(this.text)
                    root.label = result.text
                    root.tooltip = result.tooltip
                } catch {
                    root.label = "Events ?"
                    root.tooltip = "Calendar status unavailable"
                }
            }
        }
    }

    Process {
        id: opener
        command: ["python3", root.helper, "open"]
    }

    Timer {
        interval: 120000
        running: true
        repeat: true
        onTriggered: refresh.running = true
    }

    Text {
        id: labelText
        anchors.centerIn: parent
        text: root.bar && root.bar.vertical ? "E" : root.label
        color: root.bar ? root.bar.foreground : "white"
        font.family: root.bar ? root.bar.fontFamily : "monospace"
        font.pixelSize: 12
        textFormat: Text.PlainText
    }

    MouseArea {
        anchors.fill: parent
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        onEntered: if (root.bar) root.bar.showTooltip(root, root.tooltip)
        onExited: if (root.bar) root.bar.hideTooltip(root)
        onClicked: opener.running = true
    }
}
