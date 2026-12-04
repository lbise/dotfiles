import QtQuick
import Quickshell.Io
import "SystemStatsModel.js" as Model

// Live readings from /proc and /sys. Nothing is read while `running` is false.
Item {
  id: root

  property bool running: false
  property var previousCpu: null
  property real cpuUsage: -1
  property int cores: 0
  property var load: null
  property var memory: null
  property real cpuTemperature: -1
  // Average current clock in MHz, 0 when cpufreq is missing.
  property real cpuFrequency: 0
  // Static hardware, read once: see Model.cpuInfo(), memoryModules(), gpuList().
  property var cpuInfo: null
  property var memoryModules: null
  property var gpuList: []
  // gpuList merged with live readings, see Model.gpus().
  property var gpus: []
  // One entry per physical drive, see Model.drives().
  property var drives: []
  property string uptime: ""

  function refresh() {
    cpuFile.reload()
    memoryFile.reload()
    loadFile.reload()
    uptimeFile.reload()
  }

  function probe() {
    if (!probeProcess.running) probeProcess.running = true
  }

  function probeGpus() {
    if (!gpuProcess.running) gpuProcess.running = true
  }

  onRunningChanged: {
    // Do not average the closed interval into the first sample after opening.
    previousCpu = null
    cpuUsage = -1
    if (running) {
      refresh()
      probe()
      probeGpus()
      if (cpuInfo === null && !hardwareProcess.running) hardwareProcess.running = true
    }
  }

  Timer {
    interval: 1000
    repeat: true
    running: root.running
    onTriggered: root.refresh()
  }

  // Drives, disk usage and temperatures change slowly and need a helper process.
  Timer {
    interval: 5000
    repeat: true
    running: root.running
    onTriggered: root.probe()
  }

  // GPU load, clocks, power and VRAM move fast enough to want their own cadence.
  Timer {
    interval: 2000
    repeat: true
    running: root.running
    onTriggered: root.probeGpus()
  }

  // Model names, memory modules and GPUs do not change while running.
  // Sections: lscpu JSON, udev's DMI memory properties, one line per DRM card.
  Process {
    id: hardwareProcess
    command: [
      "sh", "-c",
      "lscpu -J 2>/dev/null; echo ---; "
        + "udevadm info -q property /sys/devices/virtual/dmi/id 2>/dev/null; echo ---; "
        + "for c in /sys/class/drm/card*; do case ${c##*/} in *-*) continue;; esac; "
        + "d=$c/device; s=$(basename \"$(readlink -f $d)\"); "
        + "echo \"$s|$(basename \"$(readlink $d/driver)\")|$(cat $d/boot_vga 2>/dev/null)|"
        + "$(cat $d/max_link_speed 2>/dev/null)|$(cat $d/max_link_width 2>/dev/null)|$(cat $d/vendor 2>/dev/null)|"
        + "$([ -e $d/mem_info_vram_vendor ] && echo 1)|$(lspci -mm -s $s 2>/dev/null)\"; done"
    ]
    stdout: StdioCollector {
      onStreamFinished: {
        var parts = Model.sections(text, 3)
        root.cpuInfo = Model.cpuInfo(parts[0])
        root.memoryModules = Model.memoryModules(parts[1])
        root.gpuList = Model.gpuList(parts[2])
        root.probeGpus()
      }
    }
  }

  // Sections: per-card sysfs readings (amdgpu), nvidia-smi CSV, CPU clocks.
  // nvidia-smi would wake a runtime-suspended card, so it is skipped then.
  Process {
    id: gpuProcess
    command: [
      "sh", "-c",
      "nv=0; for c in /sys/class/drm/card*; do case ${c##*/} in *-*) continue;; esac; "
        + "d=$c/device; echo \"slot $(basename \"$(readlink -f $d)\")\"; "
        + "case $(readlink $d/driver) in */nvidia) [ $nv = 2 ] || nv=1; "
        + "[ \"$(cat $d/power/runtime_status 2>/dev/null)\" = suspended ] && nv=2;; esac; "
        + "for f in $d/gpu_busy_percent $d/mem_info_vram_total $d/mem_info_vram_used $d/hwmon/hwmon*/temp1_input "
        + "$d/hwmon/hwmon*/power1_average $d/hwmon/hwmon*/power1_input $d/hwmon/hwmon*/power1_cap "
        + "$d/hwmon/hwmon*/freq1_input $d/hwmon/hwmon*/fan1_input; do "
        + "[ -r \"$f\" ] && echo \"${f##*/} $(cat \"$f\" 2>/dev/null)\"; done; done; echo ---; "
        + "[ $nv = 1 ] && command -v nvidia-smi >/dev/null && nvidia-smi --query-gpu=" + Model.nvidiaQuery
        + " --format=csv,noheader,nounits 2>/dev/null; echo ---; "
        + "cat /sys/devices/system/cpu/cpu*/cpufreq/scaling_cur_freq 2>/dev/null"
    ]
    stdout: StdioCollector {
      onStreamFinished: {
        var parts = Model.sections(text, 3)
        root.gpus = Model.gpus(root.gpuList, Model.gpuReadings(parts[0], parts[1]))
        root.cpuFrequency = Model.averageFrequency(parts[2])
      }
    }
  }

  Process {
    id: probeProcess
    // Three sections split by "---" lines: hwmon chips, drive sensors (nvme
    // and drivetemp hang off the block device), then lsblk JSON.
    command: [
      "sh", "-c",
      "for d in /sys/class/hwmon/hwmon*; do "
        + "echo \"$(cat $d/name 2>/dev/null) $(cat $d/temp1_input 2>/dev/null)\"; "
        + "done; echo ---; "
        + "for b in /sys/block/*; do "
        + "for t in $b/device/hwmon*/temp1_input $b/device/hwmon/hwmon*/temp1_input; do "
        + "[ -r \"$t\" ] && echo \"${b##*/} $(cat \"$t\" 2>/dev/null)\" && break; "
        + "done; done; echo ---; "
        + "lsblk -J -b -e 7 -o NAME,TYPE,SIZE,MODEL,TRAN,ROTA,RM,FSTYPE,LABEL,MOUNTPOINTS,FSSIZE,FSUSED 2>/dev/null"
    ]
    stdout: StdioCollector {
      onStreamFinished: {
        var parts = Model.sections(text, 3)
        root.cpuTemperature = Model.cpuTemperature(parts[0])
        root.drives = Model.drives(parts[2], parts[1])
      }
    }
  }

  FileView {
    id: cpuFile
    path: "/proc/stat"
    preload: root.running
    onLoaded: {
      var sample = Model.cpuSample(text())
      root.cores = Model.coreCount(text())
      root.cpuUsage = Model.cpuUsage(root.previousCpu, sample)
      root.previousCpu = sample
    }
    onLoadFailed: { root.cpuUsage = -1; root.previousCpu = null }
  }

  FileView {
    id: memoryFile
    path: "/proc/meminfo"
    preload: root.running
    onLoaded: root.memory = Model.memory(text())
    onLoadFailed: root.memory = null
  }

  FileView {
    id: loadFile
    path: "/proc/loadavg"
    preload: root.running
    onLoaded: root.load = Model.loadAverage(text())
    onLoadFailed: root.load = null
  }

  FileView {
    id: uptimeFile
    path: "/proc/uptime"
    preload: root.running
    onLoaded: root.uptime = Model.uptime(text())
    onLoadFailed: root.uptime = ""
  }
}
