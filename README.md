# Yueyun (月韵)

A simple, private period tracker for Android.  Record the start and the
end of your periods; Yueyun shows where you are in your cycle today and
forecasts your next periods.  Your records stay on your own devices: no
account, no server, no ads, no analytics.

一个简单、私密的经期记录 App（Android）。记下月经开始和结束的日期，
月韵告诉你今天处在周期的哪个阶段，并预测接下来的月经。记录只保存在你自己的设备上：
没有账号，没有服务器，没有广告，没有统计追踪。

<p>
<img src="doc/play/en-1-today.png" width="180" alt="Today">
<img src="doc/play/en-2-calendar.png" width="180" alt="Calendar">
<img src="doc/play/en-4-records.png" width="180" alt="Records">
<img src="doc/play/zh-1-today.png" width="180" alt="今日">
</p>

## Features · 功能

- **Today**: your cycle day, your phase, and how many days until your next period.\
  **今日**：现在是周期的第几天、处在哪个阶段、离下次月经还有几天。
- **Calendar**: recorded, predicted and possible period days; record the start and end of a period, undo the latest, add past periods; the list of your records.\
  **日历**：实际、预计和可能的经期日子；记录经期的开始、结束，撤销最近一次，补记以前的经期；记录列表。
- **Yearly forecast**: your periods over the next twelve months, with a possible range.\
  **年度预测**：未来一年的月经，并给出可能的范围。
- **Stage**: changes in the pattern of your periods, read from your records (STRAW+10 bleeding criteria).\
  **阶段**：根据你的记录，看出月经规律的变化（参考 STRAW+10 标准）。
- **Doctor reminders**: based on the period dates you record, a reminder to see a doctor when a cycle is shorter than 21 days, a period lasts more than 7 days, or a period comes after a year without one (thresholds from the [American College of Obstetricians and Gynecologists, ACOG](https://www.acog.org/womens-health/faqs/abnormal-uterine-bleeding)).\
  **就医提醒**：根据你记录的月经日期，当周期短于 21 天、经期超过 7 天，或停经一年后又来月经时，提醒你咨询医生（标准参考[美国妇产科医师学会 ACOG](https://www.acog.org/womens-health/faqs/abnormal-uterine-bleeding)）。
- **Sync between your devices**: pair them with a QR code; they sync directly, end-to-end encrypted, whenever Yueyun is open on both.\
  **多设备同步**：扫码配对；两台都打开月韵时直接同步，全程加密。
- **Backup and restore**: save a `data.json` backup on your phone and restore it when needed.\
  **备份与恢复**：把记录保存为手机上的 `data.json` 备份，需要时再恢复。
- **Languages**: Chinese, English and French.\
  **语言**：中文、英文、法文界面。

Yueyun is a tracking tool, not a medical device: it makes no diagnosis and must not be used for contraception.\
月韵只是记录工具，不是医疗器械，不做诊断，不能用来避孕。

## Install · 安装

- **Website**: <https://yueyun.0k.io>\
  **网站**：<https://yueyun.0k.io>
- **GitHub Releases**: the APK of each version.\
  **GitHub Releases**：每个版本的安装包。
- **Obtainium**: add `https://github.com/sunnyhuang0k/yueyun` to install Yueyun from GitHub and get new versions automatically.\
  **Obtainium**：添加 `https://github.com/sunnyhuang0k/yueyun`，就能从 GitHub 安装月韵，有新版本时自动更新。
- **Google Play**: coming soon.\
  **Google Play**：即将上架。

All three are signed with the same key: you can switch from one to another and keep your records.\
三个渠道的安装包签名相同，可以互相升级，记录不会丢失。

Privacy policy: <https://yueyun.0k.io/privacy/>\
隐私政策：<https://yueyun.0k.io/privacy/>

## Build

One code base: a Rust (axum) server and a Vue 3 + TypeScript interface,
wrapped for Android with Tauri 2 (`src-tauri/`).  The architecture is
described in [`AGENTS.md`](AGENTS.md).

```sh
(cd frontend && npm install && npm run build)
cargo build --release
yueyun-ng --data-dir ~/.local/share/yueyun-ng    # http://127.0.0.1:7601
```

`bin/dev` starts the server and the Vite dev server with live reload
(http://127.0.0.1:7600).  `bin/android` builds the Android app; its
header lists the tools it needs (JDK 21, Android SDK + NDK, `cargo-tauri`).
Yueyun supports Android 9 and later.  A release APK or AAB contains both
64-bit (`arm64-v8a`) and 32-bit (`armeabi-v7a`) ARM libraries.

```sh
bin/android --release --no-install  # signed universal APK
bin/android --aab                   # signed universal Play bundle
```

| Option | Default | Meaning |
|---|---|---|
| `--addr` | `127.0.0.1:7601` | address to listen on |
| `--data-dir` | (required) | directory holding the records |
| `-v` / `-vv` / `-vvv` | | more logging |

## Tests

```sh
cargo test
(cd frontend && npm test && npm run typecheck)
```

## How Yueyun is made · 月韵是怎么做出来的

What Yueyun does and how is decided by Sunny Huang; the code is written by an AI assistant, Claude. She checks, reviews and tests every version. Future updates and maintenance will be done the same way, by her together with AI.

月韵做什么、如何做，都由 Sunny Huang 决定；代码由 AI 助手 Claude 编写。她检查、审核并测试每一个版本。以后的更新和维护，也由她和 AI 合作完成。

## License · 许可

Copyright © 2026 Sunny Huang.

Yueyun is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License, version 3, as published by
the Free Software Foundation.  It is distributed in the hope that it will
be useful, but WITHOUT ANY WARRANTY.  See [`LICENSE`](LICENSE).

月韵是自由软件，以 GNU GPL 第 3 版发布：可以免费使用、研究、修改和再发布，
但发布修改后的版本时，也必须以同样的许可公开源代码。
