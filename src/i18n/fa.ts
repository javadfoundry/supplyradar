/** Persian UI dictionary. Flat, typed keys. All user-facing strings live here (CLAUDE.md rule 15). */
export const fa = {
  "app.name": "ساپلای‌رادار",
  "app.tagline": "کشف تأمین‌کننده و مدیریت منبع‌یابی",

  "nav.dashboard": "داشبورد",
  "nav.projects": "پروژه‌ها",
  "nav.suppliers": "تأمین‌کنندگان",
  "nav.discovery": "کشف",
  "nav.quotes": "استعلام‌ها",
  "nav.import": "ورود و خروج داده",
  "nav.settings": "تنظیمات",
  "nav.menu": "منوی اصلی",

  "status.notImplemented": "هنوز پیاده‌سازی نشده",
  "status.comingSoon": "به‌زودی",

  "dashboard.title": "داشبورد",
  "dashboard.emptyTitle": "هنوز داده‌ای وجود ندارد",
  "dashboard.emptyBody": "این صفحه پس از ساخت فضای کار و ثبت اولین پروژه تکمیل می‌شود.",

  "worker.title": "پردازشگر پس‌زمینه",
  "worker.up": "فعال",
  "worker.down": "غیرفعال",
  "worker.lastSeen": "آخرین علامت حیات",
  "worker.lastJob": "آخرین کار پردازش‌شده",
  "worker.never": "هرگز",

  "topbar.workspace": "فضای کار",
  "topbar.account": "حساب کاربری",

  "common.retry": "تلاش دوباره",
  "common.backHome": "بازگشت به صفحهٔ اصلی",
  "common.close": "بستن",

  "error.title": "مشکلی پیش آمد",
  "error.body":
    "خطای غیرمنتظره‌ای رخ داد. دوباره تلاش کنید؛ اگر ادامه داشت با مدیر سیستم تماس بگیرید.",
  "error.reference": "کد پیگیری",
  "notFound.title": "صفحه پیدا نشد",
  "notFound.body": "نشانی واردشده وجود ندارد یا جابه‌جا شده است.",

  "error.code.not_found": "مورد درخواستی پیدا نشد.",
  "error.code.forbidden": "اجازهٔ انجام این کار را ندارید.",
  "error.code.conflict": "این مورد با داده‌ای موجود تداخل دارد.",
  "error.code.validation_failed": "اطلاعات واردشده معتبر نیست.",
  "error.code.connector_blocked": "این منبع داده طبق سیاست‌ها مسدود است.",
  "error.code.rate_limited": "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.",
  "error.code.external_failure": "سرویس خارجی پاسخ نداد؛ بعداً دوباره تلاش کنید.",

  "auth.loginTitle": "ورود به حساب",
  "auth.registerTitle": "ساخت حساب",
  "auth.name": "نام و نام خانوادگی",
  "auth.email": "ایمیل",
  "auth.password": "گذرواژه",
  "auth.passwordHint": "حداقل {min} نویسه",
  "auth.login": "ورود",
  "auth.register": "ثبت‌نام",
  "auth.logout": "خروج",
  "auth.noAccount": "حساب ندارید؟",
  "auth.haveAccount": "قبلاً ثبت‌نام کرده‌اید؟",
  "auth.badCredentials": "ایمیل یا گذرواژه نادرست است.",
  "auth.signUpFailed": "ثبت‌نام انجام نشد. اطلاعات را بررسی کنید یا وارد شوید.",

  "workspace.createTitle": "ساخت فضای کار",
  "workspace.createBody": "داده‌های تأمین‌کنندگان هر فضای کار از بقیه جداست.",
  "workspace.name": "نام فضای کار",
  "workspace.create": "ساخت",
  "workspace.new": "فضای کار جدید",
  "workspace.switch": "تغییر فضای کار",
  "workspace.switchAction": "برو",

  "pipeline.new": "جدید",
  "pipeline.contacted": "تماس گرفته شد",
  "pipeline.quoting": "استعلام قیمت",
  "pipeline.negotiating": "در حال مذاکره",
  "pipeline.approved": "تأیید شده",
  "pipeline.rejected": "رد شده",

  "money.rial": "ریال",
  "money.toman": "تومان",
} as const;

export type MessageKey = keyof typeof fa;
