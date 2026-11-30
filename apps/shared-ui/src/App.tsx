import { useState } from 'react';
import { ArrowRight, ArrowLeft, RotateCw, Home, Search, Plus, Grid2X2, BriefcaseBusiness, FileText, Users, Settings, ShieldCheck, Sparkles, Download, Printer, Clock3 } from 'lucide-react';

type Tab = { id: number; title: string; url: string };
declare global {
  interface Window {
    cafeBrowser?: {
      navigate: (url: string) => Promise<void>;
      goBack: () => Promise<void>;
      goForward: () => Promise<void>;
      reload: () => Promise<void>;
      showBrowser: (visible: boolean) => Promise<void>;
    };
  }
}

const shortcuts = [
  ['ثبت شرکت‌ها', 'ثبت و تغییرات شرکت'],
  ['درگاه ملی مجوزها', 'پروانه کسب و مجوزها'],
  ['تأمین اجتماعی', 'خدمات بیمه‌ای'],
  ['امور مالیاتی', 'خدمات مالیاتی'],
  ['سامانه ثنا', 'خدمات قضایی'],
  ['خدمات خودرو', 'پیگیری امور خودرو']
];

export default function App() {
  const [url, setUrl] = useState('');
  const [tabs, setTabs] = useState<Tab[]>([{ id: 1, title: 'صفحه اصلی', url: '' }]);
  const [active, setActive] = useState(1);
  const [section, setSection] = useState('home');
  const sectionTitles: Record<string, string> = {
    services: 'خدمات کافی‌نت', customers: 'مدیریت مشتریان', orders: 'مدیریت سفارش‌ها',
    documents: 'مدیریت اسناد', assistant: 'دستیار هوشمند', settings: 'تنظیمات'
  };

  async function navigate(value = url) {
    const targetInput = value.trim();
    if (!targetInput) return;
    let target = targetInput;
    if (!/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(target)) {
      target = target.includes('.') && !target.includes(' ')
        ? `https://${target}`
        : `https://www.google.com/search?q=${encodeURIComponent(target)}`;
    }
    setUrl(target);
    setTabs(old => old.map(t => t.id === active ? { ...t, url: target, title: target } : t));
    await window.cafeBrowser?.navigate(target);
    await window.cafeBrowser?.showBrowser(true);
    setSection('browser');
  }

  function addTab() {
    window.cafeBrowser?.showBrowser(false);
    const id = Math.max(...tabs.map(t => t.id)) + 1;
    setTabs([...tabs, { id, title: 'تب جدید', url: '' }]);
    setActive(id);
    setUrl('');
    setSection('home');
  }

  function closeTab(id: number) {
    if (tabs.length === 1) return;
    const next = tabs.filter(t => t.id !== id);
    setTabs(next);
    if (active === id) {
      const replacement = next[0];
      setActive(replacement.id);
      setUrl(replacement.url);
      setSection(replacement.url ? 'browser' : 'home');
      if (replacement.url) void navigate(replacement.url);
      else void window.cafeBrowser?.showBrowser(false);
    }
  }

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark">ک</div><div><b>مرورگر کافی‌نت</b><small>نسخه آزمایشی</small></div></div>
      <div className="tabs">
        {tabs.map(t => <button key={t.id} className={`tab ${active === t.id ? 'selected' : ''}`} onClick={() => {
          setActive(t.id); setUrl(t.url); setSection(t.url ? 'browser' : 'home');
          if (t.url) void navigate(t.url); else void window.cafeBrowser?.showBrowser(false);
        }}>
          {t.title.length > 22 ? t.title.slice(0, 22) + '…' : t.title}
          <span role="button" aria-label="بستن تب" onClick={e => { e.stopPropagation(); closeTab(t.id); }}>×</span>
        </button>)}
        <button className="icon-btn" onClick={addTab} aria-label="تب جدید"><Plus size={17}/></button>
      </div>
      <div className="window-actions"><span/><span/><span/></div>
    </header>
    <div className="toolbar">
      <button className="icon-btn" onClick={() => window.cafeBrowser?.goBack()} title="بازگشت"><ArrowRight/></button>
      <button className="icon-btn" onClick={() => window.cafeBrowser?.goForward()} title="جلو"><ArrowLeft/></button>
      <button className="icon-btn" onClick={() => window.cafeBrowser?.reload()} title="بارگذاری مجدد"><RotateCw/></button>
      <button className="icon-btn" onClick={() => { void window.cafeBrowser?.showBrowser(false); setSection('home'); setUrl(''); }} title="خانه"><Home/></button>
      <form className="address" onSubmit={e => { e.preventDefault(); void navigate(); }}>
        <ShieldCheck size={17}/>
        <input value={url} onChange={e => setUrl(e.target.value)} placeholder="جستجو یا وارد کردن نشانی وب‌سایت"/>
        <button type="submit"><Search size={18}/></button>
      </form>
      <button className="icon-btn" title="دانلودها"><Download/></button>
      <button className="icon-btn" title="چاپ"><Printer/></button>
    </div>
    <div className="layout">
      <aside className="sidebar">
        <button className={section === 'home' ? 'active' : ''} onClick={() => { void window.cafeBrowser?.showBrowser(false); setSection('home'); }}><Home/>صفحه اصلی</button>
        <button onClick={() => { void window.cafeBrowser?.showBrowser(false); setSection('services'); }}><Grid2X2/>خدمات کافی‌نت</button>
        <button onClick={() => { void window.cafeBrowser?.showBrowser(false); setSection('customers'); }}><Users/>مشتریان</button>
        <button onClick={() => { void window.cafeBrowser?.showBrowser(false); setSection('orders'); }}><BriefcaseBusiness/>سفارش‌ها</button>
        <button onClick={() => { void window.cafeBrowser?.showBrowser(false); setSection('documents'); }}><FileText/>مدیریت اسناد</button>
        <div className="side-bottom">
          <button onClick={() => { void window.cafeBrowser?.showBrowser(false); setSection('assistant'); }}><Sparkles/>دستیار هوشمند</button>
          <button onClick={() => { void window.cafeBrowser?.showBrowser(false); setSection('settings'); }}><Settings/>تنظیمات</button>
        </div>
      </aside>
      <main className="content">
        {section === 'home' && <div className="home-view">
          <div className="welcome"><div><span className="eyebrow">فضای کاری یکپارچه</span><h1>سلام، آماده شروع کار هستید؟</h1><p>مرور وب و مدیریت خدمات کافی‌نت، در یک محیط امن و فارسی.</p></div><div className="welcome-icon"><Sparkles size={34}/></div></div>
          <div className="search-card"><Search/><input value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => e.key === 'Enter' && void navigate()} placeholder="جستجو در اینترنت یا وارد کردن آدرس سایت..."/><button onClick={() => void navigate()}>جستجو</button></div>
          <div className="section-heading"><div><h2>سامانه‌های پرکاربرد</h2><p>میانبرهای قابل تنظیم برای خدمات روزانه</p></div><button className="text-btn" onClick={() => setSection('settings')}>مدیریت میانبرها</button></div>
          <div className="shortcut-grid">{shortcuts.map((s, i) => <button className="shortcut" key={s[0]} onClick={() => { setUrl(''); setSection('browser'); }}>
            <div className="shortcut-icon">{i % 3 === 0 ? <BriefcaseBusiness/> : i % 3 === 1 ? <Grid2X2/> : <FileText/>}</div><b>{s[0]}</b><small>{s[1]}</small>
          </button>)}</div>
          <div className="feature-grid">
            <div className="feature"><Users/><div><b>مدیریت مشتریان</b><small>پرونده و سوابق خدمات</small></div><span>به‌زودی</span></div>
            <div className="feature"><Clock3/><div><b>پیگیری سفارش‌ها</b><small>وضعیت خدمات در یک نگاه</small></div><span>به‌زودی</span></div>
          </div>
        </div>}
        {section === 'browser' && <div className="browser-placeholder"><div className="browser-placeholder-icon"><Search size={30}/></div><h2>فضای مرور وب</h2><p>برای شروع، نشانی وب‌سایت را در نوار بالا وارد کنید.</p><button onClick={() => void navigate()}>باز کردن نشانی</button></div>}
        {section !== 'home' && section !== 'browser' && <div className="module-placeholder"><div className="module-icon"><Sparkles/></div><h2>{sectionTitles[section] || 'بخش جدید'}</h2><p>این ماژول در نقشه توسعه قرار دارد و هنوز به پایگاه داده متصل نشده است.</p><span className="status-pill">در حال طراحی</span></div>}
      </main>
    </div>
    <footer><span><i className="online-dot"/>محیط آزمایشی</span><span>نسخه ۰.۱.۰ · فارسی</span></footer>
  </div>;
}
