# Google Play 上架资料

在 Play Console 里填表时对照用。规则核实日期：2026-11-20（Play Console 帮助）。

## 安装包

- `bin/android --aab` → `src-tauri/gen/android/app/build/outputs/bundle/universalRelease/app-universal-release.aab`
- 版本 1.1.0（versionCode 1001000），只有 arm64，targetSdk 37。
- 上传前用 `bin/android --aab` 重新打包（2026-11-20 那次打的包还没有法文）。
- **签名：用我们自己的钥匙（她选的 B，2026-11-20 从 A 改过来）。** 多平台发布（网站、GitHub、开源商店 + Google Play）必须所有渠道同一个签名，用户才能换渠道更新。
  创建应用、第一次上传前，在「应用签名」里选**使用自己的应用签名密钥**（不是默认的「由 Google 生成」），按 Play Console 给的步骤（PEPK 工具）把 `release.jks` 里的钥匙加密上传给 Google。这一步只能在第一次发布前做。
  好处：她手机上现在装的版本可以直接从商店更新，不用卸载。
  钥匙绝不能外泄，也绝不能丢（丢了就再也不能更新）：备份见 `doc/admin.md`。
- 每次上传都要更高的版本号：三个文件一起改（`Cargo.toml`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`）。

## 商店信息（主要语言：中文（简体）zh-CN；另加 English (United States) en-US、Français (France) fr-FR）

| | 中文 | English | Français |
|---|---|---|---|
| 应用名称（≤30） | 月韵 - 简单私密的经期记录 | Yueyun: Private Period Tracker | Yueyun : calendrier menstruel |
| 简短说明（≤80） | 记录月经，看清周期变化，预测下次经期。记录只在你自己的设备上。 | Follow your menstrual cycle and know when your next period is due, privately. | Suivez votre cycle menstruel et vos prochaines règles, en toute confidentialité. |

法文的商店文字要请 Valentin 审过再填。（2026-12-09：下面的英文、法文已填进 Play Console 并送审；中文完整说明的「多设备同步」一条照英文意思改了，也已送审。）
2026-12-07 Valentin 审了名称、简短说明和同步/隐私两段：法文用「calendrier menstruel」（「règles」单独用有歧义，不要以「noter vos règles」开头），「privé」太重，用「personnel」；英文名称不变；不说「我们的服务器」（月韵根本没有服务器）。

### 完整说明（中文）

```
月韵是一个简单、私密的经期记录工具。打开就能记录，不需要注册账号。

• 今日：现在是周期的第几天、处在哪个阶段、离下次月经还有几天。
• 记录：在日历上选择月经开始和结束的日期，预测会自动更新。
• 年度预测：根据你的记录，预测未来一年的月经，并给出可能的范围。
• 阶段：根据你的记录，看出月经规律的变化（参考国际通用的 STRAW+10 分期标准）。
• 就医提醒：根据你记录的月经日期，当周期短于 21 天、经期超过 7 天，或停经一年后又来月经时，提醒你咨询医生（标准参考美国妇产科医师学会 ACOG）。
• 周期知识：每个阶段的激素变化、常见感受和生活小贴士，可在设置中选择显示或隐藏。
• 多设备同步：配对后，只要两台设备都打开月韵，记录就会自动同步，直接从一台设备传到另一台，全程加密。月韵没有服务器，也没有账号：只有你的设备能读到你的记录。
• 中文、英文、法文界面。

隐私：你的记录只保存在你自己的设备上。没有账号，没有广告，没有统计追踪，我们收不到你的任何记录。

请注意：月韵只是记录工具，不是医疗器械，不做诊断，不能用来避孕。月经周期和经期天数都可能受各种因素影响而变化，预测仅供参考。应用仅根据你记录的月经日期进行就医提醒，无法发现所有需要就医的情况（例如出血量的变化）；如对健康有任何疑问，请咨询医疗专业人员。
```

### Full description (English)

```
Yueyun is a simple, private period tracker. Open it and record: no account needed.

• Today: your menstrual cycle day, your phase, and how many days until your next period.
• Records: pick the start and end dates of each period on the calendar; the forecast updates by itself.
• Yearly forecast: your periods over the next twelve months, with a possible range, estimated from your records.
• Stage: changes in the pattern of your periods, read from your records (based on the international STRAW+10 staging criteria).
• Doctor reminders: based on the period dates you record, a reminder to see a doctor when a cycle is shorter than 21 days, a period lasts more than 7 days, or a period comes after a year without one (thresholds from the American College of Obstetricians and Gynecologists, ACOG).
• Cycle knowledge: the hormone changes, how you may feel, and everyday tips for each phase; show or hide it in Settings.
• Sync between devices: once paired, your records sync by themselves whenever Yueyun is open on both devices, straight from one device to the other and encrypted end to end. Yueyun has no server and no account: only your devices can read your records.
• Chinese, English and French interface.

Privacy: your records stay on your own devices. No account, no ads, no analytics; no one but you ever receives them.

Please note: Yueyun is only a tracking tool. It is not a medical device, does not make a diagnosis, and must not be used for contraception. Cycle length and period length can change for many reasons: the forecast is for information only. The doctor reminders are based only on the period dates you record and cannot detect every situation that needs medical care (for example, changes in how heavy the bleeding is). For any question about your health, see a health professional.
```

### Description complète (français)

```
Yueyun est un calendrier menstruel simple et personnel. Ouvrez l’application et notez : aucun compte n’est nécessaire.

• Aujourd’hui : votre jour du cycle menstruel, votre phase et le nombre de jours avant vos prochaines règles.
• Relevés : choisissez sur le calendrier la date de début et de fin de vos règles ; les prévisions se mettent à jour toutes seules.
• Prévisions de l’année : vos règles des douze prochains mois, avec une fourchette possible, estimées à partir de vos relevés.
• Stade : l’évolution de la régularité de vos règles, d’après vos relevés (selon la classification internationale STRAW+10).
• Rappels de consultation : d’après les dates de règles que vous notez, un rappel de consulter un médecin quand un cycle dure moins de 21 jours, que des règles durent plus de 7 jours, ou que des règles reviennent après un an sans règles (seuils du Collège américain des obstétriciens et gynécologues, ACOG).
• Connaissances du cycle : l’évolution des hormones, les ressentis fréquents et des astuces pour chaque phase ; à afficher ou masquer dans les Réglages.
• Synchronisation entre appareils : une fois vos appareils associés, il suffit que Yueyun soit ouverte sur les deux pour que vos relevés se synchronisent tout seuls, directement d’un appareil à l’autre et chiffrés de bout en bout. Yueyun n’a ni serveur ni compte : seuls vos appareils peuvent lire vos relevés.
• Interface en chinois, en anglais et en français.

Confidentialité : vos relevés restent sur vos propres appareils. Pas de compte, pas de publicité, pas de mesure d’audience ; personne d’autre que vous ne les reçoit.

À noter : Yueyun n’est qu’une application de suivi. Ce n’est pas un dispositif médical : elle ne pose aucun diagnostic et ne doit pas être utilisée comme moyen de contraception. La durée du cycle et la durée des règles peuvent varier pour de nombreuses raisons : la prévision est donnée à titre indicatif. Les rappels de consultation reposent uniquement sur les dates de règles que vous notez et ne peuvent pas détecter toutes les situations qui nécessitent des soins (par exemple un changement d’abondance des saignements). Pour toute question sur votre santé, consultez un professionnel de santé.
```

## 图片（`doc/play/`）

| 项目 | 文件 | 规格 |
|---|---|---|
| 应用图标 | `icon-512.png` | 512×512 PNG，满幅方形（Google 自己加圆角） |
| 置顶大图 | `feature-zh.png` / `feature-en.png` / `feature-fr.png` | 1024×500 |
| 手机截图 | `zh-1-today.png`、`zh-2-calendar.png`、`zh-3-predicted-day.png`、`zh-4-records.png`、`zh-5-sync.png`，`en-…`、`fr-…` 同 | 1080×1920（9:16），合成记录 |

截图重新生成：`python3 frontend/e2e/store_shots.py --out DIR`（先 `npm run build` + `cargo build --release`）。
大图：`cd doc/play && python3 feature.py`。

## 商店设置

- 应用类别：**健康与健身**（Health & Fitness）。
- 联系邮箱：`yueyun@0k.io`；网站：`https://yueyun.0k.io`。
- 隐私政策网址：`https://yueyun.0k.io/privacy/`
- 免费；无广告（「包含广告」：否）。

## 「应用内容」各表的答案

- **隐私政策**：`https://yueyun.0k.io/privacy/`
- **广告**：不含广告。
- **应用访问权限**：所有功能都无需登录、无需特殊权限即可使用。
- **目标受众**：**13 岁以上**（13–15、16–17、18+）。不选 13 岁以下（否则要遵守「家庭」政策，严格得多）。
- **内容分级问卷**：类别选「全部其他应用类型」（不是游戏）；暴力、性、粗俗语言、受管制物品、赌博：全部「否」；用户之间互动 / 分享位置 / 购买数字商品：「否」。
- **数据安全**：「是否收集或分享任何必需的用户数据类型？」→ **否**。
  理由（Google 的规定）：只在设备上处理的数据不算收集；端到端加密、只有收发双方能读的数据也不算。月韵的记录只在设备上；设备间同步经 iroh 端到端加密，中继服务器读不到。
  可以讨论的一点：同步时 n0 的公共中继和地址查询服务会看到设备的网络地址（IP）和设备的随机公钥；这不是 Google 表里的「用户数据类型」中我们收集的东西（我们没有服务器），隐私政策里已写明。
- **健康类应用声明**：选「**经期追踪**」（Period Tracking）。不是医疗器械类。
- **政府应用 / 金融功能 / 新闻应用**：都「否」。

## 正式上架前：封闭测试（个人账号必须）

- 2023-11-13 以后开的个人账号：封闭测试至少 **12 人**，**连续 14 天** opt-in，然后在「信息中心」申请正式版。
- 测试者要有 Android 手机和 Google 账号；用测试链接加入后从 Play 商店安装。
- 申请正式版时要回答关于测试情况的问题（测试者的反馈、做了哪些改进）：测试期间记下反馈。
