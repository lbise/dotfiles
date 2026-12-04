#!/usr/bin/env node
// Pure logic of the Quickshell System widget. Run: node scripts/tests/test-system-stats-model.js
"use strict"

const assert = require("node:assert/strict")
const path = require("node:path")
const Model = require(path.join(__dirname, "../../dot/.config/quickshell/leo-shell/SystemStatsModel.js"))

const GiB = 1073741824

function lsblk(devices) {
  return JSON.stringify({ blockdevices: devices })
}

function part(name, extra) {
  return Object.assign({ name: name, type: "part", size: 10 * GiB, fstype: "ext4", mountpoints: [null] }, extra)
}

const tests = {
  "probe output splits into sections"() {
    assert.deepEqual(Model.sections("a\n---\nb\n---\n{\"x\": \"---\"}\n---\nc", 3),
      ["a", "b", "{\"x\": \"---\"}\n---\nc"])
    assert.deepEqual(Model.sections("a\n---\n---\n{}", 3), ["a", "", "{}"])
    assert.deepEqual(Model.sections("", 3), ["", "", ""])
  },

  "hwmon temperature picks the cpu sensor"() {
    assert.equal(Model.cpuTemperature("nvme 47850\namdgpu 47000\nk10temp 61875\nacpitz 16800\n"), 61.875)
    assert.equal(Model.cpuTemperature("amdgpu 47000"), -1)
  },

  "lscpu describes the processor, nested or flat"() {
    const nested = JSON.stringify({ lscpu: [
      { field: "CPU(s):", data: "16" },
      { field: "Model name:", data: "AMD Ryzen 7 7800X3D 8-Core Processor", children: [
        { field: "Core(s) per socket:", data: "8" },
        { field: "Socket(s):", data: "1" },
        { field: "CPU max MHz:", data: "5053.3770" }
      ] },
      { field: "Caches (sum of all):", data: null, children: [{ field: "L3:", data: "96 MiB (1 instance)" }] },
      { field: "L3 cache:", data: "96 MiB (1 instance)" }
    ] })
    const info = Model.cpuInfo(nested)
    assert.deepEqual(info, { model: "AMD Ryzen 7 7800X3D", cores: 8, threads: 16, maxMhz: 5053.377, l3: "96 MiB" })
    assert.equal(Model.cpuSummary(info), "8C / 16T · 96 MiB L3 · up to 5.05 GHz")

    const flat = Model.cpuInfo(JSON.stringify({ lscpu: [
      { field: "CPU(s):", data: "4" },
      { field: "Model name:", data: "Intel(R) Core(TM) i5-6500 CPU @ 3.20GHz" },
      { field: "Core(s) per socket:", data: "4" }
    ] }))
    assert.equal(flat.model, "Intel Core i5-6500")
    assert.equal(Model.cpuSummary(flat), "4C / 4T")
    assert.equal(Model.cpuInfo("not json"), null)
    assert.equal(Model.averageFrequency("4000000\n5000000\n\n"), 4500)
  },

  "udev dmi properties describe the memory modules"() {
    const dimm = (n, extra) => Object.entries(Object.assign({
      SIZE: 16 * GiB, TYPE: "DDR5", CONFIGURED_SPEED_MTS: "6000", SPEED_MTS: "6000",
      MANUFACTURER: "G.SKILL", PART_NUMBER: "F5-6000J3038F16G"
    }, extra)).map(([k, v]) => `MEMORY_DEVICE_${n}_${k}=${v}`).join("\n")
    const empty = n => `MEMORY_DEVICE_${n}_PRESENT=0\nMEMORY_DEVICE_${n}_TYPE=Unknown`
    const text = ["MEMORY_ARRAY_MAX_CAPACITY=1", empty(0), dimm(1), empty(2), dimm(3)].join("\n")
    assert.equal(Model.memorySummary(Model.memoryModules(text)),
      "2 × 16 GiB DDR5-6000 · 2 of 4 slots\nG.SKILL F5-6000J3038F16G")

    const mixed = [dimm(0), dimm(1, { SIZE: 8 * GiB, MANUFACTURER: "Unknown", PART_NUMBER: "Unknown", TYPE: "Unknown" })].join("\n")
    assert.equal(Model.memorySummary(Model.memoryModules(mixed)),
      "1 × 16 GiB DDR5-6000 · 2 of 2 slots\nG.SKILL F5-6000J3038F16G\n1 × 8 GiB 6000 MT/s")
    assert.equal(Model.memoryModules(""), null)
    assert.equal(Model.memorySummary(null), "")
  },

  "gpus merge lspci, sysfs and nvidia-smi, discrete first"() {
    const list = Model.gpuList([
      "0000:10:00.0|amdgpu|0|16.0 GT/s PCIe|16|0x1002||10:00.0 \"VGA compatible controller\" "
        + "\"Advanced Micro Devices, Inc. [AMD/ATI]\" \"Raphael [Radeon 610M]\" -rcb -p00 "
        + "\"Gigabyte Technology Co., Ltd\" \"Device d000\"",
      "0000:01:00.0|nvidia|1|16.0 GT/s PCIe|16|0x10de||01:00.0 \"VGA compatible controller\" "
        + "\"NVIDIA Corporation\" \"GA102 [GeForce RTX 3080]\" -ra1 -p00 \"ASUSTeK Computer Inc.\" \"Device 87b0\"",
      "0000:03:00.0|amdgpu|1|32.0 GT/s PCIe|16|0x1002|1|",
      ""
    ].join("\n"))
    assert.equal(list.length, 3)
    assert.equal(list[0].integrated, true)
    assert.equal(list[2].integrated, false)
    assert.equal(list[2].vendor, "AMD")

    const readings = Model.gpuReadings([
      "slot 0000:10:00.0", "gpu_busy_percent 12", "mem_info_vram_total 536870912",
      "mem_info_vram_used 26843545", "temp1_input 50000", "power1_input 32460000", "freq1_input 600000000",
      "slot 0000:01:00.0", "slot 0000:03:00.0", "mem_info_vram_total 17179869184"
    ].join("\n"), "00000000:01:00.0, NVIDIA GeForce RTX 3080, 620.73.04, 10240, 4922, 95, 58, 262.97, 340.00, 1920, 2100, [N/A]\n")
    const [radeon, rtx, igpu] = Model.gpus(list, readings)

    assert.equal(rtx.name, "GeForce RTX 3080")
    assert.equal(rtx.vramTotal, 10 * GiB)
    assert.equal(rtx.busy, 0.95)
    assert.equal(rtx.fan, undefined)
    assert.equal(Model.gpuSummary(rtx), "ASUS · NVIDIA 620.73.04 · PCIe 4.0 x16")
    assert.equal(Model.gpuDetail(rtx), "1920 of 2100 MHz · 263 of 340 W")
    assert.equal(radeon.slot, "0000:03:00.0")
    assert.equal(Model.gpuSummary(radeon), "AMD · amdgpu · PCIe 5.0 x16")
    assert.equal(igpu.name, "Radeon 610M")
    assert.equal(igpu.temperature, 50)
    assert.equal(igpu.busy, 0.12)
    assert.equal(Model.gpuSummary(igpu), "Integrated · AMD · amdgpu")
    assert.equal(Model.gpuDetail(igpu), "600 MHz")
  },

  "sizes pick a readable unit"() {
    assert.equal(Model.size(100 * 1048576), "100 MiB")
    assert.equal(Model.size(19.5 * GiB), "19.5 GiB")
    assert.equal(Model.size(466 * GiB), "466 GiB")
    assert.equal(Model.size(2000398934016), "1.8 TiB")
  },

  "every drive lists its mounts, swap and unmounted partitions"() {
    const json = lsblk([
      { name: "sda", type: "disk", size: 500 * GiB, model: "Samsung SSD 850 EVO 500GB", tran: "sata",
        rota: false, rm: false, mountpoints: [null], children: [
          part("sda1", { mountpoints: ["/mnt/data"], fssize: 400 * GiB, fsused: 100 * GiB })
        ] },
      { name: "sdb", type: "disk", size: 500 * GiB, model: "Old", tran: "sata", rota: true, rm: false,
        mountpoints: [null], children: [part("sdb1", { fstype: "ntfs", label: "New Volume" })] },
      { name: "zram0", type: "disk", size: 4 * GiB, fstype: "swap", mountpoints: ["[SWAP]"] },
      { name: "nvme0n1", type: "disk", size: 2000 * GiB, model: "CT2000P5PSSD8", tran: "nvme",
        rota: false, rm: false, mountpoints: [null], children: [
          part("nvme0n1p1", { fstype: "vfat", size: 100 * 1048576 }),
          part("nvme0n1p2", { fstype: null }),
          part("nvme0n1p5", { mountpoints: ["/"], fssize: 20 * GiB, fsused: 15 * GiB }),
          part("nvme0n1p6", { fstype: "swap", mountpoints: ["[SWAP]"], size: 8 * GiB }),
          part("nvme0n1p7", { fstype: "btrfs", mountpoints: ["/home", "/var/log"], fssize: 100 * GiB, fsused: 50 * GiB })
        ] }
    ])
    const drives = Model.drives(json, "nvme0n1 47850\n")

    assert.deepEqual(drives.map(d => d.name), ["nvme0n1", "sda", "sdb"])
    const [nvme, sda, sdb] = drives
    assert.equal(nvme.temperature, 47.85)
    assert.equal(sda.temperature, -1)
    assert.deepEqual(nvme.filesystems.map(fs => fs.mounts), [["/"], ["/home", "/var/log"]])
    assert.equal(Model.filesystemDetail(nvme.filesystems[0]), "15.0 GiB of 20.0 GiB · ext4 · nvme0n1p5")
    assert.equal(Model.swapList(nvme), "nvme0n1p6 8.0 GiB")
    assert.equal(Model.unmountedList(nvme), "nvme0n1p1 vfat 100 MiB")
    assert.equal(Model.driveSummary(nvme), "NVMe · SSD · 2.0 TiB · nvme0n1")
    assert.equal(Model.driveSummary(sdb), "SATA · HDD · 500 GiB · sdb")
    assert.equal(sda.filesystems[0].mounts[0], "/mnt/data")
    assert.equal(Model.unmountedList(sdb), "sdb1 ntfs \u201cNew Volume\u201d 10.0 GiB")
  },

  "filesystems behind LUKS and LVM belong to the drive"() {
    const json = lsblk([
      { name: "nvme0n1", type: "disk", size: 512 * GiB, tran: "nvme", rm: "1", rota: "0", children: [
        part("nvme0n1p2", { fstype: "crypto_LUKS", children: [
          { name: "root", type: "crypt", size: 500 * GiB, fstype: "ext4", mountpoint: "/", fssize: 490 * GiB, fsused: 10 * GiB }
        ] })
      ] }
    ])
    const [drive] = Model.drives(json, "")
    assert.equal(drive.system, true)
    assert.equal(drive.removable, true)
    assert.deepEqual(drive.filesystems.map(fs => fs.device), ["root"])
    assert.deepEqual(drive.unmounted, [])
    assert.equal(Model.driveSummary(drive), "Removable · NVMe · SSD · 512 GiB · nvme0n1")
  },

  "bad lsblk output yields no drives"() {
    assert.deepEqual(Model.drives("", ""), [])
    assert.deepEqual(Model.drives("{oops", ""), [])
  }
}

let failed = 0
for (const [name, test] of Object.entries(tests)) {
  try {
    test()
  } catch (error) {
    failed++
    console.error(`FAIL: ${name}\n${error.message}`)
  }
}
if (failed) process.exit(1)
console.log(`PASS: ${Object.keys(tests).length} system stats model tests`)
