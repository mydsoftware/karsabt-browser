# نسخه Android

این برنامه از Android WebView سیستم استفاده می‌کند و رابط مشترک React را در assets بارگذاری می‌کند.

## پیش‌نیازها
- Android Studio
- JDK 17
- Android SDK مطابق compileSdk تعریف‌شده در Gradle
- Node.js و npm برای build رابط مشترک

## ساخت رابط و همگام‌سازی assetها
از مسیر `apps/shared-ui`:
```bash
npm install
npm run build
```
سپس از مسیر `apps/android`:
```bash
node sync-web-assets.mjs
```
پروژه `apps/android` را در Android Studio باز کنید و Gradle Sync و سپس Run را انجام دهید.

## یادداشت امنیتی
JavaScript bridge فقط به رابط محلی برنامه متصل شود. از بارگذاری محتوای ناشناس در WebView رابط استفاده نکنید. صفحات وب در WebView جداگانه نمایش داده می‌شوند و فقط HTTP/HTTPS مجاز هستند.
