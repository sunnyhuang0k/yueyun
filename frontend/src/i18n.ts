// Interface texts, one table per language.  Program code never holds
// display text: adding a language means adding a table here (a missing
// key is a type error thanks to `satisfies`).  The phase knowledge
// (hormones, symptoms…) is data and comes from `api/phases`.

import { ref } from 'vue';
import { ApiError } from './api';
import { formatDay } from './dates';
import type { Confidence, Lang, Localized, LocalizedList, PhaseId, Refusal, Trend } from './types';

export const LANGS: readonly Lang[] = ['zh', 'en'];

/** Each language written in itself, for the language switch. */
export const LANG_NAMES: Record<Lang, string> = { zh: '中文', en: 'EN' };

const MESSAGES = {
  zh: {
    appName: '月韵',
    language: '语言',
    screens: '页面',
    tabToday: '今日',
    tabRecords: '记录',
    tabForecast: '预测',
    loading: '加载中…',
    retry: '重试',
    dismiss: '关闭提示',
    errorTitle: '出错了',
    networkError: '无法连接到应用服务',
    httpError: '服务器错误（{status}）',
    cancel: '取消',
    close: '关闭',
    nDays: '{n} 天',
    oneDay: '1 天',

    todayEmptyTitle: '还没有周期记录',
    todayEmptyText: '请先添加月经记录，才能分析当前周期阶段',
    addRecord: '添加记录',
    cycleDay: '周期第几天',
    daysUntilNext: '距下次月经(天)',
    daysLate: '已推迟(天)',
    nextPeriod: '预计下次经期',
    ongoingHint: '经期进行中 — 结束时记得到「记录」标签点「补填结束日期」。',
    progressTitle: '周期阶段进度',
    dayMarker: '第{n}天',
    barMenstruation: '经期',
    barFollicular: '卵泡期',
    barOvulation: '排卵',
    barLuteal: '黄体期',
    lateNotice: '月经已推迟 {n} 天，如持续推迟建议关注',
    stageNotEnough: '记录还不够，暂时无法判断阶段',
    stageNoChange: '暂未出现围绝经期变化',
    stageEarly: '围绝经期早期',
    stageLate: '围绝经期晚期',
    stagePost: '可能已经绝经',
    stageWhyNotEnough: '至少需要 4 次月经记录才能判断。',
    stageWhyNoChange: '最近 {n} 个周期里，相邻两个周期长度相差 7 天以上的情况有 {k} 次（少于 2 次），也没有 60 天以上没来月经。',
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
    symptoms: '常见症状',
    precautions: '注意事项',
    relief: '缓解方法',

    recordsTitle: '月经记录',
    noRecords: '还没有记录，点击上方按钮添加',
    ongoing: '进行中',
    recordOngoingMeta: '等待经期结束 · 点右侧「补填结束日期」',
    periodDays: '经期 {days}',
    cycleDays: '周期 {days}',
    lengthShort: '较短',
    lengthNormal: '正常',
    lengthLong: '较长',
    addEndDate: '补填结束日期',
    edit: '编辑',
    delete: '删除',
    deleteConfirm: '确定要删除这条记录吗？',
    deleteRecord: '删除 {range} 的记录',
    editRecord: '编辑 {range} 的记录',
    formNewTitle: '记录新周期',
    formEditTitle: '修改周期记录',
    startDate: '开始日期',
    endDate: '结束日期',
    optional: '可选',
    clearEnd: '清空',
    endFilledHint: '已填。如果经期还在进行，可清空此项先保存，结束后再来修改。',
    endEmptyHint: '进行中 · 经期结束时在「记录」列表点「编辑」补上结束日期。',
    saveNew: '保存记录',
    saveEdit: '保存修改',
    saving: '保存中…',
    startRequired: '请填写开始日期',
    endBeforeStart: '结束日期不能早于开始日期',
    duplicateStart: '已有一条开始日期为 {date} 的记录',
    saveFailed: '保存失败：{message}',
    dataTitle: '导入与导出',
    dataText: '与桌面版月韵的 data.json 文件互通。',
    export: '导出',
    import: '导入',
    working: '处理中…',
    importConfirm: '导入「{name}」会用文件中的记录替换当前全部 {n} 条记录，此操作无法撤销。',
    importReplace: '替换并导入',
    importOk: '已导入 {n} 条记录',
    importFailed: '导入失败：{message}',
    exportOk: '已导出 {name}',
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

    forecastTitle: '经期预测',
    forecastSubtitle: '基于您的历史数据，预测未来的经期时间',
    notEnoughTitle: '数据不足',
    notEnoughText: '需要至少3条经期记录才能进行经期预测，请先在“记录”页添加更多数据',
    scheduleTitle: '预测时间表',
    scheduleText: '共预测 {n} 个周期，越远的预测不确定性越大',
    periodAbout: '经期约 {days}，至 {date}',
    confidenceHigh: '高置信度',
    confidenceMedium: '中置信度',
    confidenceLow: '低置信度',
    range: '可能范围：{from} - {to}',
    trendLine: '当前周期趋势：{trend}',
    trendLengthening: '周期在逐渐延长',
    trendShortening: '周期在逐渐缩短',
    trendStable: '周期基本稳定',
    forecastNote: '月经周期和经期天数都可能受压力、生病、年龄等影响而变化，预测仅供参考。',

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
  },
  en: {
    appName: 'Yueyun',
    language: 'Language',
    screens: 'Screens',
    tabToday: 'Today',
    tabRecords: 'Records',
    tabForecast: 'Forecast',
    loading: 'Loading…',
    retry: 'Retry',
    dismiss: 'Dismiss',
    errorTitle: 'Something went wrong',
    networkError: 'Cannot reach the app service',
    httpError: 'Server error ({status})',
    cancel: 'Cancel',
    close: 'Close',
    nDays: '{n} days',
    oneDay: '1 day',

    todayEmptyTitle: 'No cycle records yet',
    todayEmptyText: 'Add a period record first to see your current cycle phase',
    addRecord: 'Add record',
    cycleDay: 'Cycle day',
    daysUntilNext: 'Days to next period',
    daysLate: 'Days late',
    nextPeriod: 'Next period expected',
    ongoingHint: 'Period in progress — when it ends, open the Records tab and tap “Add end date”.',
    progressTitle: 'Cycle phase progress',
    dayMarker: 'Day {n}',
    barMenstruation: 'Period',
    barFollicular: 'Follicular',
    barOvulation: 'Ovulation',
    barLuteal: 'Luteal',
    lateNotice: 'Your period is {n} days late; keep an eye on it if the delay continues',
    stageNotEnough: 'Not enough records yet to tell the stage',
    stageNoChange: 'No perimenopausal change yet',
    stageEarly: 'Early perimenopause',
    stageLate: 'Late perimenopause',
    stagePost: 'Possibly menopause',
    stageWhyNotEnough: 'At least 4 periods must be recorded to tell.',
    stageWhyNoChange: 'In the last {n} cycles, consecutive cycle lengths differed by 7 days or more {k} times (fewer than 2), and there was no gap of 60 days or more.',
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
    symptoms: 'Common symptoms',
    precautions: 'Precautions',
    relief: 'Relief',

    recordsTitle: 'Period records',
    noRecords: 'No records yet — tap the button above to add one',
    ongoing: 'ongoing',
    recordOngoingMeta: 'Waiting for the period to end · tap “Add end date”',
    periodDays: 'Period {days}',
    cycleDays: 'Cycle {days}',
    lengthShort: 'Short',
    lengthNormal: 'Normal',
    lengthLong: 'Long',
    addEndDate: 'Add end date',
    edit: 'Edit',
    delete: 'Delete',
    deleteConfirm: 'Delete this record?',
    deleteRecord: 'Delete the record {range}',
    editRecord: 'Edit the record {range}',
    formNewTitle: 'New cycle',
    formEditTitle: 'Edit cycle record',
    startDate: 'Start date',
    endDate: 'End date',
    optional: 'optional',
    clearEnd: 'Clear',
    endFilledHint: 'Filled in. If the period is still going on, clear this field and save; edit it again once it ends.',
    endEmptyHint: 'Ongoing · when the period ends, tap “Edit” in the Records list to add the end date.',
    saveNew: 'Save record',
    saveEdit: 'Save changes',
    saving: 'Saving…',
    startRequired: 'Please enter the start date',
    endBeforeStart: 'The end date cannot be before the start date',
    duplicateStart: 'Another record already starts on {date}',
    saveFailed: 'Could not save: {message}',
    dataTitle: 'Import & export',
    dataText: 'Works with the data.json file of the desktop Yueyun app.',
    export: 'Export',
    import: 'Import',
    working: 'Working…',
    importConfirm: 'Importing “{name}” replaces all {n} current records with the records in the file. This cannot be undone.',
    importReplace: 'Replace and import',
    importOk: '{n} records imported',
    importFailed: 'Import failed: {message}',
    exportOk: 'Exported {name}',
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

    forecastTitle: 'Period forecast',
    forecastSubtitle: 'Your expected periods, based on your history',
    notEnoughTitle: 'Not enough data',
    notEnoughText: 'A forecast needs at least 3 period records. Add more on the Records screen first',
    scheduleTitle: 'Forecast schedule',
    scheduleText: '{n} cycles predicted; the further ahead, the less certain',
    periodAbout: 'Period about {days}, until {date}',
    confidenceHigh: 'High confidence',
    confidenceMedium: 'Medium confidence',
    confidenceLow: 'Low confidence',
    range: 'Possible range: {from} – {to}',
    trendLine: 'Cycle trend: {trend}',
    trendLengthening: 'cycles are gradually getting longer',
    trendShortening: 'cycles are gradually getting shorter',
    trendStable: 'cycles are mostly stable',
    forecastNote: 'Cycle length and period length can change with stress, illness, age and more: the forecast is for information only.',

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
  },
} as const satisfies Record<Lang, Record<string, string>>;

export type MessageKey = keyof (typeof MESSAGES)['zh'];

/** For tests: every table, to check none is missing a text. */
export const ALL_MESSAGES: Record<Lang, Record<MessageKey, string>> = MESSAGES;

const STORAGE_KEY = 'yueyun.lang';
const DEFAULT_LANG: Lang = 'zh';

function initialLang(): Lang {
  const saved = localStorage.getItem(STORAGE_KEY);
  return LANGS.includes(saved as Lang) ? (saved as Lang) : DEFAULT_LANG;
}

export const lang = ref<Lang>(initialLang());

function applyLang(value: Lang): void {
  document.documentElement.lang = value === 'zh' ? 'zh-CN' : 'en';
  document.title = MESSAGES[value].appName;
}

applyLang(lang.value);

export function setLang(value: Lang): void {
  lang.value = value;
  localStorage.setItem(STORAGE_KEY, value);
  applyLang(value);
}

/** Interface text; `{name}` placeholders are filled from `params`. */
export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
  return MESSAGES[lang.value][key].replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
}

/** "5 天" / "5 days", "1 day". */
export const daysText = (n: number): string => (n === 1 ? t('oneDay') : t('nDays', { n }));

/** A period as written in the records: "2026年10月1日 - 2026年10月6日", or "… - 进行中" without an end. */
export const rangeText = (start: string, end: string | null): string =>
  `${formatDay(start, lang.value)} - ${end ? formatDay(end, lang.value) : t('ongoing')}`;

export const localText = (text: Localized): string => text[lang.value];
export const localList = (list: LocalizedList): string[] => list[lang.value];

const BAR_KEYS: Record<PhaseId, MessageKey> = {
  menstruation: 'barMenstruation',
  follicular: 'barFollicular',
  ovulation: 'barOvulation',
  luteal: 'barLuteal',
};
/** Short phase name written inside the progress bar. */
export const phaseBarName = (phase: PhaseId): string => t(BAR_KEYS[phase]);

const CONFIDENCE_KEYS: Record<Confidence, MessageKey> = {
  high: 'confidenceHigh',
  medium: 'confidenceMedium',
  low: 'confidenceLow',
};
export const confidenceName = (c: Confidence): string => t(CONFIDENCE_KEYS[c]);

const TREND_KEYS: Record<Trend, MessageKey> = {
  lengthening: 'trendLengthening',
  shortening: 'trendShortening',
  stable: 'trendStable',
};
export const trendName = (trend: Trend): string => t(TREND_KEYS[trend]);

const REFUSAL_KEYS: Record<Refusal, MessageKey> = {
  expired: 'refusalExpired',
  invalid: 'refusalInvalid',
  busy: 'refusalBusy',
  refused: 'refusalRefused',
  'no-answer': 'refusalNoAnswer',
};
/** Why the device showing a code did not pair with us. */
export const refusalKey = (refusal: Refusal): MessageKey => REFUSAL_KEYS[refusal];

const RELATIVE_LOCALES: Record<Lang, string> = { zh: 'zh-CN', en: 'en' };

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
