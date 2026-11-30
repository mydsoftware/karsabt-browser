# مرورگر اختصاصی کافی‌نت

پروژه چندسکویی برای **Windows و Android** با رابط فارسی و راست‌چین، موتور Chromium در دسکتاپ و Android WebView در موبایل.

> وضعیت: اسکلت اولیه توسعه (0.1.0). این مخزن هنوز محصول آماده انتشار نیست. قابلیت‌های تب مستقل، تاریخچه، دانلود، پروفایل امن، چاپ، CRM و همگام‌سازی در مراحل بعدی تکمیل می‌شوند.

## ساختار
- `apps/shared-ui`: رابط مشترک React + TypeScript
- `apps/desktop`: پوسته دسکتاپ Electron همراه Chromium
- `apps/android`: پوسته بومی Android با WebView مبتنی بر Chromium دستگاه
- `packages/contracts`: قراردادهای مشترک رابط و لایه بومی
- `docs`: معماری، امنیت و نقشه راه

## پیش‌نیازها
- Node.js LTS و npm
- برای Android: Android Studio، JDK 17 و Android SDK
- برای بسته‌بندی Windows: Windows 10/11

## اجرای رابط مشترک
```bash
cd apps/shared-ui
npm install
npm run dev
```

## اجرای دسکتاپ
ابتدا رابط را build کنید:
```bash
cd apps/shared-ui
npm install
npm run build
cd ../desktop
npm install
npm run dev
```

Electron از Chromium همراه نسخه Electron استفاده می‌کند؛ این پروژه در حال حاضر fork مستقل سورس Chromium نیست.

## اجرای Android
```bash
cd apps/shared-ui
npm install
npm run build
cd ../android
node sync-web-assets.mjs
```
سپس پوشه `apps/android` را در Android Studio باز و اجرا کنید.

## اصول امنیتی
- فعال بودن context isolation و sandbox در دسکتاپ
- غیرفعال بودن Node integration در renderer
- محدود کردن ناوبری به HTTP و HTTPS
- عدم نگهداری رمزها یا اسناد حساس بدون رمزنگاری و کنترل دسترسی
- تأیید اپراتور برای اقدامات حساس روی سامانه‌های دولتی

## وضعیت
این نسخه صرفاً نقطه شروع توسعه است. اجرای build و تست روی دستگاه واقعی باید در CI و محیط توسعه انجام شود.
