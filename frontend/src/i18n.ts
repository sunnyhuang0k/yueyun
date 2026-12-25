// Interface texts, one table per language (zh, en, fr).  Program code never holds
// display text: adding a language means adding a table here (a missing
// key is a type error thanks to `satisfies`).  The phase knowledge
// (hormones, symptoms…) is data and comes from `api/phases`.

import { ref } from 'vue';
import { ApiError } from './api';
import { formatDay } from './dates';
import type { Confidence, Lang, Localized, LocalizedList, PhaseId, Refusal } from './types';

export const LANGS: readonly Lang[] = ['zh', 'en', 'fr'];

/** Each language written in itself, for the language switch. */
export const LANG_NAMES: Record<Lang, string> = { zh: '中文', en: 'EN', fr: 'FR' };

const MESSAGES = {
  zh: {
    appName: '月韵',
    language: '语言',
    screens: '页面',
    tabToday: '今日',
    tabCalendar: '日历',
    loading: '加载中…',
    retry: '重试',
    dismiss: '关闭提示',
    errorTitle: '出错了',
    networkError: '无法连接到应用服务',
    httpError: '服务器错误（{status}）',
    cancel: '取消',
    close: '关闭',
    nDays: '{n} 天',
    oneDay: '{n} 天',

    todayEmptyTitle: '还没有周期记录',
    todayEmptyText: '请先添加月经记录，才能分析当前周期阶段',
    addRecord: '添加记录',
    cycleDayN: '周期第 {n} 天',
    daysUntilNext: '距下次月经',
    daysLate: '月经已推迟',
    nextPeriod: '预计开始',
    nextPeriodWas: '原定开始',
    nextPeriodExpected: '预计',
    aboutDays: '约 {days}',
    ongoingHint: '经期进行中 — 结束时到「日历」点经期的最后一天，选「经期结束」。',
    progressTitle: '周期阶段进度',
    barMenstruation: '经期',
    barFollicular: '卵泡期',
    barOvulation: '排卵',
    barLuteal: '黄体期',
    lateNotice: '月经已推迟 {n} 天，如持续推迟建议关注',
    stageEarly: '围绝经期早期',
    stageLate: '围绝经期晚期',
    stagePost: '可能已经绝经',
    stageWhyEarly: '最近 {n} 个周期里，相邻两个周期长度相差 7 天以上的情况有 {k} 次。按照国际通用的 STRAW+10 分期标准，这是围绝经期早期的表现。',
    stageWhyLate: '最近一年里，有一次 {days} 天没有来月经（60 天以上）。按照 STRAW+10 分期标准，这是围绝经期晚期的表现。',
    stageWhyPost: '距离上一次月经已经 {days} 天，超过 12 个月。按照通常的标准，这可能表示已经绝经。',
    stageDisclaimer: '仅供参考，不是诊断。',
    stageAge: '你今年 {n} 岁。围绝经期通常在 40 多岁开始。',
    stageYoung: '你还不到 40 岁，出现这些变化也可能是其他原因造成的，建议咨询医生。',
    signsTitle: '建议咨询医生',
    signBleedingAfterMenopause: '已经 {days} 天（12 个月以上）没有月经，现在又出血了。',
    signFrequentPeriods: '最近一个周期只有 {days} 天（短于 21 天）。',
    signLongBleeding: '最近一次月经持续了 {days} 天（超过 7 天）。',
    signsWhy: '围绝经期月经变化很常见，多数原因并不严重，但出现这些情况应该请医生检查，查明原因。',
    signsUrgent: '绝经后又出血，一定要尽快就医。',
    signsAlso: '下面这些情况从记录里看不出来，出现时也应该看医生：',
    signsAlsoHeavy: '出血特别多：连续几个小时，每小时都要换卫生巾',
    signsAlsoBetween: '两次月经之间出血，或有点滴出血',
    signsAlsoSex: '性生活后出血',
    signsSource: '标准参考美国妇产科医师学会（ACOG）。仅供参考，不是诊断。',
    hormones: '激素变化',
    symptoms: '常见感受',
    relief: '小贴士',

    noRecords: '还没有记录 — 在「日历」上点经期的第一天，选「经期开始」',
    ongoing: '进行中',
    recordOngoingMeta: '等待经期结束',
    periodDays: '经期 {days}',
    cycleDays: '周期 {days}',
    addEndDate: '补填结束日期',
    edit: '编辑',
    delete: '删除',
    deleteConfirm: '确定要删除 {range} 这次经期吗？',
    moreActions: '{range} 的更多操作',
    dayRange: '{from} – {to}',
    formEditTitle: '修改周期记录',
    startDate: '开始日期',
    endDate: '结束日期',
    endEmptyHint: '进行中 · 经期结束时在「日历」上点最后一天，选「经期结束」。',
    saveEdit: '保存修改',
    saving: '保存中…',
    startRequired: '请填写开始日期',
    endBeforeStart: '结束日期不能早于开始日期',
    duplicateStart: '已有一条开始日期为 {date} 的记录',
    saveFailed: '保存失败：{message}',
    dataTitle: '备份与恢复',
    dataText: '把周期记录保存为备份文件，需要时再恢复',
    backupData: '备份数据',
    restoreData: '恢复数据',
    working: '处理中…',
    lastBackup: '上次备份：{date}',
    neverBackedUp: '还没有备份过',
    backupOk: '备份已保存：{name}',
    backupDateUnknown: '未知',
    restoreDate: '备份日期：{date}',
    restoreCounts: '备份里有 {backup} 条记录，手机里现在有 {current} 条。',
    restoreNewer: '注意：备份之后，手机里的记录有新增或改动，恢复后会丢失。',
    restoreReplaces: '恢复会替换手机里的周期记录，之后也会同步到配对设备。',
    restoreConfirm: '确认恢复',
    restoreOk: '已恢复 {n} 条记录',
    restoreFailed: '恢复失败：{message}',
    restoreBadFile: '这个文件不是月韵的备份，或者已经损坏。手机里的记录没有变。',
    backupFailed: '备份没有保存成功：{message}',
    decisionsTitle: '需要你确认',
    decisionsText: '两台设备在同步前改了同一条记录，请选择保留哪个版本',
    conflictTitle: '这条记录在两台设备上不一样',
    versionCurrent: '现在的',
    versionOther: '另一个',
    versionDeleted: '已删除',
    keepCurrent: '保留现在的',
    takeOther: '改用另一个',
    duplicateTitle: '同一次经期记录了两次',
    versionShown: '显示的',
    versionHidden: '另一条',
    keepShown: '保留显示的',
    keepHidden: '保留另一条',
    anotherDevice: '另一台设备',
    versionMadeBy: '{device}，{when}',

    confidenceHigh: '比较准',
    confidenceMedium: '大致',
    confidenceLow: '仅供参考',
    legendRange: '可能范围',
    forecastNote: '月经周期和经期天数都可能受压力、生病、年龄等影响而变化，预测仅供参考。',

    viewSwitch: '显示方式',
    viewMonth: '日历',
    viewList: '列表',
    listRecords: '记录',
    prevMonth: '上个月',
    nextMonth: '下个月',
    pickMonth: '选择月份',
    prevYear: '上一年',
    nextYear: '下一年',
    goToday: '今天',
    legendPeriod: '实际经期',
    legendPredictedPeriod: '预计经期',
    legendConfidence: '可信度',
    periodDayN: '经期第 {n} 天',
    predictedDayN: '预计经期第 {n} 天',
    possibleDay: '可能是经期',
    possibleDays: '可能范围：{range}',
    confidenceLevel: '可信度：{level}',
    startHere: '经期开始',
    startedThisDay: '经期从这一天开始',
    endedThisDay: '经期已在这一天结束',
    backfillHere: '补记经期',
    formAddTitle: '补记经期',
    saveAdd: '保存',
    backfillHint: '预测按你记录的日期计算。中间空着的月份会被当作一个很长的周期；如果只是忘了记，请尽量补齐。',
    endRequired: '请填写结束日期',
    endInFuture: '结束日期不能晚于今天',
    overlaps: '这些日子和已经记录的经期重叠',
    undo: '撤销',
    endHere: '经期结束',
    endMissing: '未填结束日期',

    settings: '设置',
    settingsSubtitle: '本机、配对设备与同步',
    save: '保存',
    saved: '已保存',
    thisDeviceTitle: '本机',
    profileTitle: '我的资料',
    profileText: '会同步到你的所有设备',
    birthLabel: '出生日期',
    birthHint: '用来计算你的年龄',
    ageYears: '{n} 岁',
    noBirth: '还没有填写出生日期',
    deviceName: '设备名称',
    deviceNameHint: '配对的设备上会显示这个名称',
    syncRelayOn: '同步已开启 · 已连接中继服务器',
    syncRelayOff: '同步已开启 · 尚未连接中继服务器',
    syncOff: '本机的同步未能启动',
    devicesTitle: '已配对设备',
    devicesText: '两台设备都打开应用时会互相同步，记录保存在每台设备上。',
    noDevices: '还没有配对的设备',
    lastSynced: '上次同步：{when}',
    neverSynced: '尚未同步',
    syncNow: '立即同步',
    syncing: '同步中…',
    syncWith: '与「{name}」立即同步',
    syncDone: '已与「{name}」同步',
    syncNothingNew: '已与「{name}」同步，没有新的变化',
    syncUnreachable: '无法连接「{name}」',
    unpair: '取消配对',
    unpairDevice: '取消配对「{name}」',
    unpairConfirm: '取消与「{name}」的配对？两台设备将不再同步，本机已有的记录会保留。',
    pairTitle: '配对新设备',
    pairHint: '在一台设备上显示配对码，在另一台设备上输入或扫描。两台设备都需要打开应用。',
    showCode: '显示配对码',
    codeLabel: '配对码',
    codeQr: '配对二维码',
    copy: '复制',
    copied: '已复制',
    copySelected: '已选中配对码，请手动复制',
    validMinutes: '还可使用 {n} 分钟',
    validLastMinute: '不到 1 分钟后失效',
    pairRequest: '要与「{name}」配对吗？',
    pairRequestText: '请确认这是你自己的设备，再点接受。',
    accept: '接受',
    refuse: '拒绝',
    pairedWith: '已与「{name}」配对',
    refusedHere: '已拒绝「{name}」的配对请求',
    codeExpired: '配对码已过期',
    showNewCode: '显示新的配对码',
    scanCode: '扫描配对码',
    scanHint: '把另一台设备上的二维码放进框里',
    noCameraPermission: '没有相机权限，无法扫码。可以在系统设置里允许，或者手动输入配对码',
    noCamera: '相机打不开（可能正被别的应用使用）。可以再试一次，或者手动输入配对码',
    enterCode: '输入配对码',
    enterCodeHint: '另一台设备上显示的配对码',
    pair: '配对',
    or: '或',
    joinWaiting: '正在等待另一台设备确认…',
    refusalExpired: '配对码已过期或已取消，请在另一台设备上重新显示配对码',
    refusalInvalid: '配对码不正确，请检查后重试',
    refusalBusy: '另一台设备正在处理其他配对请求，请稍后再试',
    refusalRefused: '另一台设备拒绝了配对',
    refusalNoAnswer: '另一台设备没有及时回应',
    unreachable: '无法连接另一台设备',
    relaysTitle: '网络与中继',
    relaysHint: '设备之间无法直接连接时，会经由中继服务器传送加密数据。',
    relaysDefault: 'n0 公共中继（默认）',
    relaysCustom: '我的中继服务器',
    relaysList: '中继服务器地址，每行一个',
    relaysRequired: '请至少填写一个中继服务器地址',
    aboutTitle: '关于月韵',
    aboutVersion: '版本 {version}',
    aboutPurpose: '月韵只是记录月经的工具，不能代替医生的诊断和建议，也不能用来避孕。',
    aboutPrivacy: '你的记录只保存在你自己的设备上，只在你配对的设备之间加密同步。我们收不到你的记录，也不收集任何数据。',
    privacyPolicy: '隐私政策',
    termsOfUse: '使用条款',
    knowledgeTitle: '周期知识',
    knowledgeText: '在今日页显示激素变化、常见感受和小贴士',
    showEarlier: '显示更早的记录（还有 {n} 条）',
  },
  en: {
    appName: 'Yueyun',
    language: 'Language',
    screens: 'Screens',
    tabToday: 'Today',
    tabCalendar: 'Calendar',
    loading: 'Loading…',
    retry: 'Retry',
    dismiss: 'Dismiss',
    errorTitle: 'Something went wrong',
    networkError: 'Cannot reach the app service',
    httpError: 'Server error ({status})',
    cancel: 'Cancel',
    close: 'Close',
    nDays: '{n} days',
    oneDay: '{n} day',

    todayEmptyTitle: 'No cycle records yet',
    todayEmptyText: 'Add a period record first to see your current cycle phase',
    addRecord: 'Add record',
    cycleDayN: 'Cycle day {n}',
    daysUntilNext: 'Next period in',
    daysLate: 'Period late by',
    nextPeriod: 'Expected on',
    nextPeriodWas: 'Was due on',
    nextPeriodExpected: 'Expected',
    aboutDays: 'about {days}',
    ongoingHint: 'Period in progress — when it ends, tap its last day in the Calendar and choose “Period ended”.',
    progressTitle: 'Cycle phase progress',
    barMenstruation: 'Period',
    barFollicular: 'Follicular',
    barOvulation: 'Ovulation',
    barLuteal: 'Luteal',
    lateNotice: 'Your period is {n} days late; keep an eye on it if the delay continues',
    stageEarly: 'Early perimenopause',
    stageLate: 'Late perimenopause',
    stagePost: 'Possibly menopause',
    stageWhyEarly: 'In the last {n} cycles, consecutive cycle lengths differed by 7 days or more {k} times. By the international STRAW+10 staging, this marks early perimenopause.',
    stageWhyLate: 'In the last year, {days} days passed without a period (60 or more). By the STRAW+10 staging, this marks late perimenopause.',
    stageWhyPost: 'The last period started {days} days ago, more than 12 months. By the usual definition, this may mean menopause.',
    stageDisclaimer: 'For information only, not a diagnosis.',
    stageAge: 'You are {n}. Perimenopause usually begins in the forties.',
    stageYoung: 'You are under 40: these changes may have other causes; it is worth asking a doctor.',
    signsTitle: 'Worth seeing a doctor',
    signBleedingAfterMenopause: 'Bleeding again after {days} days (more than 12 months) without a period.',
    signFrequentPeriods: 'Your last cycle lasted only {days} days (less than 21).',
    signLongBleeding: 'Your last period lasted {days} days (more than 7).',
    signsWhy: 'Period changes are common in perimenopause and most causes are not serious, but these deserve a check by a doctor to find the cause.',
    signsUrgent: 'Bleeding after menopause: see a doctor soon.',
    signsAlso: 'The records cannot show these; see a doctor for them too:',
    signsAlsoHeavy: 'Very heavy bleeding: changing a pad every hour for several hours',
    signsAlsoBetween: 'Bleeding or spotting between periods',
    signsAlsoSex: 'Bleeding after sex',
    signsSource: 'Based on the American College of Obstetricians and Gynecologists (ACOG). For information only, not a diagnosis.',
    hormones: 'Hormone changes',
    symptoms: 'How you may feel',
    relief: 'Tips',

    noRecords: 'No records yet — in the Calendar, tap the first day of a period and choose “Period started”',
    ongoing: 'ongoing',
    recordOngoingMeta: 'Waiting for the period to end',
    periodDays: 'Period {days}',
    cycleDays: 'Cycle {days}',
    addEndDate: 'Add end date',
    edit: 'Edit',
    delete: 'Delete',
    deleteConfirm: 'Delete the period {range}?',
    moreActions: 'More actions for {range}',
    dayRange: '{from} – {to}',
    formEditTitle: 'Edit cycle record',
    startDate: 'Start date',
    endDate: 'End date',
    endEmptyHint: 'Ongoing · when the period ends, tap its last day in the Calendar and choose “Period ended”.',
    saveEdit: 'Save changes',
    saving: 'Saving…',
    startRequired: 'Please enter the start date',
    endBeforeStart: 'The end date cannot be before the start date',
    duplicateStart: 'Another record already starts on {date}',
    saveFailed: 'Could not save: {message}',
    dataTitle: 'Back up & restore',
    dataText: 'Save your cycle records to a backup file and restore them when needed',
    backupData: 'Back up data',
    restoreData: 'Restore data',
    working: 'Working…',
    lastBackup: 'Last backup: {date}',
    neverBackedUp: 'Never backed up',
    backupOk: 'Backup saved: {name}',
    backupDateUnknown: 'unknown',
    restoreDate: 'Backup date: {date}',
    restoreCounts: '{backup} records in the backup; {current} on this phone.',
    restoreNewer: 'Warning: records on this phone were added or changed after the backup. Restoring loses these changes.',
    restoreReplaces: 'Restoring replaces the cycle records on this phone and then syncs the change to paired devices.',
    restoreConfirm: 'Restore now',
    restoreOk: '{n} records restored',
    restoreFailed: 'Restore failed: {message}',
    restoreBadFile: 'This file is not a Yueyun backup, or it is damaged. Your records have not changed.',
    backupFailed: 'The backup was not saved: {message}',
    decisionsTitle: 'Needs your decision',
    decisionsText: 'Two devices changed the same record before they synced; choose which version to keep',
    conflictTitle: 'This record differs between two devices',
    versionCurrent: 'Current',
    versionOther: 'Other',
    versionDeleted: 'Deleted',
    keepCurrent: 'Keep current',
    takeOther: 'Use the other',
    duplicateTitle: 'The same period was recorded twice',
    versionShown: 'Shown',
    versionHidden: 'Other entry',
    keepShown: 'Keep shown',
    keepHidden: 'Keep the other',
    anotherDevice: 'another device',
    versionMadeBy: '{device}, {when}',

    confidenceHigh: 'Fairly sure',
    confidenceMedium: 'Approximate',
    confidenceLow: 'Rough guess',
    legendRange: 'Possible range',
    forecastNote: 'Cycle length and period length can change with stress, illness, age and more: the forecast is for information only.',

    viewSwitch: 'View',
    viewMonth: 'Calendar',
    viewList: 'List',
    listRecords: 'Records',
    prevMonth: 'Previous month',
    nextMonth: 'Next month',
    pickMonth: 'Choose a month',
    prevYear: 'Previous year',
    nextYear: 'Next year',
    goToday: 'Today',
    legendPeriod: 'Period',
    legendPredictedPeriod: 'Predicted period',
    legendConfidence: 'Confidence',
    periodDayN: 'Period day {n}',
    predictedDayN: 'Estimated period day {n}',
    possibleDay: 'Possibly a period day',
    possibleDays: 'Possible range: {range}',
    confidenceLevel: 'Confidence: {level}',
    startHere: 'Period started',
    startedThisDay: 'Period started on this day',
    endedThisDay: 'Period ended on this day',
    backfillHere: 'Add a past period',
    formAddTitle: 'Add a past period',
    saveAdd: 'Save',
    backfillHint: 'Forecasts are computed from the dates you record. Months left empty count as one very long cycle: if you only forgot to record them, try to fill them all.',
    endRequired: 'Enter the end date',
    endInFuture: 'The end date cannot be after today',
    overlaps: 'These days overlap a period already recorded',
    undo: 'Undo',
    endHere: 'Period ended',
    endMissing: 'end not given yet',

    settings: 'Settings',
    settingsSubtitle: 'This device, paired devices and sync',
    save: 'Save',
    saved: 'Saved',
    thisDeviceTitle: 'This device',
    profileTitle: 'About me',
    profileText: 'Synced to all your devices',
    birthLabel: 'Date of birth',
    birthHint: 'Gives your age',
    ageYears: '{n} years old',
    noBirth: 'No date of birth yet',
    deviceName: 'Device name',
    deviceNameHint: 'The name your paired devices show',
    syncRelayOn: 'Sync is on · connected to a relay server',
    syncRelayOff: 'Sync is on · no relay server connected yet',
    syncOff: 'Sync could not start on this device',
    devicesTitle: 'Paired devices',
    devicesText: 'Devices sync while the app is open on both; the records stay on each device.',
    noDevices: 'No paired device yet',
    lastSynced: 'Last synced {when}',
    neverSynced: 'Never synced',
    syncNow: 'Sync now',
    syncing: 'Syncing…',
    syncWith: 'Sync now with “{name}”',
    syncDone: 'Synced with “{name}”',
    syncNothingNew: 'Synced with “{name}”; nothing new',
    syncUnreachable: 'Could not reach “{name}”',
    unpair: 'Unpair',
    unpairDevice: 'Unpair “{name}”',
    unpairConfirm: 'Unpair “{name}”? The two devices will stop syncing; the records on this device stay.',
    pairTitle: 'Pair a device',
    pairHint: 'Show the code on one device and enter or scan it on the other. Both must have the app open.',
    showCode: 'Show a pairing code',
    codeLabel: 'Pairing code',
    codeQr: 'Pairing QR code',
    copy: 'Copy',
    copied: 'Copied',
    copySelected: 'Code selected; copy it by hand',
    validMinutes: 'Valid {n} more minutes',
    validLastMinute: 'Expires in less than a minute',
    pairRequest: 'Pair with “{name}”?',
    pairRequestText: 'Accept only if this is one of your own devices.',
    accept: 'Accept',
    refuse: 'Refuse',
    pairedWith: 'Paired with “{name}”',
    refusedHere: 'You refused “{name}”',
    codeExpired: 'The code expired',
    showNewCode: 'Show a new code',
    scanCode: 'Scan a code',
    scanHint: 'Put the QR code of the other device in the frame',
    noCameraPermission: 'No camera permission, so no scanning. Allow it in the system settings, or enter the code',
    noCamera: 'The camera cannot be opened (another app may be using it). Try again, or enter the code',
    enterCode: 'Enter a code',
    enterCodeHint: 'The code shown on the other device',
    pair: 'Pair',
    or: 'or',
    joinWaiting: 'Waiting for the other device to accept…',
    refusalExpired: 'The code expired or was withdrawn; show a new one on the other device',
    refusalInvalid: 'This code is not valid; check it and try again',
    refusalBusy: 'The other device is answering another request; try again in a moment',
    refusalRefused: 'The other device refused to pair',
    refusalNoAnswer: 'The other device did not answer in time',
    unreachable: 'Could not reach the other device',
    relaysTitle: 'Network & relays',
    relaysHint: 'When devices cannot reach each other directly, relay servers carry their encrypted traffic.',
    relaysDefault: 'n0 public relays (default)',
    relaysCustom: 'My relay servers',
    relaysList: 'Relay server URLs, one per line',
    relaysRequired: 'Enter at least one relay server URL',
    aboutTitle: 'About Yueyun',
    aboutVersion: 'Version {version}',
    aboutPurpose: 'Yueyun is only a tool to record your periods: it does not replace the diagnosis or advice of a doctor, and it must not be used for contraception.',
    aboutPrivacy: 'Your records stay on your own devices and sync, encrypted, only between the devices you pair. We never receive your records and collect no data.',
    privacyPolicy: 'Privacy policy',
    termsOfUse: 'Terms of use',
    knowledgeTitle: 'Cycle knowledge',
    knowledgeText: 'Show hormone changes, how you may feel and tips on Today',
    showEarlier: 'Show earlier records ({n} more)',
  },
  fr: {
    appName: 'Yueyun',
    language: 'Langue',
    screens: 'Écrans',
    tabToday: 'Aujourd’hui',
    tabCalendar: 'Calendrier',
    loading: 'Chargement…',
    retry: 'Réessayer',
    dismiss: 'Fermer le message',
    errorTitle: 'Une erreur est survenue',
    networkError: 'Impossible de joindre le service de l’application',
    httpError: 'Erreur du serveur ({status})',
    cancel: 'Annuler',
    close: 'Fermer',
    nDays: '{n} jours',
    oneDay: '{n} jour',

    todayEmptyTitle: 'Aucun cycle enregistré',
    todayEmptyText: 'Ajoutez d’abord des règles pour voir la phase actuelle de votre cycle',
    addRecord: 'Ajouter',
    cycleDayN: 'Jour {n} du cycle',
    daysUntilNext: 'Prochaines règles dans',
    daysLate: 'Règles en retard de',
    nextPeriod: 'Prévues le',
    nextPeriodWas: 'Attendues le',
    nextPeriodExpected: 'Prévues',
    aboutDays: 'environ {days}',
    ongoingHint: 'Règles en cours — quand elles seront finies, touchez leur dernier jour dans le Calendrier et choisissez « Fin des règles ».',
    progressTitle: 'Progression des phases du cycle',
    barMenstruation: 'Règles',
    barFollicular: 'Folliculaire',
    barOvulation: 'Ovulation',
    barLuteal: 'Lutéale',
    lateNotice: 'Vos règles ont {n} jours de retard ; surveillez si le retard se prolonge',
    stageEarly: 'Début de périménopause',
    stageLate: 'Fin de périménopause',
    stagePost: 'Ménopause possible',
    stageWhyEarly: 'Sur les {n} derniers cycles, deux cycles consécutifs ont différé de 7 jours ou plus {k} fois. Selon la classification internationale STRAW+10, c’est le signe du début de la périménopause.',
    stageWhyLate: 'Au cours de la dernière année, {days} jours sont passés sans règles (60 ou plus). Selon la classification STRAW+10, c’est le signe de la fin de la périménopause.',
    stageWhyPost: 'Les dernières règles ont commencé il y a {days} jours, plus de 12 mois. Selon la définition habituelle, cela peut signifier la ménopause.',
    stageDisclaimer: 'À titre indicatif, ce n’est pas un diagnostic.',
    stageAge: 'Vous avez {n} ans. La périménopause commence en général après 40 ans.',
    stageYoung: 'Vous avez moins de 40 ans : ces changements peuvent avoir d’autres causes ; il vaut la peine d’en parler à un médecin.',
    signsTitle: 'À montrer à un médecin',
    signBleedingAfterMenopause: 'Des saignements à nouveau après {days} jours (plus de 12 mois) sans règles.',
    signFrequentPeriods: 'Votre dernier cycle n’a duré que {days} jours (moins de 21).',
    signLongBleeding: 'Vos dernières règles ont duré {days} jours (plus de 7).',
    signsWhy: 'Les changements des règles sont fréquents pendant la périménopause et la plupart des causes ne sont pas graves, mais ces situations méritent un examen par un médecin pour en trouver la cause.',
    signsUrgent: 'Saignements après la ménopause : consultez un médecin rapidement.',
    signsAlso: 'Les relevés ne peuvent pas montrer les situations suivantes ; consultez aussi un médecin si elles se produisent :',
    signsAlsoHeavy: 'Saignements très abondants : changer de serviette toutes les heures pendant plusieurs heures',
    signsAlsoBetween: 'Saignements ou petites pertes de sang entre les règles',
    signsAlsoSex: 'Saignements après un rapport sexuel',
    signsSource: 'D’après le Collège américain des obstétriciens et gynécologues (ACOG). À titre indicatif, ce n’est pas un diagnostic.',
    hormones: 'Évolution des hormones',
    symptoms: 'Ressentis fréquents',
    relief: 'Astuces',

    noRecords: 'Aucun relevé — dans le Calendrier, touchez le premier jour des règles et choisissez « Début des règles »',
    ongoing: 'en cours',
    recordOngoingMeta: 'En attente de la fin des règles',
    periodDays: 'Règles {days}',
    cycleDays: 'Cycle {days}',
    addEndDate: 'Ajouter la fin',
    edit: 'Modifier',
    delete: 'Supprimer',
    deleteConfirm: 'Supprimer les règles du {range} ?',
    moreActions: 'Autres actions pour {range}',
    dayRange: '{from} – {to}',
    formEditTitle: 'Modifier le relevé',
    startDate: 'Date de début',
    endDate: 'Date de fin',
    endEmptyHint: 'En cours · quand les règles seront finies, touchez leur dernier jour dans le Calendrier et choisissez « Fin des règles ».',
    saveEdit: 'Enregistrer les modifications',
    saving: 'Enregistrement…',
    startRequired: 'Indiquez la date de début',
    endBeforeStart: 'La date de fin ne peut pas être avant la date de début',
    duplicateStart: 'Un autre relevé commence déjà le {date}',
    saveFailed: 'Enregistrement impossible : {message}',
    dataTitle: 'Sauvegarde et restauration',
    dataText: 'Enregistrer les relevés dans un fichier de sauvegarde et les restaurer si nécessaire',
    backupData: 'Sauvegarder les données',
    restoreData: 'Restaurer les données',
    working: 'En cours…',
    lastBackup: 'Dernière sauvegarde : {date}',
    neverBackedUp: 'Aucune sauvegarde',
    backupOk: 'Sauvegarde enregistrée : {name}',
    backupDateUnknown: 'inconnue',
    restoreDate: 'Date de la sauvegarde : {date}',
    restoreCounts: '{backup} relevés dans la sauvegarde ; {current} sur ce téléphone.',
    restoreNewer: 'Attention : des relevés ont été ajoutés ou modifiés sur ce téléphone depuis la sauvegarde. La restauration efface ces changements.',
    restoreReplaces: 'La restauration remplace les relevés de ce téléphone, puis synchronise ce changement avec les appareils associés.',
    restoreConfirm: 'Restaurer',
    restoreOk: '{n} relevés restaurés',
    restoreFailed: 'Échec de la restauration : {message}',
    restoreBadFile: 'Ce fichier n’est pas une sauvegarde de Yueyun, ou il est abîmé. Vos relevés n’ont pas changé.',
    backupFailed: 'La sauvegarde n’a pas été enregistrée : {message}',
    decisionsTitle: 'À vous de choisir',
    decisionsText: 'Deux appareils ont modifié le même relevé avant de se synchroniser ; choisissez la version à garder',
    conflictTitle: 'Ce relevé diffère entre deux appareils',
    versionCurrent: 'Actuelle',
    versionOther: 'Autre',
    versionDeleted: 'Supprimé',
    keepCurrent: 'Garder l’actuelle',
    takeOther: 'Prendre l’autre',
    duplicateTitle: 'Les mêmes règles ont été enregistrées deux fois',
    versionShown: 'Affiché',
    versionHidden: 'Autre saisie',
    keepShown: 'Garder l’affiché',
    keepHidden: 'Garder l’autre',
    anotherDevice: 'un autre appareil',
    versionMadeBy: '{device}, {when}',

    confidenceHigh: 'Assez fiable',
    confidenceMedium: 'Approximatif',
    confidenceLow: 'Simple estimation',
    legendRange: 'Fourchette possible',
    forecastNote: 'La durée du cycle et la durée des règles peuvent varier avec le stress, la maladie, l’âge et bien d’autres facteurs : la prévision est donnée à titre indicatif.',

    viewSwitch: 'Affichage',
    viewMonth: 'Calendrier',
    viewList: 'Liste',
    listRecords: 'Relevés',
    prevMonth: 'Mois précédent',
    nextMonth: 'Mois suivant',
    pickMonth: 'Choisir un mois',
    prevYear: 'Année précédente',
    nextYear: 'Année suivante',
    goToday: 'Aujourd’hui',
    legendPeriod: 'Règles',
    legendPredictedPeriod: 'Règles prévues',
    legendConfidence: 'Fiabilité',
    periodDayN: 'Jour {n} des règles',
    predictedDayN: 'Jour {n} des règles prévues',
    possibleDay: 'Peut-être un jour de règles',
    possibleDays: 'Fourchette possible : {range}',
    confidenceLevel: 'Fiabilité : {level}',
    startHere: 'Début des règles',
    startedThisDay: 'Les règles ont commencé ce jour',
    endedThisDay: 'Les règles ont fini ce jour',
    backfillHere: 'Ajouter des règles passées',
    formAddTitle: 'Ajouter des règles passées',
    saveAdd: 'Enregistrer',
    backfillHint: 'Les prévisions sont calculées à partir des dates notées. Des mois laissés vides comptent comme un seul cycle très long : s’il s’agit d’un oubli, essayez de tous les ajouter.',
    endRequired: 'Saisissez la date de fin',
    endInFuture: 'La date de fin ne peut pas dépasser aujourd’hui',
    overlaps: 'Ces jours chevauchent des règles déjà notées',
    undo: 'Annuler',
    endHere: 'Fin des règles',
    endMissing: 'fin non indiquée',

    settings: 'Réglages',
    settingsSubtitle: 'Cet appareil, appareils associés et synchronisation',
    save: 'Enregistrer',
    saved: 'Enregistré',
    thisDeviceTitle: 'Cet appareil',
    profileTitle: 'Mon profil',
    profileText: 'Synchronisé sur tous vos appareils',
    birthLabel: 'Date de naissance',
    birthHint: 'Pour calculer votre âge',
    ageYears: '{n} ans',
    noBirth: 'Pas encore de date de naissance',
    deviceName: 'Nom de l’appareil',
    deviceNameHint: 'Le nom affiché sur vos appareils associés',
    syncRelayOn: 'Synchronisation active · connecté à un serveur relais',
    syncRelayOff: 'Synchronisation active · pas encore de serveur relais connecté',
    syncOff: 'La synchronisation n’a pas pu démarrer sur cet appareil',
    devicesTitle: 'Appareils associés',
    devicesText: 'Les appareils se synchronisent quand l’application est ouverte sur les deux ; les relevés restent sur chaque appareil.',
    noDevices: 'Aucun appareil associé',
    lastSynced: 'Dernière synchronisation {when}',
    neverSynced: 'Jamais synchronisé',
    syncNow: 'Synchroniser',
    syncing: 'Synchronisation…',
    syncWith: 'Synchroniser maintenant avec « {name} »',
    syncDone: 'Synchronisé avec « {name} »',
    syncNothingNew: 'Synchronisé avec « {name} » ; rien de nouveau',
    syncUnreachable: 'Impossible de joindre « {name} »',
    unpair: 'Dissocier',
    unpairDevice: 'Dissocier « {name} »',
    unpairConfirm: 'Dissocier « {name} » ? Les deux appareils ne se synchroniseront plus ; les relevés de cet appareil restent.',
    pairTitle: 'Associer un appareil',
    pairHint: 'Affichez le code sur un appareil et saisissez-le ou scannez-le sur l’autre. L’application doit être ouverte sur les deux.',
    showCode: 'Afficher un code d’association',
    codeLabel: 'Code d’association',
    codeQr: 'QR code d’association',
    copy: 'Copier',
    copied: 'Copié',
    copySelected: 'Code sélectionné ; copiez-le à la main',
    validMinutes: 'Encore valable {n} minutes',
    validLastMinute: 'Expire dans moins d’une minute',
    pairRequest: 'Associer avec « {name} » ?',
    pairRequestText: 'Acceptez seulement s’il s’agit de l’un de vos propres appareils.',
    accept: 'Accepter',
    refuse: 'Refuser',
    pairedWith: 'Associé avec « {name} »',
    refusedHere: 'Vous avez refusé « {name} »',
    codeExpired: 'Le code a expiré',
    showNewCode: 'Afficher un nouveau code',
    scanCode: 'Scanner un code',
    scanHint: 'Placez le QR code de l’autre appareil dans le cadre',
    noCameraPermission: 'Pas d’accès à l’appareil photo, donc pas de scan. Autorisez-le dans les réglages du système, ou saisissez le code',
    noCamera: 'Impossible d’ouvrir l’appareil photo (une autre application l’utilise peut-être). Réessayez, ou saisissez le code',
    enterCode: 'Saisir un code',
    enterCodeHint: 'Le code affiché sur l’autre appareil',
    pair: 'Associer',
    or: 'ou',
    joinWaiting: 'En attente de l’accord de l’autre appareil…',
    refusalExpired: 'Le code a expiré ou a été retiré ; affichez-en un nouveau sur l’autre appareil',
    refusalInvalid: 'Ce code n’est pas valable ; vérifiez-le et réessayez',
    refusalBusy: 'L’autre appareil traite une autre demande ; réessayez dans un instant',
    refusalRefused: 'L’autre appareil a refusé l’association',
    refusalNoAnswer: 'L’autre appareil n’a pas répondu à temps',
    unreachable: 'Impossible de joindre l’autre appareil',
    relaysTitle: 'Réseau et relais',
    relaysHint: 'Quand les appareils ne peuvent pas se joindre directement, des serveurs relais transmettent leurs échanges chiffrés.',
    relaysDefault: 'Relais publics de n0 (par défaut)',
    relaysCustom: 'Mes serveurs relais',
    relaysList: 'Adresses des serveurs relais, une par ligne',
    relaysRequired: 'Indiquez au moins une adresse de serveur relais',
    aboutTitle: 'À propos de Yueyun',
    aboutVersion: 'Version {version}',
    aboutPurpose: 'Yueyun n’est qu’un outil pour noter vos règles : il ne remplace pas le diagnostic ni les conseils d’un médecin, et ne doit pas être utilisé comme moyen de contraception.',
    aboutPrivacy: 'Vos relevés restent sur vos propres appareils et ne se synchronisent, chiffrés, qu’entre les appareils que vous associez. Nous ne recevons jamais vos relevés et ne collectons aucune donnée.',
    privacyPolicy: 'Politique de confidentialité',
    termsOfUse: 'Conditions d’utilisation',
    knowledgeTitle: 'Connaissances du cycle',
    knowledgeText: 'Afficher l’évolution des hormones, les ressentis fréquents et les astuces dans Aujourd’hui',
    showEarlier: 'Afficher les relevés plus anciens (encore {n})',
  },
} as const satisfies Record<Lang, Record<string, string>>;

export type MessageKey = keyof (typeof MESSAGES)['zh'];

/** For tests: every table, to check none is missing a text. */
export const ALL_MESSAGES: Record<Lang, Record<MessageKey, string>> = MESSAGES;

const STORAGE_KEY = 'yueyun.lang';
/** For a phone in none of our languages. */
const FALLBACK_LANG: Lang = 'en';

/**
 * The language chosen in Settings, else the first of the phone's (or
 * browser's) languages we have, else English.
 */
export function initialLang(saved: string | null, preferred: readonly string[]): Lang {
  for (const tag of [saved ?? '', ...preferred]) {
    const base = tag.toLowerCase().split('-')[0] as Lang;
    if (LANGS.includes(base)) return base;
  }
  return FALLBACK_LANG;
}

export const lang = ref<Lang>(initialLang(localStorage.getItem(STORAGE_KEY), navigator.languages ?? []));

/**
 * Whether the phone's Chinese is the traditional script (Taiwan, Hong Kong,
 * Macau, or an explicit Hant tag), judged from its first Chinese language.
 */
export function traditionalScript(preferred: readonly string[]): boolean {
  const zh = preferred.map((tag) => tag.toLowerCase()).find((tag) => tag.split('-')[0] === 'zh');
  if (!zh) return false;
  const parts = zh.split('-');
  if (parts.includes('hant')) return true;
  if (parts.includes('hans')) return false;
  return parts.some((part) => part === 'tw' || part === 'hk' || part === 'mo');
}

/** The app's name in the traditional script; the interface itself is in
 *  simplified Chinese only, but the name matches the phone's launcher. */
const NAME_SIMPLIFIED = '月韵';
const NAME_TRADITIONAL = '月韻';
const traditional = traditionalScript(navigator.languages ?? []);

/** A Chinese text with the app's name as this phone writes it. */
function localName(text: string, value: Lang): string {
  return value === 'zh' && traditional ? text.split(NAME_SIMPLIFIED).join(NAME_TRADITIONAL) : text;
}

const HTML_LANGS: Record<Lang, string> = { zh: 'zh-CN', en: 'en', fr: 'fr' };

function applyLang(value: Lang): void {
  document.documentElement.lang = HTML_LANGS[value];
  document.title = localName(MESSAGES[value].appName, value);
}

applyLang(lang.value);

export function setLang(value: Lang): void {
  lang.value = value;
  localStorage.setItem(STORAGE_KEY, value);
  applyLang(value);
}

/** Interface text; `{name}` placeholders are filled from `params`. */
export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
  return fill(localName(MESSAGES[lang.value][key], lang.value), params);
}

function fill(text: string, params: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}

/** "5 天" / "5 days", "1 day". */
export const daysText = (n: number): string => t(n === 1 ? 'oneDay' : 'nDays', { n });

/**
 * A text cut around one of its placeholders, to set the value apart:
 * `textAround('cycleDayN', 'n')` gives ["周期第 ", " 天"].
 */
export function textAround(key: MessageKey, name: string, params: Record<string, string | number> = {}): [string, string] {
  const [before, after = ''] = MESSAGES[lang.value][key].split(`{${name}}`);
  return [fill(before, params), fill(after, params)];
}

/** A text cut around two of its placeholders: `textBetween('dayRange', 'from', 'to')` gives ["", " – ", ""]. */
export function textBetween(key: MessageKey, first: string, second: string): [string, string, string] {
  const [before, rest = ''] = MESSAGES[lang.value][key].split(`{${first}}`);
  const [between, after = ''] = rest.split(`{${second}}`);
  return [before, between, after];
}

/** The words around a number of days: ["", " 天"], ["", " days"]. */
export const daysAround = (n: number): [string, string] => textAround(n === 1 ? 'oneDay' : 'nDays', 'n');

/** Between the two ends of a period, in every language. */
export const RANGE_DASH = ' - ';

/** The two ends of a period as written in the records: ["2026年10月1日", "2026年10月6日"], or [… , "进行中"]. */
export const rangeEnds = (start: string, end: string | null): [string, string] => [
  formatDay(start, lang.value),
  end ? formatDay(end, lang.value) : t('ongoing'),
];

/** A period as written in the records: "2026年10月1日 - 2026年10月6日", or "… - 进行中" without an end. */
export const rangeText = (start: string, end: string | null): string => rangeEnds(start, end).join(RANGE_DASH);

export const localText = (text: Localized): string => text[lang.value];
export const localList = (list: LocalizedList): string[] => list[lang.value];

const BAR_KEYS: Record<PhaseId, MessageKey> = {
  menstruation: 'barMenstruation',
  follicular: 'barFollicular',
  ovulation: 'barOvulation',
  luteal: 'barLuteal',
};
/** Short phase name, for the legend of the phase bar. */
export const phaseBarName = (phase: PhaseId): string => t(BAR_KEYS[phase]);

const CONFIDENCE_KEYS: Record<Confidence, MessageKey> = {
  high: 'confidenceHigh',
  medium: 'confidenceMedium',
  low: 'confidenceLow',
};
export const confidenceName = (c: Confidence): string => t(CONFIDENCE_KEYS[c]);

const REFUSAL_KEYS: Record<Refusal, MessageKey> = {
  expired: 'refusalExpired',
  invalid: 'refusalInvalid',
  busy: 'refusalBusy',
  refused: 'refusalRefused',
  'no-answer': 'refusalNoAnswer',
};
/** Why the device showing a code did not pair with us. */
export const refusalKey = (refusal: Refusal): MessageKey => REFUSAL_KEYS[refusal];

const RELATIVE_LOCALES: Record<Lang, string> = { zh: 'zh-CN', en: 'en', fr: 'fr' };

const RELATIVE_UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86_400_000],
  ['month', 30 * 86_400_000],
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

/** "3 minutes ago" / "3分钟前" for a moment `at` (ms since the epoch) before `now`. */
export function timeAgo(at: number, now: number = Date.now()): string {
  const format = new Intl.RelativeTimeFormat(RELATIVE_LOCALES[lang.value], { numeric: 'auto' });
  const elapsed = Math.max(0, now - at);
  for (const [unit, size] of RELATIVE_UNITS) {
    if (elapsed >= size) return format.format(-Math.floor(elapsed / size), unit);
  }
  return format.format(0, 'second');
}

/** What to tell the user about a failed request: the server's own words when it gave some. */
export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    return error.serverMessage || t('httpError', { status: error.status });
  }
  if (error instanceof TypeError) return t('networkError');
  return error instanceof Error ? error.message : String(error);
}
