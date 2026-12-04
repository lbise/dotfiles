// /proc/stat counters include guest time in user/nice already.
function cpuSample(text) {
  var match = /^cpu\s+(.+)$/m.exec(text)
  if (!match) return null
  var fields = match[1].trim().split(/\s+/).map(Number)
  if (fields.length < 4 || fields.some(function(n) { return !isFinite(n) || n < 0 })) return null
  var total = fields.slice(0, 8).reduce(function(sum, n) { return sum + n }, 0)
  return { total: total, idle: fields[3] + (fields[4] || 0) }
}

function cpuUsage(previous, current) {
  if (!previous || !current) return -1
  var total = current.total - previous.total
  var idle = current.idle - previous.idle
  if (total <= 0 || idle < 0) return -1
  return Math.max(0, Math.min(1, (total - idle) / total))
}

function memory(text) {
  var fields = {}
  text.split("\n").forEach(function(line) {
    var match = /^(\w+):\s+(\d+)\s+kB$/.exec(line.trim())
    if (match) fields[match[1]] = Number(match[2]) * 1024
  })
  if (!(fields.MemTotal > 0) || fields.MemAvailable === undefined) return null
  return {
    total: fields.MemTotal,
    used: Math.max(0, fields.MemTotal - fields.MemAvailable),
    swapTotal: fields.SwapTotal || 0,
    swapUsed: Math.max(0, (fields.SwapTotal || 0) - (fields.SwapFree || 0))
  }
}

function gib(bytes) {
  return (bytes / 1073741824).toFixed(1) + " GiB"
}

function coreCount(text) {
  var matches = text.match(/^cpu\d+\s/gm)
  return matches ? matches.length : 0
}

// "0.52 0.61 0.70 ..." from /proc/loadavg.
function loadAverage(text) {
  var fields = text.trim().split(/\s+/).slice(0, 3).map(Number)
  if (fields.length < 3 || fields.some(function(n) { return !isFinite(n) || n < 0 })) return null
  return { one: fields[0], five: fields[1], fifteen: fields[2] }
}

function load(value) {
  return value.toFixed(2)
}

// Splits helper output at lines holding only "---" into `count` sections; the
// last section keeps any further separators. Missing sections are "".
function sections(text, count) {
  var result = [[]]
  String(text || "").split("\n").forEach(function(line) {
    if (line === "---" && result.length < count) result.push([])
    else result[result.length - 1].push(line)
  })
  while (result.length < count) result.push([])
  return result.map(function(lines) { return lines.join("\n") })
}

// "name millidegrees" lines, one per hwmon device. Returns the CPU reading in
// Celsius, or -1. GPU and drive sensors are read per device.
function cpuTemperature(text) {
  var result = -1
  String(text).split("\n").forEach(function(line) {
    var match = /^(\S+)\s+(\d+)\s*$/.exec(line)
    if (!match || result >= 0) return
    var degrees = Number(match[2]) / 1000
    if (degrees > 0 && /^(k10temp|coretemp|zenpower)$/.test(match[1])) result = degrees
  })
  return result
}

// `lscpu -J`; newer versions nest fields as children, older ones list them flat.
function cpuInfo(json) {
  var data
  try {
    data = JSON.parse(String(json || ""))
  } catch (error) {
    return null
  }
  var fields = {}
  function walk(list) {
    ;(list || []).forEach(function(entry) {
      var key = String(entry.field || "").replace(/:$/, "")
      if (key && fields[key] === undefined) fields[key] = String(entry.data || "").trim()
      walk(entry.children)
    })
  }
  walk(data && data.lscpu)
  if (!fields["Model name"]) return null
  var sockets = Number(fields["Socket(s)"]) || 1
  var cores = (Number(fields["Core(s) per socket"]) || 0) * sockets
  return {
    model: fields["Model name"].replace(/\s+\d+-Core Processor$/, "").replace(/\((R|TM)\)/g, "")
      .replace(/\s+CPU\s+@.*$/, "").replace(/\s+/g, " ").trim(),
    cores: cores,
    threads: Number(fields["CPU(s)"]) || 0,
    maxMhz: Number(fields["CPU max MHz"]) || 0,
    l3: String(fields["L3 cache"] || "").replace(/\s*\(.*\)$/, "")
  }
}

function ghz(mhz) {
  return (mhz / 1000).toFixed(2) + " GHz"
}

// "8C / 16T · 96 MiB L3 · up to 5.05 GHz"
function cpuSummary(info) {
  if (!info) return ""
  var parts = []
  if (info.cores && info.threads) parts.push(info.cores + "C / " + info.threads + "T")
  else if (info.threads) parts.push(info.threads + " threads")
  if (info.l3) parts.push(info.l3 + " L3")
  if (info.maxMhz) parts.push("up to " + ghz(info.maxMhz))
  return parts.join(" · ")
}

// scaling_cur_freq lines in kHz, one per CPU. Average in MHz, or 0.
function averageFrequency(text) {
  var values = String(text).split("\n").map(Number).filter(function(n) { return n > 0 })
  if (!values.length) return 0
  return values.reduce(function(sum, n) { return sum + n }, 0) / values.length / 1000
}

function known(value) {
  value = String(value || "").trim()
  return /^(unknown|not specified|none|undefined|)$/i.test(value) ? "" : value
}

// MEMORY_DEVICE_<n>_<FIELD>=value lines from udev's DMI properties (systemd 253+).
// Returns { slots, modules: [{ size, type, speed, manufacturer, part }] } or null.
function memoryModules(text) {
  var devices = {}
  String(text).split("\n").forEach(function(line) {
    var match = /^MEMORY_DEVICE_(\d+)_(\w+)=(.*)$/.exec(line.trim())
    if (!match) return
    devices[match[1]] = devices[match[1]] || {}
    devices[match[1]][match[2]] = match[3]
  })
  var keys = Object.keys(devices)
  if (!keys.length) return null
  var modules = []
  keys.sort(function(a, b) { return a - b }).forEach(function(key) {
    var device = devices[key]
    var size = Number(device.SIZE) || 0
    if (device.PRESENT === "0" || size <= 0) return
    modules.push({
      size: size,
      type: known(device.TYPE),
      speed: Number(device.CONFIGURED_SPEED_MTS) || Number(device.SPEED_MTS) || 0,
      manufacturer: known(device.MANUFACTURER),
      part: known(device.PART_NUMBER)
    })
  })
  return modules.length ? { slots: keys.length, modules: modules } : null
}

function wholeSize(bytes) {
  return bytes >= 1073741824 ? Math.round(bytes / 1073741824) + " GiB" : Math.round(bytes / 1048576) + " MiB"
}

// "2 × 16 GiB DDR5-6000 · 2 of 4 slots" then "G.SKILL F5-6000J3038F16G";
// mixed kits get a pair of lines each.
function memorySummary(info) {
  if (!info) return ""
  var groups = []
  info.modules.forEach(function(module) {
    var key = [module.size, module.type, module.speed, module.manufacturer, module.part].join("|")
    var group = groups.filter(function(g) { return g.key === key })[0]
    if (group) group.count++
    else groups.push({ key: key, count: 1, module: module })
  })
  var lines = []
  groups.forEach(function(group, index) {
    var m = group.module
    var spec = group.count + " \u00d7 " + wholeSize(m.size)
    if (m.type) spec += " " + m.type + (m.speed ? "-" + m.speed : "")
    else if (m.speed) spec += " " + m.speed + " MT/s"
    if (index === 0) spec += " · " + info.modules.length + " of " + info.slots + " slots"
    lines.push(spec)
    var maker = [m.manufacturer, m.part].filter(Boolean).join(" ")
    if (maker) lines.push(maker)
  })
  return lines.join("\n")
}

var gpuVendors = { "0x10de": "NVIDIA", "0x1002": "AMD", "0x8086": "Intel" }

// Quoted fields of `lspci -mm` after the slot: class, vendor, device,
// subsystem vendor, subsystem device (the -r/-p options are not quoted).
function lspciFields(line) {
  var fields = []
  var re = /"([^"]*)"/g, match
  while ((match = re.exec(line))) fields.push(match[1])
  return fields
}

// "ASUSTeK Computer Inc." -> "ASUS", "Gigabyte Technology Co., Ltd" -> "Gigabyte"
function boardMaker(name) {
  name = known(name)
  if (/^ASUSTeK/i.test(name)) return "ASUS"
  return name.replace(/[,.]?\s+(Computer|Technology|Corporation|Corp|Co|Inc|Ltd|International|Limited|GmbH)\b.*$/i, "")
}

// One "slot|driver|boot_vga|max_link_speed|max_link_width|vendor_id|vram_vendor|lspci -mm"
// line per DRM card. Returns the static description of each GPU.
function gpuList(text) {
  var result = []
  String(text).split("\n").forEach(function(line) {
    var f = line.split("|")
    if (f.length < 8 || !f[0]) return
    var pci = lspciFields(f.slice(7).join("|"))
    var device = pci[2] || ""
    var bracket = /\[([^\]]+)\]\s*$/.exec(device)
    var vendor = gpuVendors[f[5]] || (pci[1] || "").replace(/\s*\[.*$/, "").replace(/ Corporation$/, "")
    var integrated = (f[1] === "amdgpu" && f[6] !== "1") || (f[5] === "0x8086" && /:00:02\.0$/.test(f[0]))
    var speed = Number(String(f[3]).replace(/\s*GT\/s.*$/, ""))
    var generation = { 2.5: "1.0", 5: "2.0", 8: "3.0", 16: "4.0", 32: "5.0", 64: "6.0" }[speed]
    result.push({
      slot: f[0],
      driver: f[1],
      primary: f[2] === "1",
      vendor: vendor,
      name: bracket ? bracket[1] : device,
      // The card maker; an integrated GPU would name the motherboard instead.
      board: integrated ? "" : boardMaker(pci[3]),
      integrated: integrated,
      link: generation && Number(f[4]) ? "PCIe " + generation + " x" + Number(f[4]) : ""
    })
  })
  return result
}

// Live readings keyed by PCI slot. `sysText` has "slot <slot>" lines, each
// followed by "file value" lines from the card's sysfs and hwmon (amdgpu).
// `nvidiaCsv` is nvidia-smi --query-gpu output in the order of nvidiaQuery.
var nvidiaQuery = "pci.bus_id,name,driver_version,memory.total,memory.used,utilization.gpu,"
  + "temperature.gpu,power.draw,power.limit,clocks.gr,clocks.max.gr,fan.speed"

function gpuReadings(sysText, nvidiaCsv) {
  var result = {}
  var current = null
  String(sysText).split("\n").forEach(function(line) {
    var match = /^(\S+)\s+(\S+)\s*$/.exec(line)
    if (!match) return
    if (match[1] === "slot") {
      current = result[match[2]] = {}
      return
    }
    var value = Number(match[2])
    if (!current || !isFinite(value)) return
    var key = {
      gpu_busy_percent: "busy", mem_info_vram_total: "vramTotal", mem_info_vram_used: "vramUsed",
      temp1_input: "temperature", power1_average: "power", power1_input: "power",
      power1_cap: "powerLimit", freq1_input: "clock", fan1_input: "fanRpm"
    }[match[1]]
    if (!key || current[key] !== undefined) return
    if (key === "busy") value /= 100
    else if (key === "temperature") value /= 1000
    else if (key === "power" || key === "powerLimit") value /= 1000000
    else if (key === "clock") value /= 1000000
    current[key] = value
  })
  String(nvidiaCsv).split("\n").forEach(function(line) {
    var f = line.split(",").map(function(s) { return s.trim() })
    if (f.length < 12) return
    var slot = f[0].toLowerCase().replace(/^0000(?=[0-9a-f]{4}:)/, "")
    function num(i, scale) {
      var n = Number(f[i])
      return f[i] !== "" && isFinite(n) ? n * (scale || 1) : undefined
    }
    var entry = result[slot] = result[slot] || {}
    entry.name = f[1]
    entry.driverVersion = f[2]
    entry.vramTotal = num(3, 1048576)
    entry.vramUsed = num(4, 1048576)
    entry.busy = f[5] !== "" && isFinite(Number(f[5])) ? Number(f[5]) / 100 : undefined
    entry.temperature = num(6)
    entry.power = num(7)
    entry.powerLimit = num(8)
    entry.clock = num(9)
    entry.maxClock = num(10)
    entry.fan = num(11)
  })
  return result
}

// Static list plus readings, discrete cards first, then by VRAM.
function gpus(list, readings) {
  return (list || []).map(function(gpu) {
    var live = (readings || {})[gpu.slot] || {}
    var merged = {}
    Object.keys(gpu).forEach(function(key) { merged[key] = gpu[key] })
    Object.keys(live).forEach(function(key) { if (live[key] !== undefined) merged[key] = live[key] })
    if (live.name) merged.name = live.name.replace(/^NVIDIA\s+/, "")
    return merged
  }).sort(function(a, b) {
    if (a.integrated !== b.integrated) return a.integrated ? 1 : -1
    return (b.vramTotal || 0) - (a.vramTotal || 0)
  })
}

// "ASUS · NVIDIA 620.73.04 · PCIe 4.0 x16" or "Integrated · AMD · amdgpu"
function gpuSummary(gpu) {
  var parts = []
  if (gpu.integrated) parts.push("Integrated")
  if (gpu.board && gpu.board !== gpu.vendor) parts.push(gpu.board)
  parts.push(gpu.driverVersion ? gpu.vendor + " " + gpu.driverVersion : [gpu.vendor, gpu.driver].filter(Boolean).join(" · "))
  if (gpu.link && !gpu.integrated) parts.push(gpu.link)
  return parts.join(" · ")
}

// "1920 of 2100 MHz · 263 of 340 W · fan 53%". An APU's amdgpu power sensor
// reads the whole package, so integrated GPUs leave power out.
function gpuDetail(gpu) {
  var parts = []
  if (gpu.clock !== undefined)
    parts.push(Math.round(gpu.clock) + (gpu.maxClock ? " of " + Math.round(gpu.maxClock) : "") + " MHz")
  if (gpu.power !== undefined && !gpu.integrated)
    parts.push(Math.round(gpu.power) + (gpu.powerLimit ? " of " + Math.round(gpu.powerLimit) : "") + " W")
  if (gpu.fan !== undefined) parts.push("fan " + Math.round(gpu.fan) + "%")
  else if (gpu.fanRpm) parts.push("fan " + Math.round(gpu.fanRpm) + " rpm")
  return parts.join(" · ")
}

// Binary size with a short unit: "100 MiB", "18.5 GiB", "466 GiB", "1.8 TiB".
// Values from GiB up keep one decimal below 100.
function size(bytes) {
  var units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"]
  var value = Math.max(0, Number(bytes) || 0)
  var unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return (unit < 3 || value >= 100 ? Math.round(value) : value.toFixed(1)) + " " + units[unit]
}

var transports = { nvme: "NVMe", sata: "SATA", ata: "ATA", sas: "SAS", usb: "USB",
  mmc: "MMC", virtio: "VirtIO", scsi: "SCSI", iscsi: "iSCSI", fc: "FC" }

// "block-device millidegrees" lines from /sys/block/*/device/hwmon*.
function driveTemperatures(text) {
  var result = {}
  String(text).split("\n").forEach(function(line) {
    var match = /^(\S+)\s+(\d+)\s*$/.exec(line)
    if (match && Number(match[2]) > 0 && result[match[1]] === undefined)
      result[match[1]] = Number(match[2]) / 1000
  })
  return result
}

function mountpoints(node) {
  var list = node.mountpoints || (node.mountpoint !== undefined ? [node.mountpoint] : [])
  return list.filter(function(mount) { return typeof mount === "string" && mount !== "" })
}

// Every filesystem on a drive, looking through partitions, LUKS and LVM.
// Mounted ones carry usage; the rest are listed by name, type and size.
function collect(node, drive) {
  var mounts = mountpoints(node)
  var children = node.children || []
  var paths = mounts.filter(function(mount) { return mount.charAt(0) === "/" })
  if (paths.length > 0 && Number(node.fssize) > 0) {
    drive.filesystems.push({
      mounts: paths,
      device: node.name,
      fstype: node.fstype || "",
      total: Number(node.fssize),
      used: Math.max(0, Number(node.fsused) || 0)
    })
  } else if (mounts.indexOf("[SWAP]") >= 0) {
    drive.swap.push({ device: node.name, size: Number(node.size) || 0 })
  } else if (children.length === 0 && node.fstype) {
    drive.unmounted.push({
      device: node.name,
      fstype: node.fstype,
      label: node.label || "",
      size: Number(node.size) || 0
    })
  }
  children.forEach(function(child) { collect(child, drive) })
}

// `lsblk -J -b` output plus per-drive temperatures, one entry per physical
// drive. The drive holding / comes first, then drives with mounts, by name.
function drives(json, temperatureText) {
  var data
  try {
    data = JSON.parse(String(json || ""))
  } catch (error) {
    return []
  }
  var temperatures = driveTemperatures(temperatureText)
  var result = []
  ;(data && data.blockdevices || []).forEach(function(node) {
    if (node.type !== "disk" || /^(zram|ram|loop)/.test(node.name)) return
    var drive = {
      node: node,
      name: node.name,
      model: String(node.model || "").trim(),
      transport: transports[node.tran] || String(node.tran || "").toUpperCase(),
      removable: node.rm === true || node.rm === "1",
      rotational: node.rota === true || node.rota === "1",
      size: Number(node.size) || 0,
      temperature: temperatures[node.name] !== undefined ? temperatures[node.name] : -1,
      filesystems: [],
      swap: [],
      unmounted: []
    }
    collect(node, drive)
    delete drive.node
    drive.system = drive.filesystems.some(function(fs) { return fs.mounts.indexOf("/") >= 0 })
    result.push(drive)
  })
  return result.sort(function(a, b) {
    if (a.system !== b.system) return a.system ? -1 : 1
    var aMounted = a.filesystems.length > 0, bMounted = b.filesystems.length > 0
    if (aMounted !== bMounted) return aMounted ? -1 : 1
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  })
}

// "NVMe · SSD · 1.8 TiB" under the drive's model name.
function driveSummary(drive) {
  var parts = []
  if (drive.removable) parts.push("Removable")
  if (drive.transport) parts.push(drive.transport)
  parts.push(drive.rotational ? "HDD" : "SSD")
  parts.push(size(drive.size))
  parts.push(drive.name)
  return parts.join(" · ")
}

// "16.8 GiB of 19.5 GiB · ext4 · nvme0n1p6"
function filesystemDetail(fs) {
  var parts = [size(fs.used) + " of " + size(fs.total)]
  if (fs.fstype) parts.push(fs.fstype)
  parts.push(fs.device)
  return parts.join(" · ")
}

// "nvme0n1p3 ntfs “Windows” 1.7 TiB, sdb1 ntfs 466 GiB"
function unmountedList(drive) {
  return drive.unmounted.map(function(part) {
    return part.device + " " + part.fstype
      + (part.label ? " \u201c" + part.label + "\u201d" : "") + " " + size(part.size)
  }).join(", ")
}

function swapList(drive) {
  return drive.swap.map(function(part) { return part.device + " " + size(part.size) }).join(", ")
}

// "3d 4h", "5h 12m" or "9m": two units are enough for an uptime.
function uptime(text) {
  var seconds = Number(text.trim().split(/\s+/)[0])
  if (!text.trim() || !isFinite(seconds) || seconds < 0) return ""
  var minutes = Math.floor(seconds / 60)
  var days = Math.floor(minutes / 1440)
  var hours = Math.floor(minutes / 60) % 24
  if (days) return days + "d " + hours + "h"
  if (hours) return hours + "h " + (minutes % 60) + "m"
  return minutes + "m"
}

if (typeof module !== "undefined") {
  module.exports = {
    sections: sections,
    cpuSample: cpuSample,
    cpuUsage: cpuUsage,
    memory: memory,
    loadAverage: loadAverage,
    cpuTemperature: cpuTemperature,
    cpuInfo: cpuInfo,
    cpuSummary: cpuSummary,
    ghz: ghz,
    averageFrequency: averageFrequency,
    memoryModules: memoryModules,
    memorySummary: memorySummary,
    gpuList: gpuList,
    nvidiaQuery: nvidiaQuery,
    gpuReadings: gpuReadings,
    gpus: gpus,
    gpuSummary: gpuSummary,
    gpuDetail: gpuDetail,
    size: size,
    driveTemperatures: driveTemperatures,
    drives: drives,
    driveSummary: driveSummary,
    filesystemDetail: filesystemDetail,
    unmountedList: unmountedList,
    swapList: swapList,
    uptime: uptime
  }
}
