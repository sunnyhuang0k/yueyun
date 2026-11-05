// Interface texts, one table per language.  Program code never holds
// display text: adding a language means adding a table here (a missing
// key is a type error thanks to `satisfies`).  The phase knowledge
// (hormones, symptoms…) is data and comes from `api/phases`.

import { ref } from 'vue';
import { ApiError } from './api';
import type { Confidence, Lang, Localized, LocalizedList, PhaseId, Trend } from './types';

export const LANGS: readonly Lang[] = ['zh', 'en'];

/** Each language written in itself, for the language switch. */
export const LANG_NAMES: Record<Lang, string> = { zh: '中文', en: 'EN' };

const MESSAGES = {
  zh: {
    appName: '月韵',
    appTagline: '围绝经期健康追踪与管理',
    language: '语言',
    screens: '页面',
    tabToday: '今日',
    tabRecords: '记录',
    tabForecast: '年度预测',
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

    forecastTitle: '年度经期预测',
    forecastSubtitle: '基于您的历史数据，预测未来一年的经期时间',
    notEnoughTitle: '数据不足',
    notEnoughText: '需要至少3条经期记录才能进行年度预测，请先在“记录”页添加更多数据',
    scheduleTitle: '预测时间表',
    scheduleText: '共预测 {n} 个周期，越远的预测不确定性越大',
    periodAbout: '经期约 {days}，至 {date}',
    confidenceHigh: '高置信度',
    confidenceMedium: '中置信度',
    confidenceLow: '低置信度',
    range: '可能范围：{from} - {to}',
    notesTitle: '预测说明',
    noteMethod: '预测基于您的历史周期数据，采用加权平均和趋势分析算法',
    noteUncertain: '围绝经期周期波动较大，越远的预测不确定性越高，仅供参考',
    trendSentence: '当前周期趋势：{trend}，预测已纳入这一趋势',
    trendLengthening: '周期在逐渐延长',
    trendShortening: '周期在逐渐缩短',
    trendStable: '周期基本稳定',
  },
  en: {
    appName: 'Yueyun',
    appTagline: 'Perimenopause health tracking',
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

    forecastTitle: 'Yearly period forecast',
    forecastSubtitle: 'Your expected periods over the coming year, based on your history',
    notEnoughTitle: 'Not enough data',
    notEnoughText: 'A yearly forecast needs at least 3 period records. Add more on the Records screen first',
    scheduleTitle: 'Forecast schedule',
    scheduleText: '{n} cycles predicted; the further ahead, the less certain',
    periodAbout: 'Period about {days}, until {date}',
    confidenceHigh: 'High confidence',
    confidenceMedium: 'Medium confidence',
    confidenceLow: 'Low confidence',
    range: 'Possible range: {from} – {to}',
    notesTitle: 'About the forecast',
    noteMethod: 'The forecast uses your cycle history with a weighted average and trend analysis',
    noteUncertain: 'Perimenopausal cycles vary a lot; the further ahead, the less certain. For reference only',
    trendSentence: 'Current cycle trend: {trend}; the forecast takes it into account',
    trendLengthening: 'cycles are gradually getting longer',
    trendShortening: 'cycles are gradually getting shorter',
    trendStable: 'cycles are mostly stable',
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

/** What to tell the user about a failed request: the server's own words when it gave some. */
export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    return error.serverMessage || t('httpError', { status: error.status });
  }
  if (error instanceof TypeError) return t('networkError');
  return error instanceof Error ? error.message : String(error);
}
