'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type Locale = 'en' | 'ar';

type Dict = Record<string, [string, string]>;

/** [English, Arabic]. Arabic is a first-class language here, not an afterthought. */
const STRINGS: Dict = {
  'app.name': ['Elegant Baby · AI Company OS', 'إيليجانت بيبي · نظام الشركة الذكي'],
  'app.short': ['AI Company OS', 'نظام الشركة الذكي'],

  'nav.group.command': ['Command', 'القيادة'],
  'nav.group.today': ['Today', 'اليوم'],
  'nav.group.life': ['Your life', 'حياتك'],
  'nav.group.yours': ['Yours', 'خاص بك'],
  'nav.me.today': ['Today', 'اليوم'],
  'nav.me.tasks': ['Tasks', 'المهام'],
  'nav.me.plan': ['Week and goals', 'الأسبوع والأهداف'],
  'nav.me.study': ['Study', 'الدراسة'],
  'nav.me.money': ['Money', 'المال'],
  'nav.me.business': ['My business', 'أعمالي'],
  'nav.me.team': ['My team', 'فريقي'],
  'nav.me.settings': ['How my day works', 'كيف يسير يومي'],
  'ws.personal': ['Me', 'أنا'],
  'ws.company': ['Company', 'الشركة'],
  'ws.switch': ['Switch workspace', 'تبديل مساحة العمل'],
  'nav.group.growth': ['Growth', 'النمو'],
  'nav.group.operate': ['Operations', 'التشغيل'],
  'nav.group.govern': ['Governance', 'الحكم والرقابة'],

  'nav.command': ['Executive command centre', 'مركز القيادة التنفيذي'],
  'nav.org': ['AI organisation map', 'خريطة المنظمة الذكية'],
  'nav.agents': ['Agent management', 'إدارة الوكلاء'],
  'nav.performance': ['Business performance', 'أداء الأعمال'],
  'nav.competitors': ['Competitor intelligence', 'ذكاء المنافسين'],
  'nav.content': ['AI content factory', 'مصنع المحتوى الذكي'],
  'nav.campaigns': ['Marketing campaigns', 'الحملات التسويقية'],
  'nav.sales': ['Sales and customers', 'المبيعات والعملاء'],
  'nav.operations': ['Inventory and operations', 'المخزون والتشغيل'],
  'nav.finance': ['Finance and budget', 'المالية والموازنة'],
  'nav.improvement': ['Business improvement', 'تحسين الأعمال'],
  'nav.workflows': ['Workflow builder', 'منشئ سير العمل'],
  'nav.approvals': ['Approval centre', 'مركز الموافقات'],
  'nav.memory': ['Business memory', 'ذاكرة الأعمال'],
  'nav.integrations': ['Integrations', 'التكاملات'],
  'nav.reports': ['Reports and analytics', 'التقارير والتحليلات'],
  'nav.activity': ['Activity and audit', 'النشاط والتدقيق'],
  'nav.settings': ['System settings', 'إعدادات النظام'],

  'common.loading': ['Loading…', 'جارٍ التحميل…'],
  'common.unavailable': ['Unavailable', 'غير متوفر'],
  'common.actual': ['Actual', 'فعلي'],
  'common.estimate': ['Estimate', 'تقدير'],
  'common.target': ['Target', 'هدف'],
  'common.demo': ['Demo data', 'بيانات توضيحية'],
  'common.none': ['Nothing yet', 'لا شيء بعد'],
  'common.refresh': ['Refresh', 'تحديث'],
  'common.search': ['Search', 'بحث'],
  'common.approve': ['Approve', 'موافقة'],
  'common.reject': ['Reject', 'رفض'],
  'common.run': ['Run', 'تشغيل'],
  'common.runNow': ['Run now', 'تشغيل الآن'],
  'common.cancel': ['Cancel', 'إلغاء'],
  'common.save': ['Save', 'حفظ'],
  'common.close': ['Close', 'إغلاق'],
  'common.details': ['Details', 'التفاصيل'],
  'common.evidence': ['Evidence', 'الدليل'],
  'common.cost': ['Cost', 'التكلفة'],
  'common.owner': ['Owner', 'المالك'],
  'common.status': ['Status', 'الحالة'],
  'common.priority': ['Priority', 'الأولوية'],
  'common.agent': ['Agent', 'الوكيل'],
  'common.agents': ['agents', 'وكيل'],
  'common.working': ['working', 'قيد العمل'],
  'org.subtitle': [
    'The brain in the centre, the departments around it. Click a department to open its agents; click an agent for its prompt, tools, KPIs and task history.',
    'العقل في المركز والإدارات حوله. اضغط إدارة لعرض وكلائها، واضغط وكيلاً لعرض موجّهه وأدواته ومؤشراته وسجل مهامه.',
  ],
  'common.department': ['Department', 'الإدارة'],
  'common.all': ['All', 'الكل'],
  'common.table': ['Table', 'جدول'],
  'common.chart': ['Chart', 'رسم'],
  'common.error': ['Something went wrong', 'حدث خطأ'],
  'common.empty': ['No records', 'لا سجلات'],
  'common.yes': ['Yes', 'نعم'],
  'common.no': ['No', 'لا'],
  'common.note': ['Note', 'ملاحظة'],
  'common.title': ['Title', 'العنوان'],
  'common.created': ['Created', 'أُنشئ'],
  'common.viewAll': ['View all', 'عرض الكل'],

  'status.idle': ['Idle', 'خالٍ'],
  'status.working': ['Working', 'يعمل'],
  'status.reviewing': ['Reviewing', 'يراجع'],
  'status.waiting_approval': ['Waiting for approval', 'ينتظر الموافقة'],
  'status.completed': ['Completed', 'مكتمل'],
  'status.failed': ['Failed', 'فشل'],
  'status.paused': ['Paused', 'متوقف مؤقتًا'],
  'status.disabled': ['Disabled', 'معطّل'],

  'role.viewer': ['Viewer', 'مطالِع'],
  'role.analyst': ['Analyst', 'محلّل'],
  'role.operator': ['Operator', 'مشغّل'],
  'role.admin': ['Admin', 'مشرف'],
  'role.owner': ['Owner', 'المالك'],

  'theme.light': ['Light', 'فاتح'],
  'theme.dark': ['Dark', 'داكن'],
  'theme.system': ['System', 'النظام'],

  'auth.signIn': ['Sign in', 'تسجيل الدخول'],
  'auth.signOut': ['Sign out', 'تسجيل الخروج'],
  'auth.email': ['Email', 'البريد الإلكتروني'],
  'auth.password': ['Password', 'كلمة المرور'],
  'auth.failed': ['That email and password do not match an account.', 'البريد وكلمة المرور غير متطابقين.'],

  'offline.title': ['No AI provider key is configured', 'لم يتم إعداد مفتاح أي مزوّد ذكاء اصطناعي'],
  'offline.body': [
    'Every number on this dashboard is computed from your own data. Narration by a language model is switched off until a provider key is set, and the system says so rather than inventing commentary.',
    'كل رقم في هذه اللوحة محسوب من بياناتك. صياغة النصوص بواسطة نموذج لغوي معطّلة حتى يتم إعداد مفتاح مزوّد، والنظام يصرّح بذلك بدلًا من اختلاق تعليقات.',
  ],

  'approval.required': ['Owner approval required', 'مطلوب موافقة المالك'],
  'approval.pending': ['Pending approvals', 'موافقات معلّقة'],
  'notConfigured.title': ['Needs a credential', 'يتطلب بيانات اعتماد'],

  'quality.legend': [
    'Actual · Estimate · Target · Unavailable · Demo data',
    'فعلي · تقدير · هدف · غير متوفر · بيانات توضيحية',
  ],
};

interface I18n {
  locale: Locale;
  dir: 'ltr' | 'rtl';
  /** The BCP-47 tag to format dates and numbers with. Arabic asks for Latin
   *  digits (`-u-nu-latn`): the backend composes its sentences with them, and
   *  a card that mixes ٥ with 5 reads as a bug. */
  tag: string;
  t: (key: string, fallback?: string) => string;
  /** An inline pair for text that lives in one page only: m('Tasks', 'المهام').
   *  The Arabic sits beside the English, so neither can quietly drift. */
  m: (en: string, ar: string) => string;
  setLocale: (l: Locale) => void;
  toggleLocale: () => void;
  formatNumber: (n: number | null | undefined, opts?: Intl.NumberFormatOptions) => string;
  formatMoney: (n: number | null | undefined) => string;
  formatDate: (iso: string | null | undefined, withTime?: boolean) => string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('en');

  useEffect(() => {
    const saved = window.localStorage.getItem('aios.locale') as Locale | null;
    if (saved === 'ar' || saved === 'en') setLocaleState(saved);
  }, []);

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l);
    window.localStorage.setItem('aios.locale', l);
  }, []);

  const dir: 'ltr' | 'rtl' = locale === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
  }, [locale, dir]);

  const value = useMemo<I18n>(() => {
    const idx = locale === 'ar' ? 1 : 0;
    const tag = locale === 'ar' ? 'ar-QA-u-nu-latn' : 'en-QA';
    return {
      locale,
      dir,
      tag,
      setLocale,
      toggleLocale: () => setLocale(locale === 'ar' ? 'en' : 'ar'),
      t: (key, fallback) => STRINGS[key]?.[idx] ?? fallback ?? key,
      m: (en, ar) => (locale === 'ar' ? ar : en),
      formatNumber: (n, opts) =>
        n === null || n === undefined || Number.isNaN(n)
          ? '—'
          : new Intl.NumberFormat(tag, { maximumFractionDigits: 2, ...opts }).format(n),
      formatMoney: (n) =>
        n === null || n === undefined || Number.isNaN(n)
          ? '—'
          : new Intl.NumberFormat(tag, {
              style: 'currency',
              currency: 'QAR',
              maximumFractionDigits: 2,
            }).format(n),
      formatDate: (iso, withTime) => {
        if (!iso) return '—';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '—';
        return new Intl.DateTimeFormat(tag, {
          dateStyle: 'medium',
          ...(withTime ? { timeStyle: 'short' } : {}),
        }).format(d);
      },
    };
  }, [dir, locale, setLocale]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n must be used inside I18nProvider');
  return v;
}
