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

- **Today · 今日**: cycle day, phase, days until the next period.
  周期第几天、所处阶段、离下次月经还有几天。
- **Calendar · 日历**: recorded, predicted and possible period days;
  record a start or an end on any past day; the list of your records.
  实际、预计和可能的经期日子；在日历上记录开始、结束；记录列表。
- **Yearly forecast · 年度预测**, with a possible range.  附可能范围。
- **Stage · 阶段**: changes in the pattern of your periods, read from
  your records (STRAW+10 bleeding criteria).
  根据记录看出月经规律的变化（参考 STRAW+10 标准）。
- **Doctor reminders · 就医提醒** when the records show certain bleeding
  patterns.  记录中出现某些出血情况时提醒咨询医生。
- **Sync between your devices · 多设备同步**: pair them with a QR code;
  they sync directly, end-to-end encrypted, while Yueyun is open on both.
  扫码配对；两台都打开月韵时直接同步，全程加密。
- Chinese, English and French.  中文、英文、法文界面。

Yueyun is a tracking tool, not a medical device: it makes no diagnosis
and must not be used for contraception.
月韵只是记录工具，不是医疗器械，不做诊断，不能用来避孕。

## Install · 安装

- **Website · 网站**: <https://yueyun.0k.io>
- **GitHub Releases**: the APK of each version · 每个版本的安装包
- **Google Play**: coming soon · 即将上架

All three are signed with the same key: you can switch from one to
another and keep your records.
三个渠道的安装包签名相同，可以互相升级，记录不会丢失。

Privacy policy · 隐私政策: <https://yueyun.0k.io/privacy/>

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

## License · 许可

Copyright © 2026 Sunny Huang.

Yueyun is free software: you can redistribute it and/or modify it under
the terms of the GNU General Public License, version 3, as published by
the Free Software Foundation.  It is distributed in the hope that it will
be useful, but WITHOUT ANY WARRANTY.  See [`LICENSE`](LICENSE).

月韵是自由软件，以 GNU GPL 第 3 版发布：可以免费使用、研究、修改和再发布，
但发布修改后的版本时，也必须以同样的许可公开源代码。
