import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { decryptBackupEnvelope, encryptBackupPayload } from './backup-crypto.mjs';
import UtilityCenter from './UtilityCenter';
import {
  ArrowRight, ArrowLeft, RotateCw, Home, Search, Plus, Grid2X2, BriefcaseBusiness, History,
  FileText, Users, Settings, ShieldCheck, Sparkles, Download, Printer, Clock3, Pause, Play, FolderOpen,
  Bell, Bookmark, CalendarDays, GraduationCap, Landmark, Car, Stethoscope, EyeOff,
  Building2, ExternalLink, Pencil, Trash2, Check, X, ChevronDown, ChevronUp,
  Wifi, CircleAlert, Pin, FolderPlus, SlidersHorizontal, Moon, Sun
} from 'lucide-react';

type Tab = { id: number; title: string; url: string; isPrivate?: boolean; pinned?: boolean; group?: string };
type BrowserProfile = { id: string; name: string; createdAt: string; slot?: number };
type ProfileTabInfo = { id: number; title: string; url: string };
type ProfileTabsSnapshot = { slot: number; tabs: ProfileTabInfo[]; activeTabId: number; updatedAt?: number };
type BookmarkItem = { id: string; title: string; url: string; description?: string; pinned?: boolean };
type BookmarkGroup = { id: string; title: string; icon: string; items: BookmarkItem[] };
type Notice = { id: string; title: string; body: string; category: string; date: string; read: boolean; priority: 'normal' | 'high'; remindAt?: string; notified?: boolean };
type HistoryEntry = { id: string; url: string; title: string; visitedAt: string };
type SitePermission = { origin: string; permission: string; label: string };
type SitePermissionPolicy = { defaultPolicy: 'ask' | 'block'; blockedPermissions: string[] };
const SITE_PERMISSION_OPTIONS = [{ key: 'notifications', label: 'اعلان‌ها' }, { key: 'geolocation', label: 'موقعیت مکانی' }, { key: 'media', label: 'دوربین و میکروفون (مجوز مشترک)' }, { key: 'clipboard-read', label: 'خواندن کلیپ‌بورد' }, { key: 'clipboard-sanitized-write', label: 'نوشتن در کلیپ‌بورد' }, { key: 'midi', label: 'دسترسی MIDI' }] as const;
type DownloadEntry = { id: string; url: string; filename: string; state: 'progressing' | 'paused' | 'completed' | 'interrupted' | 'cancelled'; receivedBytes: number; totalBytes: number; speedBps?: number; remainingSeconds?: number | null; savePath?: string; startedAt: string };
type Customer = { id: string; name: string; phone: string; notes: string; createdAt: string };
type ServiceOrder = { id: string; customerId: string; service: string; amount: number; status: 'new' | 'in-progress' | 'done' | 'cancelled'; createdAt: string };

declare global {
  interface Window {
    cafeBrowser?: {
      printPage?: () => Promise<boolean>;
      printDocument?: () => Promise<boolean>;
      openScanner?: () => Promise<boolean>;
      getUpdateState?: () => Promise<{status:string;version:string;currentVersion:string;supported:boolean;message:string;percent:number}|null>;
      checkForUpdates?: () => Promise<boolean>;
      downloadUpdate?: () => Promise<boolean>;
      installUpdate?: () => Promise<boolean>;
      clearSiteData?: () => Promise<boolean>;
      listSitePermissions?: () => Promise<SitePermission[]>;
      getSitePermissionPolicy?: () => Promise<SitePermissionPolicy>;
      setSitePermissionPolicy?: (policy: SitePermissionPolicy) => Promise<SitePermissionPolicy | false>;
      revokeSitePermission?: (origin: string, permission: string) => Promise<boolean>;
      resetSitePermissions?: () => Promise<boolean>;
      readDiagnostics?: () => Promise<string>;
      clearDiagnostics?: () => Promise<boolean>;
      listProfiles?: () => Promise<{ activeProfileId: string; profiles: BrowserProfile[] } | null>;
      readSecureProfileData?: () => Promise<{ available: boolean; backend?: string; data: { customers: Customer[]; orders: ServiceOrder[]; groups?: BookmarkGroup[]; notices?: Notice[]; history?: HistoryEntry[]; downloads?: DownloadEntry[]; preferences?: { theme?: 'light'|'dark'; dashboardBackground?: string; dashboardWidgets?: Record<string, boolean>; dashboardNote?: string; dashboardTasks?: Array<{id:string;text:string;done:boolean}>; dashboardShortcuts?: Array<{id:string;title:string;url:string}> } } | null; error?: string }>;
      writeSecureProfileData?: (data: { customers: Customer[]; orders: ServiceOrder[]; groups?: BookmarkGroup[]; notices?: Notice[]; history?: HistoryEntry[]; downloads?: DownloadEntry[]; preferences?: { theme: 'light'|'dark'; dashboardBackground: string; dashboardWidgets: Record<string, boolean>; dashboardNote: string; dashboardTasks: Array<{id:string;text:string;done:boolean}>; dashboardShortcuts: Array<{id:string;title:string;url:string}> } }) => Promise<boolean>;
      createProfile?: (name: string) => Promise<BrowserProfile | null>;
      switchProfile?: (id: string) => Promise<{ activeProfileId: string; profiles: BrowserProfile[] } | null>;
      deleteProfile?: (id: string) => Promise<{ activeProfileId: string; profiles: BrowserProfile[] } | null>;
      listProfileTabs?: (slot: number) => Promise<ProfileTabsSnapshot | null>;
      controlProfileTab?: (slot: number, command: string, tabId?: number, url?: string) => Promise<boolean>;
      createTab: (id: number, isPrivate?: boolean) => Promise<boolean>;
      openPrivateBrowser?: () => Promise<boolean>;
      activateTab: (id: number) => Promise<boolean>;
      detachTab?: (id: number) => Promise<boolean>;
      closeTab: (id: number) => Promise<boolean>;
      navigate: (url: string, id: number) => Promise<void>;
      goBack: (id: number) => Promise<void>;
      goForward: (id: number) => Promise<void>;
      reload: (id: number) => Promise<void>;
      showBrowser: (visible: boolean, id?: number) => Promise<void>;
      openDownload?: (id: string, savedPath?: string) => Promise<void>;
      cancelDownload?: (id: string) => Promise<void>;
      pauseDownload?: (id: string) => Promise<boolean>;
      resumeDownload?: (id: string) => Promise<boolean>;
      revealDownload?: (savedPath: string) => Promise<boolean>;
    };
  }
}

const scopedStorageKey = (key: string) => key + '.' + (localStorage.getItem('karsabt.activeProfile') || 'default');

const profileLockKey = (profileId: string) => 'karsabt.profileLock.' + profileId;
const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));
async function deriveProfilePassword(password: string, salt: Uint8Array) {
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBuffer, iterations: 210000, hash: 'SHA-256' }, material, 256);
  return toBase64(new Uint8Array(bits));
}


function readStoredTabs(): Tab[] {
  try {
    const raw = localStorage.getItem(scopedStorageKey('karsabt.sessionTabs'));
    if (!raw) return [{ id: 1, title: 'صفحه اصلی', url: '' }];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [{ id: 1, title: 'صفحه اصلی', url: '' }];
    const restored = parsed.slice(0, 20).flatMap((item: unknown) => {
      if (!item || typeof item !== 'object') return [];
      const tab = item as Partial<Tab>;
      const id = Number(tab.id);
      const url = typeof tab.url === 'string' && (tab.url.startsWith('https://') || tab.url.startsWith('http://')) ? tab.url : '';
      if (!Number.isSafeInteger(id) || id < 1 || tab.isPrivate === true) return [];
      return [{ id, title: typeof tab.title === 'string' ? tab.title.slice(0, 160) : 'تب بازیابی‌شده', url, pinned: tab.pinned === true, group: typeof tab.group === 'string' ? tab.group.slice(0, 32) : '' }];
    });
    return restored.length ? restored : [{ id: 1, title: 'صفحه اصلی', url: '' }];
  } catch {
    return [{ id: 1, title: 'صفحه اصلی', url: '' }];
  }
}

const defaultGroups: BookmarkGroup[] = [
  { id: 'government', title: 'خدمات دولت و مجوزها', icon: 'landmark', items: [
    { id: 'mygov', title: 'پنجره ملی خدمات دولت', url: 'https://my.gov.ir', description: 'خدمات یکپارچه دولت', pinned: true },
    { id: 'mojavez', title: 'درگاه ملی مجوزها', url: 'https://mojavez.ir', description: 'درخواست و پیگیری مجوزهای کسب‌وکار', pinned: true },
    { id: 'iran-gov', title: 'پایگاه اطلاع‌رسانی دولت', url: 'https://dolat.ir', description: 'اخبار و اطلاعیه‌های دولت' },
    { id: 'epl', title: 'پنجره واحد خدمات الکترونیک', url: 'https://iran.gov.ir', description: 'درگاه خدمات و اطلاعات عمومی' }
  ]},
  { id: 'business', title: 'ثبت، مالیات و کسب‌وکار', icon: 'business', items: [
    { id: 'ssaa', title: 'سازمان ثبت اسناد و املاک', url: 'https://ssaa.ir', description: 'خدمات ثبتی و اسناد رسمی' },
    { id: 'company-registration', title: 'سامانه ثبت شرکت‌ها', url: 'https://irsherkat.ssaa.ir', description: 'ثبت تأسیس و تغییرات شرکت‌ها' },
    { id: 'tax', title: 'سازمان امور مالیاتی', url: 'https://tax.gov.ir', description: 'خدمات و پرونده مالیاتی', pinned: true },
    { id: 'my-tax', title: 'درگاه ملی خدمات مالیاتی', url: 'https://my.tax.gov.ir', description: 'ورود به پرونده و خدمات مالیاتی' },
    { id: 'tamin', title: 'تأمین اجتماعی', url: 'https://tamin.ir', description: 'خدمات بیمه‌ای و سوابق' },
    { id: 'eservices-tamin', title: 'خدمات غیرحضوری تأمین اجتماعی', url: 'https://eservices.tamin.ir', description: 'بیمه‌شدگان و کارفرمایان' },
    { id: 'khodnevis', title: 'سامانه خودنویس', url: 'https://khodnevis.mrud.ir', description: 'تنظیم و ثبت قراردادهای ملکی' },
    { id: 'iranamlaak', title: 'سامانه املاک و اسکان', url: 'https://amlak.mrud.ir', description: 'ثبت اطلاعات املاک و سکونت' }
  ]},
  { id: 'legal', title: 'خدمات قضایی و حقوقی', icon: 'file', items: [
    { id: 'adliran', title: 'درگاه خدمات قضایی', url: 'https://adliran.ir', description: 'خدمات الکترونیک قضایی و ثنا', pinned: true },
    { id: 'sana', title: 'سامانه ثنا', url: 'https://sana.adliran.ir', description: 'ثبت‌نام و احراز هویت ثنا' },
    { id: 'eblagh', title: 'سامانه ابلاغ الکترونیک', url: 'https://eblagh.adliran.ir', description: 'مشاهده ابلاغیه‌های قضایی' }
  ]},
  { id: 'registration', title: 'آموزش و آزمون‌ها', icon: 'graduation', items: [
    { id: 'sanjesh', title: 'سازمان سنجش آموزش کشور', url: 'https://www.sanjesh.org', description: 'آزمون‌ها و پذیرش دانشجو', pinned: true },
    { id: 'azmoon', title: 'مرکز آزمون دانشگاه آزاد', url: 'https://azmoon.org', description: 'آزمون و پذیرش دانشگاه آزاد' },
    { id: 'medu', title: 'وزارت آموزش و پرورش', url: 'https://medu.gov.ir', description: 'خدمات و اطلاعیه‌های آموزش‌وپرورش' },
    { id: 'edu', title: 'وزارت علوم', url: 'https://msrt.ir', description: 'اطلاعیه‌ها و خدمات آموزش عالی' }
  ]},
  { id: 'appointments', title: 'نوبت‌دهی و سلامت', icon: 'health', items: [
    { id: 'mygov-health', title: 'پنجره ملی خدمات دولت', url: 'https://my.gov.ir', description: 'دسترسی به خدمات عمومی دولت' },
    { id: 'salamat', title: 'سامانه سلامت ایرانیان', url: 'https://salamat.gov.ir', description: 'درگاه خدمات سلامت' },
    { id: 'behdasht', title: 'وزارت بهداشت', url: 'https://behdasht.gov.ir', description: 'اطلاعیه‌ها و خدمات سلامت' }
  ]},
  { id: 'transport', title: 'خودرو، راهور و حمل‌ونقل', icon: 'car', items: [
    { id: 'rahvar', title: 'پلیس راهور ۱۲۰', url: 'https://rahvar120.ir', description: 'خدمات راهنمایی و رانندگی', pinned: true },
    { id: 'sakha', title: 'سامانه سخا', url: 'https://sakha.epolice.ir', description: 'خدمات انتظامی و احراز هویت' },
    { id: 'post', title: 'شرکت ملی پست', url: 'https://post.ir', description: 'رهگیری مرسولات و خدمات پستی' }
  ]},
  { id: 'banking', title: 'بانک و پرداخت', icon: 'business', items: [
    { id: 'bank-melli', title: 'بانک ملی ایران', url: 'https://bmi.ir', description: 'درگاه رسمی بانک ملی' },
    { id: 'bank-sepah', title: 'بانک سپه', url: 'https://banksepah.ir', description: 'درگاه رسمی بانک سپه' },
    { id: 'shaparak', title: 'شبکه پرداخت شاپرک', url: 'https://shaparak.ir', description: 'اطلاعات و نظارت بر پرداخت الکترونیک' }
  ]},
  { id: 'utilities', title: 'خدمات عمومی و ارتباطی', icon: 'landmark', items: [
    { id: 'ncr', title: 'سازمان ثبت احوال', url: 'https://www.sabteahval.ir', description: 'خدمات هویتی و ثبت احوال' },
    { id: 'hamrah', title: 'همراه اول', url: 'https://mci.ir', description: 'خدمات مشترکان همراه اول' },
    { id: 'irancell', title: 'ایرانسل', url: 'https://irancell.ir', description: 'خدمات مشترکان ایرانسل' },
    { id: 'postbank', title: 'پست بانک ایران', url: 'https://www.postbank.ir', description: 'خدمات بانکی و شعب' }
  ]},
  { id: 'marketplaces', title: 'خرید، فروش و خدمات آنلاین', icon: 'business', items: [
    { id: 'divar', title: 'دیوار', url: 'https://divar.ir', description: 'آگهی‌های خرید، فروش و خدمات', pinned: true },
    { id: 'sheypoor', title: 'شیپور', url: 'https://www.sheypoor.com', description: 'بازار آگهی‌های آنلاین' },
    { id: 'digikala', title: 'دیجی‌کالا', url: 'https://www.digikala.com', description: 'خرید اینترنتی کالا' },
    { id: 'torob', title: 'ترب', url: 'https://torob.com', description: 'مقایسه قیمت کالاها' },
    { id: 'snapp', title: 'اسنپ', url: 'https://snapp.ir', description: 'خدمات حمل‌ونقل و سفارش آنلاین' },
    { id: 'tapsi', title: 'تپسی', url: 'https://tapsi.ir', description: 'خدمات درخواست خودرو' }
  ]},
  { id: 'calendar', title: 'تقویم و زمان', icon: 'calendar', items: [
    { id: 'timeir', title: 'تقویم رسمی Time.ir', url: 'https://www.time.ir', description: 'تاریخ شمسی، مناسبت‌ها و تعطیلات', pinned: true }
  ]}
];

function mergeDefaultGroups(savedGroups: BookmarkGroup[]): BookmarkGroup[] {
  if (!Array.isArray(savedGroups)) return defaultGroups;
  const merged = savedGroups.map(group => {
    const defaults = defaultGroups.find(item => item.id === group.id);
    if (!defaults || !Array.isArray(group.items)) return group;
    const known = new Set(group.items.map(item => item.id));
    return { ...group, items: [...group.items, ...defaults.items.filter(item => !known.has(item.id))] };
  });
  const knownGroups = new Set(merged.map(group => group.id));
  for (const group of defaultGroups) if (!knownGroups.has(group.id)) merged.push(group);
  return merged;
}

const iconFor = (name: string) => {
  const props = { size: 18, strokeWidth: 1.8 };
  switch (name) {
    case 'graduation': return <GraduationCap {...props}/>;
    case 'calendar': return <CalendarDays {...props}/>;
    case 'landmark': return <Landmark {...props}/>;
    case 'business': return <Building2 {...props}/>;
    case 'car': return <Car {...props}/>;
    case 'health': return <Stethoscope {...props}/>;
    default: return <FileText {...props}/>;
  }
};

function readStoredGroups(): BookmarkGroup[] {
  try {
    const storageKey = scopedStorageKey('karsabt.bookmarkGroups');
    const raw = localStorage.getItem(storageKey);
    if (!raw) { localStorage.setItem(scopedStorageKey('karsabt.catalogVersion'), '2'); return defaultGroups; }
    const saved = JSON.parse(raw) as BookmarkGroup[];
    if (!Array.isArray(saved)) return defaultGroups;
    const versionKey = scopedStorageKey('karsabt.catalogVersion');
    if (localStorage.getItem(versionKey) !== '2') {
      const merged = mergeDefaultGroups(saved);
      localStorage.setItem(storageKey, JSON.stringify(merged));
      localStorage.setItem(versionKey, '2');
      return merged;
    }
    return saved;
  } catch { return defaultGroups; }
}

function readStoredHistory(): HistoryEntry[] {
  try { const raw = localStorage.getItem(scopedStorageKey('karsabt.history')); if (raw) return JSON.parse(raw) as HistoryEntry[]; } catch { /* use empty history */ }
  return [];
}


function readStoredDownloads(): DownloadEntry[] {
  try {
    const raw = localStorage.getItem(scopedStorageKey('karsabt.downloads'));
    if (!raw) return [];
    const items = JSON.parse(raw) as DownloadEntry[];
    if (!Array.isArray(items)) return [];
    return items.slice(0, 500).map(item => item.state === 'progressing' ? { ...item, state: 'interrupted' } : item);
  } catch { return []; }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '۰ بایت';
  if (bytes < 1024) return Math.round(bytes).toLocaleString('fa-IR') + ' بایت';
  const units = ['KB', 'MB', 'GB', 'TB']; let value = bytes / 1024; let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return value.toFixed(value >= 100 ? 0 : 1) + ' ' + units[unit];
}
function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 60) return Math.ceil(seconds).toLocaleString('fa-IR') + ' ثانیه';
  if (seconds < 3600) return Math.floor(seconds / 60).toLocaleString('fa-IR') + ' دقیقه';
  return Math.floor(seconds / 3600).toLocaleString('fa-IR') + ' ساعت و ' + Math.floor((seconds % 3600) / 60).toLocaleString('fa-IR') + ' دقیقه';
}

function readStoredNotices(): Notice[] {
  try {
    const raw = localStorage.getItem(scopedStorageKey('karsabt.notices'));
    if (raw) return JSON.parse(raw) as Notice[];
  } catch { /* use empty state */ }
  return [];
}

export default function App() {
  const [widgetVisibility, setWidgetVisibility] = useState<Record<string, boolean>>(() => {
    try { const saved = localStorage.getItem(scopedStorageKey('karsabt.dashboardWidgets')); return saved ? { notes: true, tasks: true, calendar: true, ...JSON.parse(saved) } : { notes: true, tasks: true, calendar: true }; }
    catch { return { notes: true, tasks: true, calendar: true }; }
  });
  const [showWidgetPicker, setShowWidgetPicker] = useState(false);
  const [dashboardNote, setDashboardNote] = useState(() => localStorage.getItem(scopedStorageKey('karsabt.dashboardNote')) || '');
  const [dailyTasks, setDailyTasks] = useState<Array<{id:string;text:string;done:boolean}>>(() => {
    try { const saved = localStorage.getItem(scopedStorageKey('karsabt.dashboardTasks')); const parsed = saved ? JSON.parse(saved) : []; return Array.isArray(parsed) ? parsed : []; }
    catch { return []; }
  });
  const [taskDraft, setTaskDraft] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => localStorage.getItem(scopedStorageKey('karsabt.theme')) === 'dark' ? 'dark' : 'light');
  const [dashboardBackground, setDashboardBackground] = useState(() => localStorage.getItem(scopedStorageKey('karsabt.dashboardBackground')) || 'ocean');
  const [dashboardShortcuts, setDashboardShortcuts] = useState<Array<{id:string;title:string;url:string}>>(() => {
    try { const saved = localStorage.getItem(scopedStorageKey('karsabt.dashboardShortcuts')); const parsed = saved ? JSON.parse(saved) : []; return Array.isArray(parsed) ? parsed.filter((item:any) => item && typeof item.id === 'string' && typeof item.title === 'string' && typeof item.url === 'string').slice(0,12) : []; }
    catch { return []; }
  });
  const [showShortcutForm, setShowShortcutForm] = useState(false);
  const [editingShortcutId, setEditingShortcutId] = useState<string | null>(null);
  const [shortcutTitle, setShortcutTitle] = useState('');
  const [shortcutUrl, setShortcutUrl] = useState('');
  const [activeProfileId, setActiveProfileId] = useState(localStorage.getItem('karsabt.activeProfile') || 'default');
  const [secureDataProfileId, setSecureDataProfileId] = useState('');
  const [secureDataEnabled, setSecureDataEnabled] = useState(false);
  useEffect(() => { if (secureDataEnabled || secureDataProfileId !== activeProfileId) return; localStorage.setItem(scopedStorageKey('karsabt.dashboardBackground'), dashboardBackground); }, [secureDataEnabled, secureDataProfileId, activeProfileId, dashboardBackground]);
  useEffect(() => { if (secureDataEnabled || secureDataProfileId !== activeProfileId) return; localStorage.setItem(scopedStorageKey('karsabt.dashboardShortcuts'), JSON.stringify(dashboardShortcuts)); }, [secureDataEnabled, secureDataProfileId, activeProfileId, dashboardShortcuts]);
  useEffect(() => { if (secureDataEnabled || secureDataProfileId !== activeProfileId) return; localStorage.setItem(scopedStorageKey('karsabt.theme'), theme); }, [secureDataEnabled, secureDataProfileId, activeProfileId, theme]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);

  return () => window.clearInterval(timer);
  }, []);
  const [url, setUrl] = useState('');
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
  const [profileTabs, setProfileTabs] = useState<ProfileTabsSnapshot | null>(null);
  const [profileTabsLoading, setProfileTabsLoading] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [secureDataReady, setSecureDataReady] = useState(false);
  const [secureDataMessage, setSecureDataMessage] = useState('');
  const [profileLockReady, setProfileLockReady] = useState(false);
  const [profileLocked, setProfileLocked] = useState(false);
  const [profileHasPassword, setProfileHasPassword] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [diagnostics, setDiagnostics] = useState('');
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [diagnosticsMessage, setDiagnosticsMessage] = useState('');
  const [siteDataMessage, setSiteDataMessage] = useState('');
  const [sitePermissions, setSitePermissions] = useState<SitePermission[]>([]);
  const [sitePermissionsLoading, setSitePermissionsLoading] = useState(false);
  const [sitePermissionsMessage, setSitePermissionsMessage] = useState('');
  const [sitePermissionPolicy, setSitePermissionPolicy] = useState<SitePermissionPolicy>({ defaultPolicy: 'ask', blockedPermissions: [] });
  const [sitePermissionPolicySaving, setSitePermissionPolicySaving] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');
  const [updateState, setUpdateState] = useState<{status:string;version:string;currentVersion:string;supported:boolean;message:string;percent:number}>({status:'idle',version:'',currentVersion:'',supported:false,message:'برای بررسی نسخه جدید اقدام کنید.',percent:0});
  const [tabs, setTabs] = useState<Tab[]>(readStoredTabs);
  const [draggedTabId, setDraggedTabId] = useState<number | null>(null);
  const [dropTargetTabId, setDropTargetTabId] = useState<number | null>(null);
  const [closedTabs, setClosedTabs] = useState<Array<{title:string;url:string;group?:string}>>(() => {
    try { const raw = localStorage.getItem(scopedStorageKey('karsabt.closedTabs')); const parsed = raw ? JSON.parse(raw) : []; return Array.isArray(parsed) ? parsed.filter((item:any) => item && typeof item.title === 'string' && typeof item.url === 'string' && (!item.url || /^https?:/i.test(item.url))).slice(0,20) : []; } catch { return []; }
  });
  const [active, setActive] = useState(() => {
    const saved = Number(localStorage.getItem(scopedStorageKey('karsabt.activeTab')));
    const restored = readStoredTabs();
    return restored.some(tab => tab.id === saved) ? saved : restored[0]?.id || 1;
  });
  const [section, setSection] = useState('home');
  const [groups, setGroups] = useState<BookmarkGroup[]>(readStoredGroups);
  const [notices, setNotices] = useState<Notice[]>(readStoredNotices);
  const [history, setHistory] = useState<HistoryEntry[]>(readStoredHistory);
  const [historySearch, setHistorySearch] = useState('');
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<string[]>([]);
  const [downloads, setDownloads] = useState<DownloadEntry[]>(readStoredDownloads);
  const [query, setQuery] = useState('');
  const [bookmarkSort, setBookmarkSort] = useState<'custom' | 'title'>('custom');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [noticeFilter, setNoticeFilter] = useState('all');
  const [showBookmarkForm, setShowBookmarkForm] = useState(false);
  const [editingBookmark, setEditingBookmark] = useState<{ groupId: string; bookmarkId: string } | null>(null);
  const [bookmarkTitle, setBookmarkTitle] = useState('');
  const [bookmarkUrl, setBookmarkUrl] = useState('');
  const [bookmarkGroup, setBookmarkGroup] = useState(defaultGroups[0].id);
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [noticeReminder, setNoticeReminder] = useState('');
  const [showNoticeForm, setShowNoticeForm] = useState(false);
  const [noticeSearch, setNoticeSearch] = useState('');
  const [customers, setCustomers] = useState<Customer[]>(() => {
    try { const raw = localStorage.getItem(scopedStorageKey('karsabt.customers')); const parsed = raw ? JSON.parse(raw) : []; return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  });
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');
  const [orders, setOrders] = useState<ServiceOrder[]>(() => {
    try { const raw = localStorage.getItem(scopedStorageKey('karsabt.orders')); const parsed = raw ? JSON.parse(raw) : []; return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  });
  const [showOrderForm, setShowOrderForm] = useState(false);
  const [orderCustomerId, setOrderCustomerId] = useState('');
  const [orderService, setOrderService] = useState('');
  const [orderAmount, setOrderAmount] = useState('');
  const [orderStatus, setOrderStatus] = useState<ServiceOrder['status']>('new');
  const [orderSearch, setOrderSearch] = useState('');

  useEffect(() => { if (secureDataEnabled || secureDataProfileId !== activeProfileId) return; localStorage.setItem(scopedStorageKey('karsabt.dashboardWidgets'), JSON.stringify(widgetVisibility)); }, [secureDataEnabled, secureDataProfileId, activeProfileId, widgetVisibility]);
  useEffect(() => { if (secureDataEnabled || secureDataProfileId !== activeProfileId) return; localStorage.setItem(scopedStorageKey('karsabt.dashboardNote'), dashboardNote); }, [secureDataEnabled, secureDataProfileId, activeProfileId, dashboardNote]);
  useEffect(() => { if (secureDataEnabled || secureDataProfileId !== activeProfileId) return; localStorage.setItem(scopedStorageKey('karsabt.dashboardTasks'), JSON.stringify(dailyTasks)); }, [secureDataEnabled, secureDataProfileId, activeProfileId, dailyTasks]);
  useEffect(() => { if (secureDataEnabled || secureDataProfileId !== activeProfileId) return; localStorage.setItem(scopedStorageKey('karsabt.bookmarkGroups'), JSON.stringify(groups)); }, [secureDataEnabled, secureDataProfileId, activeProfileId, groups]);
  useEffect(() => { if (secureDataEnabled || secureDataProfileId !== activeProfileId) return; localStorage.setItem(scopedStorageKey('karsabt.notices'), JSON.stringify(notices)); }, [secureDataEnabled, secureDataProfileId, activeProfileId, notices]);


  useEffect(() => {
    if (!secureDataReady || secureDataProfileId !== activeProfileId || secureDataEnabled) return;
    localStorage.setItem(scopedStorageKey('karsabt.customers'), JSON.stringify(customers));
  }, [customers, secureDataReady, secureDataEnabled, activeProfileId]);
  useEffect(() => {
    if (!secureDataReady || secureDataProfileId !== activeProfileId || secureDataEnabled) return;
    localStorage.setItem(scopedStorageKey('karsabt.orders'), JSON.stringify(orders));
  }, [orders, secureDataReady, secureDataEnabled, activeProfileId]);

  useEffect(() => {
    if (!profileReady || !profileLockReady || profileLocked) return;
    setSecureDataReady(false);
    setSecureDataProfileId('');
    setSecureDataEnabled(false);
    let cancelled = false;
    const legacyKeys = ['karsabt.customers','karsabt.orders','karsabt.bookmarkGroups','karsabt.notices','karsabt.history','karsabt.downloads','karsabt.dashboardWidgets','karsabt.dashboardNote','karsabt.dashboardTasks','karsabt.theme','karsabt.dashboardBackground','karsabt.dashboardShortcuts'];
    const readJson = <T,>(key: string, fallback: T): T => {
      try { const raw = localStorage.getItem(scopedStorageKey(key)); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
    };
    const readLegacyPayload = () => ({
      customers: readJson<Customer[]>('karsabt.customers', []),
      orders: readJson<ServiceOrder[]>('karsabt.orders', []),
      groups: readJson<BookmarkGroup[]>('karsabt.bookmarkGroups', []),
      notices: readJson<Notice[]>('karsabt.notices', []),
      history: readJson<HistoryEntry[]>('karsabt.history', []),
      downloads: readJson<DownloadEntry[]>('karsabt.downloads', []),
      preferences: {
        theme: localStorage.getItem(scopedStorageKey('karsabt.theme')) === 'dark' ? 'dark' as const : 'light' as const,
        dashboardBackground: localStorage.getItem(scopedStorageKey('karsabt.dashboardBackground')) || 'ocean',
        dashboardWidgets: readJson<Record<string, boolean>>('karsabt.dashboardWidgets', { notes: true, tasks: true, calendar: true }),
        dashboardNote: localStorage.getItem(scopedStorageKey('karsabt.dashboardNote')) || '',
        dashboardTasks: readJson<Array<{id:string;text:string;done:boolean}>>('karsabt.dashboardTasks', []),
        dashboardShortcuts: readJson<Array<{id:string;title:string;url:string}>>('karsabt.dashboardShortcuts', [])
      }
    });
    const applyWorkspacePayload = (saved: ReturnType<typeof readLegacyPayload>) => {
      setCustomers(saved.customers); setOrders(saved.orders); setGroups(saved.groups);
      setNotices(saved.notices); setHistory(saved.history); setDownloads(saved.downloads);
      setTheme(saved.preferences.theme); setDashboardBackground(saved.preferences.dashboardBackground);
      setWidgetVisibility(saved.preferences.dashboardWidgets); setDashboardNote(saved.preferences.dashboardNote);
      setDailyTasks(saved.preferences.dashboardTasks); setDashboardShortcuts(saved.preferences.dashboardShortcuts);
    };
    const clearLegacy = () => legacyKeys.forEach(key => localStorage.removeItem(scopedStorageKey(key)));
    const clearWorkspace = () => {
      setCustomers([]); setOrders([]); setGroups([]); setNotices([]); setHistory([]); setDownloads([]);
      setTheme('light'); setDashboardBackground('ocean');
      setWidgetVisibility({ notes: true, tasks: true, calendar: true });
      setDashboardNote(''); setDailyTasks([]); setDashboardShortcuts([]);
    };
    async function loadSensitiveProfileData() {
      const bridge = window.cafeBrowser;
      if (!bridge?.readSecureProfileData || !bridge?.writeSecureProfileData) {
        applyWorkspacePayload(readLegacyPayload());
        if (!cancelled) { setSecureDataProfileId(activeProfileId); setSecureDataReady(true); }
        return;
      }
      try {
        const result = await bridge.readSecureProfileData();
        if (cancelled) return;
        if (!result.available) {
          applyWorkspacePayload(readLegacyPayload());
          setSecureDataMessage('ذخیره‌سازی رمزنگاری‌شده بومی در این محیط در دسترس نیست؛ اطلاعات این پروفایل از فضای محلی خوانده می‌شوند.');
          setSecureDataProfileId(activeProfileId);
          setSecureDataReady(true);
          return;
        }
        setSecureDataEnabled(true);
        if (result.data) {
          const saved = result.data;
          const normalized = {
            customers: Array.isArray(saved.customers) ? saved.customers : [],
            orders: Array.isArray(saved.orders) ? saved.orders : [],
            groups: mergeDefaultGroups(Array.isArray(saved.groups) ? saved.groups : []),
            notices: Array.isArray(saved.notices) ? saved.notices : [],
            history: Array.isArray(saved.history) ? saved.history : [],
            downloads: Array.isArray(saved.downloads) ? saved.downloads : [],
            preferences: { ...readLegacyPayload().preferences, ...(saved.preferences || {}) }
          };
          applyWorkspacePayload(normalized as ReturnType<typeof readLegacyPayload>);
          clearLegacy();
          setSecureDataMessage('اطلاعات کاری و تنظیمات این پروفایل با رمزنگاری بومی دستگاه نگهداری می‌شوند.');
        } else if (result.error) {
          clearWorkspace();
          setSecureDataEnabled(false);
          setSecureDataMessage('خواندن اطلاعات رمزنگاری‌شده ناموفق بود؛ اطلاعات این پروفایل برای جلوگیری از نمایش داده‌های اشتباه مسدود شد.');
          setSecureDataProfileId(activeProfileId);
          setSecureDataReady(true);
          return;
        } else {
          const legacy = readLegacyPayload();
          applyWorkspacePayload(legacy);
          const migrated = await bridge.writeSecureProfileData(legacy);
          if (cancelled) return;
          if (migrated) {
            clearLegacy();
            setSecureDataMessage('اطلاعات قبلی پروفایل به مخزن رمزنگاری‌شده منتقل شدند.');
          } else {
            setSecureDataEnabled(false);
            setSecureDataMessage('انتقال امن اطلاعات انجام نشد؛ نسخه قبلی حفظ شده است.');
          }
        }
        if (!cancelled) { setSecureDataProfileId(activeProfileId); setSecureDataReady(true); }
      } catch {
        if (!cancelled) {
          clearWorkspace();
          setSecureDataEnabled(false);
          setSecureDataMessage('خطا در آماده‌سازی مخزن امن؛ برای جلوگیری از نمایش اطلاعات پروفایل دیگر، میزکار مسدود شد.');
          setSecureDataProfileId(activeProfileId);
          setSecureDataReady(true);
        }
      }
    }
    void loadSensitiveProfileData();
    return () => { cancelled = true; };
  }, [profileReady, profileLockReady, profileLocked, activeProfileId]);

  useEffect(() => {
    if (!secureDataReady || secureDataProfileId !== activeProfileId || !secureDataEnabled || profileLocked || !window.cafeBrowser?.writeSecureProfileData) return;
    let cancelled = false;
    const payload = {
      customers, orders, groups, notices, history: history.slice(0, 1000), downloads: downloads.slice(0, 500),
      preferences: { theme, dashboardBackground, dashboardWidgets: widgetVisibility, dashboardNote, dashboardTasks: dailyTasks, dashboardShortcuts }
    };
    const timer = window.setTimeout(() => {
      void window.cafeBrowser!.writeSecureProfileData!(payload).then(saved => {
        if (!cancelled && !saved) setSecureDataMessage('ذخیره‌سازی رمزنگاری‌شده ناموفق بود؛ تغییرات اخیر ممکن است ذخیره نشده باشند.');
      }).catch(() => { if (!cancelled) setSecureDataMessage('ارتباط با مخزن امن قطع شد.'); });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [customers, orders, groups, notices, history, downloads, theme, dashboardBackground, widgetVisibility, dashboardNote, dailyTasks, dashboardShortcuts, secureDataReady, secureDataProfileId, secureDataEnabled, profileLocked, activeProfileId]);

  useEffect(() => {
    const checkReminders = () => {
      const now = Date.now();
      setNotices(old => {
        let changed = false;
        const next = old.map(notice => {
          if (notice.remindAt && !notice.notified && Date.parse(notice.remindAt) <= now) {
            changed = true;
            return { ...notice, notified: true, read: false, priority: 'high' as const };
          }
          return notice;
        });
        return changed ? next : old;
      });
    };
    checkReminders();
    const timer = window.setInterval(checkReminders, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => { if (secureDataEnabled || secureDataProfileId !== activeProfileId) return; localStorage.setItem(scopedStorageKey('karsabt.history'), JSON.stringify(history.slice(0, 1000))); }, [secureDataEnabled, secureDataProfileId, activeProfileId, history]);
  useEffect(() => { if (secureDataEnabled || secureDataProfileId !== activeProfileId) return; localStorage.setItem(scopedStorageKey('karsabt.downloads'), JSON.stringify(downloads.slice(0, 500))); }, [secureDataEnabled, secureDataProfileId, activeProfileId, downloads]);
  useEffect(() => { if (!profileReady || !secureDataReady || secureDataProfileId !== activeProfileId) return; try { localStorage.setItem(scopedStorageKey('karsabt.closedTabs'), JSON.stringify(closedTabs.slice(0,20))); } catch { /* best-effort recovery */ } }, [closedTabs, profileReady, secureDataReady, secureDataProfileId, activeProfileId]);
  useEffect(() => {
    if (!profileReady || !secureDataReady || secureDataProfileId !== activeProfileId) return;
    const persistentTabs = tabs.filter(tab => !tab.isPrivate).slice(0, 20);
    try {
      localStorage.setItem(scopedStorageKey('karsabt.sessionTabs'), JSON.stringify(persistentTabs));
      if (persistentTabs.some(tab => tab.id === active)) {
        localStorage.setItem(scopedStorageKey('karsabt.activeTab'), String(active));
      }
    } catch { /* session recovery is best-effort when local storage is unavailable */ }
  }, [tabs, active, profileReady, secureDataReady, secureDataProfileId, activeProfileId]);
  useEffect(() => {
    if (!profileReady) return;
    let cancelled = false;
    async function restoreBrowserSession() {
      const persistentTabs = tabs.filter(tab => !tab.isPrivate).slice(0, 20);
      if (!window.cafeBrowser || persistentTabs.length === 0) return;
      try {
        for (const tab of persistentTabs) {
          if (cancelled) return;
          await window.cafeBrowser.createTab(tab.id, false);
          if (tab.url) await window.cafeBrowser.navigate(tab.url, tab.id);
        }
        if (cancelled) return;
        const selected = persistentTabs.find(tab => tab.id === active) || persistentTabs[0];
        await window.cafeBrowser.activateTab(selected.id);
        await window.cafeBrowser.showBrowser(Boolean(selected.url), selected.id);
        if (selected.url) {
          setUrl(selected.url);
          setSection('browser');
        }
      } catch (error) {
        console.error('Karsabt session restore failed', error);
      }
    }
    void restoreBrowserSession();
    return () => { cancelled = true; };
  // Restore only after the native active profile has been reconciled with local storage.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileReady]);
  useEffect(() => {
    const receiveHistory = (event: Event) => {
      const entry = (event as CustomEvent<{ url: string; title: string; visitedAt: string }>).detail;
      if (!entry?.url || !/^https?:/i.test(entry.url)) return;
      setHistory(old => [{ id: crypto.randomUUID(), ...entry }, ...old.filter(item => item.url !== entry.url)].slice(0, 1000));
    };
    window.addEventListener('karsabt-history', receiveHistory);
    return () => window.removeEventListener('karsabt-history', receiveHistory);
  }, []);
  useEffect(() => {
    const receive = (event: Event) => {
      const item = (event as CustomEvent<DownloadEntry>).detail;
      if (!item?.id) return;
      setDownloads(old => [{ ...old.find(x => x.id === item.id), ...item }, ...old.filter(x => x.id !== item.id)].slice(0, 500));
    };
    window.addEventListener('karsabt-download', receive);
    return () => window.removeEventListener('karsabt-download', receive);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadProfiles() {
      if (!window.cafeBrowser?.listProfiles) {
        setProfileReady(true);
        return;
      }
      try {
        const result = await window.cafeBrowser.listProfiles();
        if (cancelled) return;
        if (result) {
          setProfiles(result.profiles);
          const storedProfileId = localStorage.getItem('karsabt.activeProfile') || 'default';
          const resolvedProfileId = result.activeProfileId || 'default';
          if (storedProfileId !== resolvedProfileId) {
            localStorage.setItem('karsabt.activeProfile', resolvedProfileId);
            window.location.reload();
            return;
          }
          setActiveProfileId(resolvedProfileId);
        }
      } catch (error) {
        console.error('Karsabt profile initialization failed', error);
      }
      if (!cancelled) setProfileReady(true);
    }
    void loadProfiles();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setProfileLockReady(false);
    setProfileLocked(false);
    setUnlockPassword('');
    setUnlockError('');
    try {
      const saved = localStorage.getItem(profileLockKey(activeProfileId));
      setProfileHasPassword(Boolean(saved));
      setProfileLocked(Boolean(saved));
    } catch {
      setProfileHasPassword(false);
      setProfileLocked(false);
    }
    setProfileLockReady(true);
  }, [activeProfileId]);

  async function configureProfilePassword() {
    const first = window.prompt('رمز جدید پروفایل را وارد کنید (حداقل ۸ نویسه):');
    if (first === null) return;
    if (first.length < 8) { window.alert('رمز باید حداقل ۸ نویسه باشد.'); return; }
    const second = window.prompt('رمز را دوباره وارد کنید:');
    if (first !== second) { window.alert('تکرار رمز مطابقت ندارد.'); return; }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const verifier = await deriveProfilePassword(first, salt);
    localStorage.setItem(profileLockKey(activeProfileId), JSON.stringify({ version: 1, algorithm: 'PBKDF2-SHA256', iterations: 210000, salt: toBase64(salt), verifier }));
    setProfileHasPassword(true);
    setProfileLocked(true);
    setUnlockPassword('');
    window.alert('قفل دسترسی این پروفایل فعال شد.');
  }

  async function unlockCurrentProfile() {
    setUnlockError('');
    try {
      const raw = localStorage.getItem(profileLockKey(activeProfileId));
      if (!raw) { setProfileLocked(false); return; }
      const saved = JSON.parse(raw) as { version?: number; salt?: string; verifier?: string };
      if (saved.version !== 1 || !saved.salt || !saved.verifier) throw new Error('invalid-lock');
      const actual = await deriveProfilePassword(unlockPassword, fromBase64(saved.salt));
      if (actual !== saved.verifier) { setUnlockError('رمز واردشده صحیح نیست.'); return; }
      setSecureDataReady(false);
      setProfileLocked(false);
      setUnlockPassword('');
    } catch {
      setUnlockError('بازکردن پروفایل انجام نشد. اطلاعات قفل معتبر نیست.');
    }
  }

  function removeProfilePassword() {
    const confirmation = window.prompt('برای غیرفعال‌کردن قفل، رمز فعلی را وارد کنید:');
    if (confirmation === null) return;
    void (async () => {
      try {
        const raw = localStorage.getItem(profileLockKey(activeProfileId));
        if (!raw) return;
        const saved = JSON.parse(raw) as { salt: string; verifier: string };
        const actual = await deriveProfilePassword(confirmation, fromBase64(saved.salt));
        if (actual !== saved.verifier) { window.alert('رمز صحیح نیست.'); return; }
        localStorage.removeItem(profileLockKey(activeProfileId));
        setProfileHasPassword(false);
        setSecureDataReady(false);
        setProfileLocked(false);
        window.alert('قفل پروفایل غیرفعال شد.');
      } catch { window.alert('امکان بررسی رمز وجود ندارد.'); }
    })();
  }

  async function refreshProfileTabs() {
    const profile = profiles.find(item => item.id === activeProfileId);
    if (!profile?.slot || !window.cafeBrowser?.listProfileTabs) { setProfileTabs(null); return; }
    setProfileTabsLoading(true);
    try { setProfileTabs(await window.cafeBrowser.listProfileTabs(profile.slot)); }
    finally { setProfileTabsLoading(false); }
  }

  useEffect(() => {
    if (section !== 'profile-tabs') return;
    let disposed = false;
    const refresh = async () => {
      const profile = profiles.find(item => item.id === activeProfileId);
      if (!profile?.slot || !window.cafeBrowser?.listProfileTabs) {
        if (!disposed) setProfileTabs(null);
        return;
      }
      try {
        const snapshot = await window.cafeBrowser.listProfileTabs(profile.slot);
        if (!disposed && snapshot && Array.isArray(snapshot.tabs)) setProfileTabs(snapshot);
      } catch {
        // Keep the last known snapshot when the isolated process is temporarily unavailable.
      }
    };
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 1500);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [section, activeProfileId, profiles]);

  async function controlProfileTab(command: string, tabId = -1, url = '') {
    const profile = profiles.find(item => item.id === activeProfileId);
    if (!profile?.slot || !window.cafeBrowser?.controlProfileTab) return;
    await window.cafeBrowser.controlProfileTab(profile.slot, command, tabId, url);
    window.setTimeout(() => { void refreshProfileTabs(); }, 600);
  }

  async function changeProfile(id: string) {
    if (!id) return;
    const result = await window.cafeBrowser?.switchProfile?.(id);
    if (!result) return;
    localStorage.setItem('karsabt.activeProfile', result.activeProfileId);
    window.location.reload();
  }
  async function addProfile() {
    const name = window.prompt('نام پروفایل جدید را وارد کنید:');
    if (!name?.trim()) return;
    const profile = await window.cafeBrowser?.createProfile?.(name.trim());
    if (!profile) { window.alert("ایجاد پروفایل انجام نشد؛ ممکن است ظرفیت چهار پروفایل اندروید تکمیل شده باشد."); return; }
    setProfiles(old => [...old, profile]);
    await changeProfile(profile.id);
  }

  async function removeProfile() {
    if (!activeProfileId || !window.cafeBrowser?.deleteProfile) return;
    const profile = profiles.find(item => item.id === activeProfileId);
    if (!profile || !window.confirm("پروفایل «" + profile.name + "» و تمام کوکی‌ها، نشست‌ها و داده‌های وب آن حذف شود؟")) return;
    const result = await window.cafeBrowser.deleteProfile(activeProfileId);
    if (!result) { window.alert("حذف پروفایل انجام نشد."); return; }
    setProfiles(result.profiles);
    setActiveProfileId(result.activeProfileId);
    localStorage.setItem('karsabt.activeProfile', result.activeProfileId);
    if (result.activeProfileId) window.location.reload();
  }

  function addCustomer(e: FormEvent) {
    e.preventDefault();
    if (!customerName.trim() || !customerPhone.trim()) return;
    setCustomers(old => [{ id: crypto.randomUUID(), name: customerName.trim().slice(0, 100), phone: customerPhone.trim().slice(0, 30), notes: customerNotes.trim().slice(0, 1000), createdAt: new Date().toISOString() }, ...old]);
    setCustomerName(''); setCustomerPhone(''); setCustomerNotes(''); setShowCustomerForm(false);
  }

  function removeCustomer(id: string) {
    const customer = customers.find(item => item.id === id);
    if (!customer || !window.confirm('مشتری «' + customer.name + '» و سفارش‌های ثبت‌شده برای او حذف شوند؟')) return;
    setCustomers(old => old.filter(item => item.id !== id));
    setOrders(old => old.filter(item => item.customerId !== id));
  }

  function addOrder(e: FormEvent) {
    e.preventDefault();
    const amount = Number(orderAmount);
    if (!orderCustomerId || !orderService.trim() || !Number.isFinite(amount) || amount < 0) return;
    setOrders(old => [{ id: crypto.randomUUID(), customerId: orderCustomerId, service: orderService.trim().slice(0, 120), amount, status: orderStatus, createdAt: new Date().toISOString() }, ...old]);
    setOrderService(''); setOrderAmount(''); setOrderCustomerId(''); setOrderStatus('new'); setShowOrderForm(false);
  }

  function exportOrdersCsv() {
    const safe = (value: string | number) => {
      let text = String(value);
      if (/^[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const statusLabels = { new: 'جدید', 'in-progress': 'در حال انجام', done: 'تکمیل‌شده', cancelled: 'لغوشده' };
    const rows = [
      ['مشتری', 'شماره تماس', 'خدمت', 'مبلغ تومان', 'وضعیت', 'تاریخ ثبت'],
      ...orders.map(order => {
        const customer = customers.find(item => item.id === order.customerId);
        return [customer?.name || 'مشتری حذف‌شده', customer?.phone || '', order.service, order.amount, statusLabels[order.status], new Date(order.createdAt).toLocaleString('fa-IR')];
      })
    ];
    const csv = '\uFEFF' + rows.map(row => row.map(value => safe(value)).join(',')).join('\r\n');
    const href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = href; link.download = 'karsabt-orders.csv'; link.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  function removeOrder(id: string) {
    if (window.confirm('این سفارش حذف شود؟')) setOrders(old => old.filter(order => order.id !== id));
  }

  function updateOrderStatus(id: string, status: ServiceOrder['status']) {
    setOrders(old => old.map(order => order.id === id ? { ...order, status } : order));
  }

  async function exportWorkspaceBackup() {
    const password = window.prompt('برای ساخت فایل پشتیبان رمزنگاری‌شده، یک رمز قوی وارد کنید (حداقل ۱۰ نویسه):');
    if (password === null) return;
    if (password.length < 10) { setBackupMessage('رمز پشتیبان باید حداقل ۱۰ نویسه باشد.'); return; }
    const confirmation = window.prompt('رمز پشتیبان را دوباره وارد کنید:');
    if (confirmation !== password) { setBackupMessage('تکرار رمز مطابقت ندارد.'); return; }
    try {
      const backup = {
        product: 'Karsabt Browser',
        schemaVersion: 4,
        exportedAt: new Date().toISOString(),
        profileId: activeProfileId,
        profileName: profiles.find(profile => profile.id === activeProfileId)?.name || 'پروفایل فعلی',
        data: {
          groups, notices, history, customers, orders,
          downloads,
          preferences: {
            theme, dashboardBackground, dashboardWidgets: widgetVisibility,
            dashboardNote, dashboardTasks: dailyTasks, dashboardShortcuts
          }
        }
      };
      const envelope = await encryptBackupPayload(backup, password);
      const blob = new Blob([JSON.stringify(envelope)], { type: 'application/vnd.karsabt.encrypted-backup+json' });
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = 'karsabt-encrypted-backup.kbackup';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      setBackupMessage('فایل پشتیبان رمزنگاری‌شده ساخته شد. برای بازیابی روی دستگاه دیگر، همین فایل و رمز آن را نگه دارید.');
    } catch {
      setBackupMessage('ساخت فایل پشتیبان رمزنگاری‌شده ناموفق بود.');
    }
  }

  async function importWorkspaceBackup(file: File) {
    if (file.size > 30 * 1024 * 1024) { setBackupMessage('حجم فایل پشتیبان نباید بیشتر از ۳۰ مگابایت باشد.'); return; }
    try {
      let backup = JSON.parse(await file.text());
      if (backup?.format !== 'karsabt-encrypted-backup' &&
          !window.confirm('این فایل پشتیبان قدیمی و بدون رمزنگاری است. فقط در صورت اعتماد به منبع فایل ادامه دهید.')) return;
      if (backup?.format === 'karsabt-encrypted-backup') {
        const password = window.prompt('رمز فایل پشتیبان را وارد کنید:');
        if (password === null) return;
        backup = await decryptBackupEnvelope(backup, password);
      }
      const data = backup?.data;
      if (backup?.product !== 'Karsabt Browser' || ![1, 2, 3, 4].includes(backup?.schemaVersion) || !data ||
          !Array.isArray(data.groups) || !Array.isArray(data.notices) || !Array.isArray(data.history) ||
          !Array.isArray(data.customers) || !Array.isArray(data.orders)) {
        throw new Error('ساختار یا نسخه فایل پشتیبان معتبر نیست.');
      }
      if ([data.groups.length, data.notices.length, data.history.length, data.customers.length, data.orders.length].some(n => n > 5000)) {
        throw new Error('تعداد رکوردهای فایل از حد مجاز بیشتر است.');
      }
      if (data.downloads !== undefined && !Array.isArray(data.downloads)) throw new Error('ساختار فهرست دانلودها معتبر نیست.');
      const validDownloads = Array.isArray(data.downloads) ? data.downloads.filter((item: any) => item && typeof item === 'object').slice(0, 5000) : [];
      const validGroups: BookmarkGroup[] = data.groups.filter((g: any) =>
        g && typeof g.id === 'string' && typeof g.title === 'string' && Array.isArray(g.items)
      ).slice(0, 100).map((g: any) => ({
        id: g.id.slice(0, 100), title: g.title.slice(0, 100),
        icon: typeof g.icon === 'string' ? g.icon.slice(0, 40) : 'folder',
        items: g.items.filter((b: any) => b && typeof b.id === 'string' && typeof b.title === 'string' &&
          typeof b.url === 'string' && /^https?:\/\//i.test(b.url)).slice(0, 500).map((b: any) => ({
          id: b.id.slice(0, 100), title: b.title.slice(0, 160), url: b.url.slice(0, 2048),
          description: typeof b.description === 'string' ? b.description.slice(0, 500) : '',
          pinned: b.pinned === true
        }))
      }));
      const validNotices: Notice[] = data.notices.filter((n: any) =>
        n && typeof n.id === 'string' && typeof n.title === 'string' && typeof n.body === 'string'
      ).slice(0, 2000).map((n: any) => ({
        id: n.id.slice(0, 100), title: n.title.slice(0, 160), body: n.body.slice(0, 4000),
        category: typeof n.category === 'string' ? n.category.slice(0, 80) : 'عمومی',
        date: typeof n.date === 'string' ? n.date : new Date().toISOString(),
        read: n.read === true, priority: n.priority === 'high' ? 'high' : 'normal',
        ...(typeof n.remindAt === 'string' ? { remindAt: n.remindAt } : {}),
        notified: n.notified === true
      }));
      const validHistory: HistoryEntry[] = data.history.filter((h: any) =>
        h && typeof h.id === 'string' && typeof h.url === 'string' && /^https?:\/\//i.test(h.url)
      ).slice(0, 1000).map((h: any) => ({
        id: h.id.slice(0, 100), url: h.url.slice(0, 2048),
        title: typeof h.title === 'string' ? h.title.slice(0, 200) : '',
        visitedAt: typeof h.visitedAt === 'string' ? h.visitedAt : new Date().toISOString()
      }));
      const validCustomers: Customer[] = data.customers.filter((u: any) =>
        u && typeof u.id === 'string' && typeof u.name === 'string' && typeof u.phone === 'string'
      ).slice(0, 5000).map((u: any) => ({
        id: u.id.slice(0, 100), name: u.name.slice(0, 100), phone: u.phone.slice(0, 30),
        notes: typeof u.notes === 'string' ? u.notes.slice(0, 1000) : '',
        createdAt: typeof u.createdAt === 'string' ? u.createdAt : new Date().toISOString()
      }));
      const customerIds = new Set(validCustomers.map(u => u.id));
      const validOrders: ServiceOrder[] = data.orders.filter((o: any) =>
        o && typeof o.id === 'string' && typeof o.customerId === 'string' && customerIds.has(o.customerId) &&
        typeof o.service === 'string' && Number.isFinite(o.amount) && o.amount >= 0
      ).slice(0, 5000).map((o: any) => ({
        id: o.id.slice(0, 100), customerId: o.customerId.slice(0, 100), service: o.service.slice(0, 120),
        amount: o.amount, status: ['new', 'in-progress', 'done', 'cancelled'].includes(o.status) ? o.status : 'new',
        createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString()
      }));
      const preferences = data.preferences && typeof data.preferences === 'object' ? data.preferences : {};
      const validTheme = preferences.theme === 'dark' ? 'dark' : 'light';
      const validBackground = ['ocean','sunset','forest','midnight','graphite'].includes(preferences.dashboardBackground) ? preferences.dashboardBackground : 'ocean';
      const rawWidgets = preferences.dashboardWidgets && typeof preferences.dashboardWidgets === 'object' ? preferences.dashboardWidgets : {};
      const validWidgets = {
        notes: rawWidgets.notes !== false,
        tasks: rawWidgets.tasks !== false,
        calendar: rawWidgets.calendar !== false
      };
      const validTasks = Array.isArray(preferences.dashboardTasks)
        ? preferences.dashboardTasks.filter((task: any) => task && typeof task.id === 'string' && typeof task.text === 'string').slice(0, 100).map((task: any) => ({ id: task.id.slice(0,100), text: task.text.slice(0,500), done: task.done === true }))
        : [];
      const validShortcuts = Array.isArray(preferences.dashboardShortcuts)
        ? preferences.dashboardShortcuts.filter((item: any) => item && typeof item.id === 'string' && typeof item.title === 'string' && typeof item.url === 'string' && (item.url.startsWith('https://') || item.url.startsWith('http://'))).slice(0,12).map((item: any) => ({ id: item.id.slice(0,100), title: item.title.slice(0,60), url: item.url.slice(0,2048) }))
        : [];
      const validNote = typeof preferences.dashboardNote === 'string' ? preferences.dashboardNote.slice(0,10000) : '';
      const sourceProfile = typeof backup.profileName === 'string' ? backup.profileName.slice(0, 80) : 'پروفایل قدیمی/نامشخص';
      const sourceProfileId = typeof backup.profileId === 'string' ? backup.profileId : '';
      const targetProfile = profiles.find(profile => profile.id === activeProfileId)?.name || 'پروفایل فعلی';
      const profileMismatch = Boolean(sourceProfileId && sourceProfileId !== activeProfileId);
      const exportedDate = typeof backup.exportedAt === 'string' && !Number.isNaN(Date.parse(backup.exportedAt))
        ? new Date(backup.exportedAt).toLocaleString('fa-IR') : 'نامشخص';
      const importSummary = [
        'جزئیات بازیابی نسخه پشتیبان:',
        'پروفایل مبدأ: ' + sourceProfile,
        'پروفایل مقصد: ' + targetProfile,
        'تاریخ تهیه: ' + exportedDate,
        'مشتریان: ' + validCustomers.length,
        'سفارش‌ها: ' + validOrders.length,
        'دسته‌های بوکمارک: ' + validGroups.length,
        'یادآورها: ' + validNotices.length,
        'سوابق مرور: ' + validHistory.length,
        'دانلودها: ' + validDownloads.length,
        '',
        profileMismatch ? 'هشدار: شناسه پروفایل فایل با پروفایل فعال متفاوت است. اطلاعات در پروفایل فعال بازیابی می‌شود و پروفایل مبدأ تغییر نمی‌کند.' : 'اطلاعات در پروفایل فعال بازیابی خواهد شد.',
        'اطلاعات فعلی پروفایل مقصد جایگزین می‌شود و این عملیات قابل بازگشت نیست.',
        '',
        'آیا ادامه می‌دهید؟'
      ].join('\\n');
      if (!window.confirm(importSummary)) return;
      if (data.downloads !== undefined) { setDownloads(validDownloads); if (!secureDataEnabled) localStorage.setItem(scopedStorageKey('karsabt.downloads'), JSON.stringify(validDownloads)); }
      setGroups(validGroups); setNotices(validNotices); setHistory(validHistory);
      setCustomers(validCustomers); setOrders(validOrders);
      setTheme(validTheme); setDashboardBackground(validBackground); setWidgetVisibility(validWidgets);
      setDashboardNote(validNote); setDailyTasks(validTasks); setDashboardShortcuts(validShortcuts);
      setBackupMessage('بازیابی در پروفایل «' + targetProfile + '» کامل شد؛ ' + validCustomers.length + ' مشتری، ' + validOrders.length + ' سفارش و تنظیمات میزکار بازیابی شدند.');
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : 'خواندن فایل پشتیبان ناموفق بود.');
    }
  }

  async function refreshSitePermissionPolicy() {
    if (!window.cafeBrowser?.getSitePermissionPolicy) return;
    try {
      const policy = await window.cafeBrowser.getSitePermissionPolicy();
      if (policy && (policy.defaultPolicy === 'ask' || policy.defaultPolicy === 'block') && Array.isArray(policy.blockedPermissions)) setSitePermissionPolicy({ defaultPolicy: policy.defaultPolicy, blockedPermissions: policy.blockedPermissions.filter(key => SITE_PERMISSION_OPTIONS.some(option => option.key === key)) });
    } catch { setSitePermissionsMessage('خواندن سیاست امنیتی مجوزها ناموفق بود.'); }
  }
  async function saveSitePermissionPolicy(nextPolicy: SitePermissionPolicy) {
    setSitePermissionPolicySaving(true);
    try {
      const saved = await window.cafeBrowser?.setSitePermissionPolicy?.(nextPolicy);
      if (!saved) { setSitePermissionsMessage('ذخیره سیاست امنیتی ناموفق بود.'); return; }
      setSitePermissionPolicy(saved);
      setSitePermissionsMessage('سیاست امنیتی این پروفایل ذخیره و برای درخواست‌های بعدی اعمال شد.');
    } catch { setSitePermissionsMessage('ذخیره سیاست امنیتی ناموفق بود.'); }
    finally { setSitePermissionPolicySaving(false); }
  }

  async function refreshSitePermissions() {
    if (!window.cafeBrowser?.listSitePermissions) {
      setSitePermissionsMessage('مدیریت مجوزهای سایت در این محیط در دسترس نیست.');
      setSitePermissions([]);
      return;
    }
    setSitePermissionsLoading(true);
    try {
      const entries = await window.cafeBrowser.listSitePermissions();
      setSitePermissions(Array.isArray(entries) ? entries : []);
      setSitePermissionsMessage('');
    } catch {
      setSitePermissionsMessage('خواندن مجوزهای سایت ناموفق بود.');
    } finally {
      setSitePermissionsLoading(false);
    }
  }

  async function revokeSitePermission(origin: string, permission: string) {
    if (!window.confirm('دسترسی «' + (sitePermissions.find(item => item.origin === origin && item.permission === permission)?.label || permission) + '» برای ' + origin + ' لغو شود؟')) return;
    try {
      const revoked = await window.cafeBrowser?.revokeSitePermission?.(origin, permission);
      if (!revoked) {
        setSitePermissionsMessage('لغو مجوز ناموفق بود.');
        return;
      }
      setSitePermissions(old => old.filter(item => item.origin !== origin || item.permission !== permission));
      setSitePermissionsMessage('مجوز انتخاب‌شده لغو شد؛ درخواست بعدی این سایت دوباره مسدود خواهد بود تا اجازه دهید.');
    } catch {
      setSitePermissionsMessage('لغو مجوز ناموفق بود.');
    }
  }

  async function resetSitePermissions() {
    if (!window.confirm('تمام مجوزهای ذخیره‌شده سایت‌ها در پروفایل فعلی لغو شوند؟')) return;
    try {
      const reset = await window.cafeBrowser?.resetSitePermissions?.();
      if (reset) {
        setSitePermissions([]);
        setSitePermissionsMessage('تمام مجوزهای ذخیره‌شده این پروفایل لغو شدند.');
      } else setSitePermissionsMessage('لغو همه مجوزها ناموفق بود.');
    } catch {
      setSitePermissionsMessage('لغو همه مجوزها ناموفق بود.');
    }
  }

  async function clearSiteData() {
    if (!window.confirm('کوکی‌ها، نشست‌ها، حافظه سایت‌ها، کش و اطلاعات فرم مرورگر و پروفایل فعال پاک شوند؟ ممکن است از وب‌سایت‌ها خارج شوید.')) return;
    if (!window.cafeBrowser?.clearSiteData) {
      setSiteDataMessage('پاک‌سازی داده وب در این محیط در دسترس نیست.');
      return;
    }
    setSiteDataMessage('درخواست پاک‌سازی ارسال شد…');
    try {
      const cleared = await window.cafeBrowser.clearSiteData();
      setSiteDataMessage(cleared ? 'درخواست پاک‌سازی داده‌های وب اجرا شد. ممکن است لازم باشد مرورگر پروفایل را دوباره باز کنید.' : 'پاک‌سازی داده‌های وب ناموفق بود.');
    } catch {
      setSiteDataMessage('پاک‌سازی داده‌های وب ناموفق بود.');
    }
  }


  async function refreshUpdateState() {
    if (!window.cafeBrowser?.getUpdateState) return;
    try { const state = await window.cafeBrowser.getUpdateState(); if (state) setUpdateState(state); } catch { /* updater is unavailable in browser preview */ }
  }
  async function checkForUpdates() {
    if (!window.cafeBrowser?.checkForUpdates) return;
    await window.cafeBrowser.checkForUpdates();
    await refreshUpdateState();
  }
  async function downloadUpdate() {
    await window.cafeBrowser?.downloadUpdate?.();
    await refreshUpdateState();
  }
  async function installUpdate() {
    if (!window.confirm('برنامه برای نصب نسخه جدید بسته و دوباره اجرا می‌شود. ادامه می‌دهید؟')) return;
    await window.cafeBrowser?.installUpdate?.();
  }
  useEffect(() => {
    void refreshUpdateState();
    const listener = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail && typeof detail === 'object') setUpdateState(old => ({...old,...detail}));
    };
    window.addEventListener('karsabt-update-state', listener);
    return () => window.removeEventListener('karsabt-update-state', listener);
  }, []);

  async function refreshDiagnostics() {
    if (!window.cafeBrowser?.readDiagnostics) {
      setDiagnosticsMessage('گزارش خطا در این محیط در دسترس نیست.');
      setDiagnostics('');
      return;
    }
    setDiagnosticsLoading(true);
    setDiagnosticsMessage('');
    try {
      setDiagnostics(await window.cafeBrowser.readDiagnostics());
    } catch {
      setDiagnosticsMessage('خواندن گزارش خطا ناموفق بود.');
    } finally {
      setDiagnosticsLoading(false);
    }
  }

  async function clearDiagnostics() {
    if (!window.confirm('تمام گزارش‌های خطای ذخیره‌شده در این دستگاه پاک شوند؟')) return;
    if (!window.cafeBrowser?.clearDiagnostics) return;
    const cleared = await window.cafeBrowser.clearDiagnostics();
    if (cleared) {
      setDiagnostics('');
      setDiagnosticsMessage('گزارش‌ها پاک شدند.');
    } else {
      setDiagnosticsMessage('پاک‌سازی گزارش‌ها ناموفق بود.');
    }
  }

  useEffect(() => {
    if (section === 'settings') {
      void refreshDiagnostics();
      void refreshSitePermissions();
      void refreshSitePermissionPolicy();
    }
  }, [section]);

  const unreadCount = notices.filter(n => !n.read).length;
  const filteredHistory = history.filter(item => !historySearch || (item.title + ' ' + item.url).toLowerCase().includes(historySearch.toLowerCase()));
  const selectedHistoryCount = selectedHistoryIds.filter(id => history.some(item => item.id === id)).length;
  const filteredCustomers = customers.filter(customer => !customerSearch || (customer.name + ' ' + customer.phone + ' ' + customer.notes).toLowerCase().includes(customerSearch.toLowerCase()));
  const filteredOrders = orders.filter(order => !orderSearch || (order.service + ' ' + (customers.find(customer => customer.id === order.customerId)?.name || '')).toLowerCase().includes(orderSearch.toLowerCase()));
  const allBookmarks = groups.flatMap(g => g.items);
  const filteredGroups = useMemo(() => groups.map(g => {
    const items = g.items.filter(b => !query || (b.title + ' ' + (b.description || '') + ' ' + b.url).toLowerCase().includes(query.toLowerCase()));
    if (bookmarkSort === 'title') items.sort((a, b) => a.title.localeCompare(b.title, 'fa'));
    return { ...g, items };
  }).filter(g => g.items.length > 0 || !query), [groups, query, bookmarkSort]);
  const filteredNotices = notices.filter(n =>
    (noticeFilter === 'all' || (noticeFilter === 'unread' ? !n.read : n.priority === 'high')) &&
    (!noticeSearch || (n.title + ' ' + n.body + ' ' + n.category).includes(noticeSearch))
  );

  const sectionTitles: Record<string, string> = {
    services: 'خدمات کافی‌نت', tools: 'ابزارهای PDF و چاپ', calendar: 'تقویم رسمی',
    'profile-tabs': 'مدیریت تب‌های پروفایل', customers: 'مدیریت مشتریان', orders: 'مدیریت سفارش‌ها',
    documents: 'مدیریت اسناد', assistant: 'دستیار هوشمند', settings: 'تنظیمات',
    notices: 'مرکز اعلان‌ها', bookmarks: 'مدیریت بوکمارک‌ها', history: 'تاریخچه بازدیدها', downloads: 'مدیریت دانلودها'
  };

  async function navigate(value = url, tabId = active) {
    const input = value.trim();
    if (!input) return;
    let target = input;
    if (!/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(target)) {
      target = target.includes('.') && !target.includes(' ')
        ? `https://${target}`
        : `https://www.google.com/search?q=${encodeURIComponent(target)}`;
    }
    setUrl(target);
    setTabs(old => old.map(t => t.id === tabId ? { ...t, url: target, title: new URL(target).hostname } : t));
    await window.cafeBrowser?.navigate(target, tabId);
    await window.cafeBrowser?.showBrowser(true, tabId);
    setSection('browser');
  }

  function goHome() {
    void window.cafeBrowser?.showBrowser(false, active);
    setSection('home');
    setUrl('');
  }

  function addTab() {
    void window.cafeBrowser?.showBrowser(false);
    const id = Math.max(...tabs.map(t => t.id)) + 1;
    const isPrivate = Boolean(tabs.find(tab => tab.id === active)?.isPrivate);
    void window.cafeBrowser?.createTab(id, isPrivate);
    setTabs(old => [...old, { id, title: isPrivate ? 'تب ناشناس' : 'تب جدید', url: '', ...(isPrivate ? { isPrivate: true } : {}) }]);
    setActive(id); setUrl(''); setSection('home');
  }

  function addPrivateTab() {
    if (window.cafeBrowser?.openPrivateBrowser) {
      void window.cafeBrowser.openPrivateBrowser();
      return;
    }
    if (!window.cafeBrowser?.listProfiles || !window.cafeBrowser?.createTab) return;
    void window.cafeBrowser.showBrowser(false);
    const id = Math.max(...tabs.map(t => t.id)) + 1;
    void window.cafeBrowser.createTab(id, true);
    setTabs(old => [...old, { id, title: 'تب ناشناس', url: '', isPrivate: true }]);
    setActive(id); setUrl(''); setSection('home');
  }

  function closeTab(id: number) {
    const closing = tabs.find(tab => tab.id === id);
    if (!closing) return;
    if (closing.pinned && !window.confirm('این تب سنجاق شده است. آیا از بستن آن مطمئن هستید؟')) return;
    if (tabs.length === 1 && !closing.isPrivate) return;
    if (!closing.isPrivate) setClosedTabs(old => [{ title: closing.title, url: closing.url, group: closing.group }, ...old.filter(item => item.url !== closing.url)].slice(0,20));
    if (tabs.length === 1) {
      void window.cafeBrowser?.closeTab(id);
      const replacementId = Math.max(...tabs.map(tab => tab.id)) + 1;
      void window.cafeBrowser?.createTab(replacementId, false);
      setTabs([{ id: replacementId, title: 'صفحه اصلی', url: '' }]);
      setActive(replacementId); setUrl(''); setSection('home');
      return;
    }
    const next = tabs.filter(t => t.id !== id);
    setTabs(next);
    void window.cafeBrowser?.closeTab(id);
    if (active === id) {
      const replacement = next.find(tab => tab.pinned) || next[0];
      setActive(replacement.id); setUrl(replacement.url);
      void window.cafeBrowser?.activateTab(replacement.id);
      if (replacement.url) void navigate(replacement.url, replacement.id);
      else goHome();
    }
  }

  function reorderTab(sourceId: number, targetId: number) {
    if (sourceId === targetId) return;
    setTabs(old => {
      const sourceIndex = old.findIndex(tab => tab.id === sourceId);
      const targetIndex = old.findIndex(tab => tab.id === targetId);
      if (sourceIndex < 0 || targetIndex < 0) return old;
      const next = [...old];
      const [moved] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  }

  function toggleTabPinned(id: number) {
    setTabs(old => old.map(tab => tab.id === id ? { ...tab, pinned: !tab.pinned } : tab));
  }

  function setTabGroup(id: number) {
    const tab = tabs.find(item => item.id === id);
    if (!tab || tab.isPrivate) return;
    const value = window.prompt('نام گروه تب را وارد کنید (برای حذف گروه خالی بگذارید):', tab.group || '');
    if (value === null) return;
    const group = value.trim().slice(0,32);
    setTabs(old => old.map(item => item.id === id ? { ...item, group: group || undefined } : item));
  }

  function restoreClosedTab(item: {title:string;url:string;group?:string}) {
    const id = Math.max(0, ...tabs.map(tab => tab.id)) + 1;
    const restored: Tab = { id, title: item.title || 'تب بازیابی‌شده', url: item.url, ...(item.group ? { group: item.group } : {}) };
    setTabs(old => [...old, restored]);
    setClosedTabs(old => old.filter(entry => !(entry.url === item.url && entry.title === item.title)));
    setActive(id); setUrl(item.url); setSection(item.url ? 'browser' : 'home');
    void window.cafeBrowser?.createTab(id, false);
    if (item.url) void window.cafeBrowser?.navigate(item.url, id);
    void window.cafeBrowser?.activateTab(id);
    void window.cafeBrowser?.showBrowser(Boolean(item.url), id);
  }

  function exportBookmarks() {
    const blob = new Blob([JSON.stringify(groups, null, 2)], { type: 'application/json;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = 'karsabt-bookmarks.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  function importBookmarks() {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'application/json,.json';
    picker.onchange = () => {
      const file = picker.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) { window.alert('حجم فایل بیشتر از ۲ مگابایت است.'); return; }
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed: unknown = JSON.parse(String(reader.result || ''));
          if (!Array.isArray(parsed) || parsed.length > 100) throw new Error('invalid');
          const imported: BookmarkGroup[] = parsed.flatMap((raw: unknown) => {
            if (!raw || typeof raw !== 'object') return [];
            const group = raw as Partial<BookmarkGroup>;
            if (typeof group.title !== 'string' || !Array.isArray(group.items)) return [];
            const items: BookmarkItem[] = group.items.slice(0, 500).flatMap((rawItem: unknown) => {
              if (!rawItem || typeof rawItem !== 'object') return [];
              const item = rawItem as Partial<BookmarkItem>;
              if (typeof item.title !== 'string' || typeof item.url !== 'string') return [];
              try {
                const parsedUrl = new URL(item.url);
                if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') return [];
                return [{ id: crypto.randomUUID(), title: item.title.slice(0, 120), url: parsedUrl.toString(), description: typeof item.description === 'string' ? item.description.slice(0, 300) : '', pinned: Boolean(item.pinned) }];
              } catch { return []; }
            });
            return [{ id: crypto.randomUUID(), title: group.title.slice(0, 80), icon: typeof group.icon === 'string' ? group.icon.slice(0, 30) : 'file', items }];
          });
          if (!imported.length) throw new Error('empty');
          if (window.confirm('دسته‌بندی‌های فعلی با ' + imported.length + ' دسته واردشده جایگزین شوند؟')) {
            setGroups(imported);
            window.alert('بوکمارک‌ها با موفقیت وارد شدند.');
          }
        } catch {
          window.alert('ساختار فایل معتبر نیست یا بوکمارک قابل‌استفاده‌ای در آن وجود ندارد.');
        }
      };
      reader.readAsText(file);
    };
    picker.click();
  }

  function saveDashboardShortcut(e: FormEvent) {
    e.preventDefault();
    const title = shortcutTitle.trim().slice(0, 60);
    let target = shortcutUrl.trim();
    if (!title || !target) return;
    if (!(target.startsWith('https://') || target.startsWith('http://'))) target = 'https://' + target;
    try {
      const parsed = new URL(target);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid protocol');
      target = parsed.href;
    } catch {
      window.alert('نشانی اینترنتی معتبر نیست. یک آدرس با http یا https وارد کنید.');
      return;
    }
    if (editingShortcutId) {
      setDashboardShortcuts(old => old.map(item => item.id === editingShortcutId ? { ...item, title, url: target } : item));
    } else {
      if (dashboardShortcuts.length >= 12) { window.alert('حداکثر ۱۲ میانبر می‌توانید اضافه کنید.'); return; }
      setDashboardShortcuts(old => [...old, { id: crypto.randomUUID(), title, url: target }]);
    }
    setShowShortcutForm(false); setEditingShortcutId(null); setShortcutTitle(''); setShortcutUrl('');
  }

  function editDashboardShortcut(item: {id:string;title:string;url:string}) {
    setEditingShortcutId(item.id); setShortcutTitle(item.title); setShortcutUrl(item.url); setShowShortcutForm(true);
  }

  function moveDashboardShortcut(id: string, direction: -1 | 1) {
    setDashboardShortcuts(old => {
      const index = old.findIndex(item => item.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= old.length) return old;
      const next = [...old]; [next[index], next[target]] = [next[target], next[index]]; return next;
    });
  }

  function addBookmark(e: FormEvent) {
    e.preventDefault();
    if (!bookmarkTitle.trim() || !bookmarkUrl.trim()) return;
    let target = bookmarkUrl.trim();
    if (!/^https?:\/\//i.test(target)) target = 'https://' + target;
    if (editingBookmark) {
      const original = groups.find(g => g.id === editingBookmark.groupId)?.items.find(b => b.id === editingBookmark.bookmarkId);
      setGroups(old => old.map(g => {
        if (g.id === editingBookmark.groupId && g.id === bookmarkGroup) {
          return { ...g, items: g.items.map(b => b.id === editingBookmark.bookmarkId ? { ...b, title: bookmarkTitle.trim(), url: target } : b) };
        }
        if (g.id === editingBookmark.groupId) return { ...g, items: g.items.filter(b => b.id !== editingBookmark.bookmarkId) };
        if (g.id === bookmarkGroup && original) return { ...g, items: [...g.items, { ...original, title: bookmarkTitle.trim(), url: target }] };
        return g;
      }));
    } else {
      setGroups(old => old.map(g => g.id === bookmarkGroup ? {
        ...g, items: [...g.items, { id: crypto.randomUUID(), title: bookmarkTitle.trim(), url: target }]
      } : g));
    }
    setEditingBookmark(null);
    setBookmarkTitle(''); setBookmarkUrl(''); setShowBookmarkForm(false);
  }

  function editBookmark(groupId: string, bookmark: BookmarkItem) {
    setEditingBookmark({ groupId, bookmarkId: bookmark.id });
    setBookmarkGroup(groupId);
    setBookmarkTitle(bookmark.title);
    setBookmarkUrl(bookmark.url);
    setShowBookmarkForm(true);
  }

  function addGroup(e: FormEvent) {
    e.preventDefault();
    if (!groupTitle.trim()) return;
    const id = 'custom-' + crypto.randomUUID();
    setGroups(old => [...old, { id, title: groupTitle.trim(), icon: 'file', items: [] }]);
    setGroupTitle(''); setShowGroupForm(false);
  }

  function removeBookmark(groupId: string, bookmarkId: string) {
    setGroups(old => old.map(g => g.id === groupId ? { ...g, items: g.items.filter(b => b.id !== bookmarkId) } : g));
  }

  function addNotice(e: FormEvent) {
    e.preventDefault();
    if (!noticeTitle.trim()) return;
    const remindAt = noticeReminder ? new Date(noticeReminder).toISOString() : undefined;
    setNotices(old => [{ id: crypto.randomUUID(), title: noticeTitle.trim(), body: noticeBody.trim(), category: 'یادداشت مدیر', date: new Date().toISOString(), read: false, priority: 'normal', ...(remindAt ? { remindAt, notified: false } : {}) }, ...old]);
    setNoticeTitle(''); setNoticeBody(''); setNoticeReminder(''); setShowNoticeForm(false);
  }

  function markRead(id: string) {
    setNotices(old => old.map(n => n.id === id ? { ...n, read: true } : n));
  }

  const nav = (key: string) => {
    void window.cafeBrowser?.showBrowser(false);
    setSection(key);
  };

  if (!profileLockReady) return <div className="profile-lock-screen" dir="rtl"><div className="profile-lock-card"><ShieldCheck size={34}/><h2>در حال بررسی پروفایل…</h2></div></div>;
  if (profileLocked) return <div className="profile-lock-screen" dir="rtl"><form className="profile-lock-card" onSubmit={event => { event.preventDefault(); void unlockCurrentProfile(); }}><ShieldCheck size={38}/><h2>پروفایل قفل است</h2><p>برای دسترسی به میزکار و اطلاعات این پروفایل، رمز را وارد کنید.</p><input type="password" autoComplete="current-password" value={unlockPassword} onChange={event => setUnlockPassword(event.target.value)} placeholder="رمز پروفایل" autoFocus/><button type="submit" disabled={!unlockPassword}>بازکردن پروفایل</button>{unlockError && <small role="alert">{unlockError}</small>}<button type="button" className="profile-lock-secondary" onClick={removeProfilePassword}>حذف قفل با رمز فعلی</button></form></div>;
  if (!secureDataReady || secureDataProfileId !== activeProfileId) return <div className="profile-lock-screen" dir="rtl"><div className="profile-lock-card"><ShieldCheck size={34}/><h2>آماده‌سازی مخزن امن…</h2></div></div>;

  return (
  <div className="app-shell" data-theme={theme} dir="rtl">
    <header className="topbar">
      <div className="brand"><div className="brand-mark">ک</div><div><b>Karsabt Browser</b><small>مرورگر تخصصی کافی‌نت</small></div></div>
      <button className="profile-add theme-toggle" type="button" onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')} title={theme === 'dark' ? 'فعال‌کردن حالت روشن' : 'فعال‌کردن حالت تاریک'} aria-label={theme === 'dark' ? 'حالت روشن' : 'حالت تاریک'}>{theme === 'dark' ? <Sun size={15}/> : <Moon size={15}/>}</button><div className="profile-controls">{profiles.length > 0 && <select aria-label="پروفایل فعال" value={activeProfileId} onChange={e => void changeProfile(e.target.value)}>{profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select>}{profiles.length > 0 && window.cafeBrowser?.deleteProfile && <button className="profile-add" onClick={() => void removeProfile()} title="حذف پروفایل فعال"><Trash2 size={14}/></button>}<button className="profile-add" onClick={() => { nav('profile-tabs'); void refreshProfileTabs(); }} title="مدیریت تب‌های پروفایل"><Grid2X2 size={14}/></button><button className="profile-add" onClick={() => { if (profileHasPassword) { setSecureDataReady(false); setProfileLocked(true); } else void configureProfilePassword(); }} title={profileHasPassword ? 'قفل‌کردن فوری پروفایل' : 'تنظیم رمز پروفایل'} aria-label="قفل پروفایل"><ShieldCheck size={14}/></button><button className="profile-add" onClick={() => void changeProfile(activeProfileId)} title="بازکردن پروفایل فعال"><ExternalLink size={14}/></button><button className="profile-add" onClick={() => void addProfile()} title="پروفایل جدید"><Plus size={14}/></button></div>
      <div className="tabs">
        {[...tabs].sort((a,b) => Number(Boolean(b.pinned))-Number(Boolean(a.pinned))).map(t => <div key={t.id} className={`tab-wrap ${t.pinned ? 'is-pinned' : ''} ${draggedTabId === t.id ? 'is-dragging' : ''} ${dropTargetTabId === t.id ? 'is-drop-target' : ''}`} draggable onDragStart={e => { setDraggedTabId(t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(t.id)); }} onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropTargetTabId(t.id); }} onDrop={e => { e.preventDefault(); const sourceId = Number(e.dataTransfer.getData('text/plain')) || draggedTabId; if (sourceId != null) reorderTab(sourceId, t.id); setDraggedTabId(null); setDropTargetTabId(null); }} onDragEnd={() => { setDraggedTabId(null); setDropTargetTabId(null); }}>
          <button className={`tab ${active === t.id ? 'selected' : ''}`} onContextMenu={e => { e.preventDefault(); setTabGroup(t.id); }} title={t.group ? `گروه: ${t.group} | راست‌کلیک برای تغییر گروه | برای جابه‌جایی بکشید` : 'راست‌کلیک برای افزودن به گروه | برای جابه‌جایی بکشید'} onClick={() => {
            setActive(t.id); setUrl(t.url); void window.cafeBrowser?.activateTab(t.id); if (t.url) void navigate(t.url, t.id); else { void window.cafeBrowser?.showBrowser(false, t.id); setSection('home'); }
          }}>
            {t.isPrivate ? '◉ ' : ''}{t.pinned ? '📌 ' : ''}{t.title.length > 19 ? t.title.slice(0, 19) + '…' : t.title}
            {t.group && <small className="tab-group-label">{t.group}</small>}
            <span role="button" aria-label="بستن تب" onClick={e => { e.stopPropagation(); closeTab(t.id); }}>×</span>
          </button>
          <button className="tab-detach" title="انتقال تب به پنجره جدید" aria-label="انتقال تب به پنجره جدید" onClick={e => { e.stopPropagation(); void window.cafeBrowser?.detachTab?.(t.id); }}><ExternalLink size={11}/></button>
          {!t.isPrivate && <button className={`tab-pin ${t.pinned ? 'active' : ''}`} title={t.pinned ? 'برداشتن سنجاق' : 'سنجاق‌کردن تب'} aria-label={t.pinned ? 'برداشتن سنجاق' : 'سنجاق‌کردن تب'} onClick={() => toggleTabPinned(t.id)}><Pin size={11}/></button>}
        </div>)}
        {closedTabs.length > 0 && <div className="closed-tabs-menu"><button className="icon-btn" title="بازیابی تب بسته‌شده" aria-label="بازیابی تب بسته‌شده" onClick={() => restoreClosedTab(closedTabs[0])}><History size={15}/></button><div className="closed-tabs-list">{closedTabs.slice(0,10).map((item,index)=><button key={index} onClick={() => restoreClosedTab(item)}><span>{item.title}</span><small>{item.url || 'صفحه اصلی'}</small></button>)}</div></div>}
        {(window.cafeBrowser?.listProfiles || window.cafeBrowser?.openPrivateBrowser) && <button className="icon-btn private-tab-add" onClick={addPrivateTab} aria-label="تب ناشناس جدید" title="تب ناشناس جدید"><EyeOff size={16}/></button>}
        <button className="icon-btn" onClick={addTab} aria-label="تب جدید" title="تب جدید"><Plus size={17}/></button>
      </div>
      <div className="window-actions"><span/><span/><span/></div>
    </header>
    <div className="toolbar">
      <button className="icon-btn" onClick={() => window.cafeBrowser?.goBack(active)} title="بازگشت"><ArrowRight/></button>
      <button className="icon-btn" onClick={() => window.cafeBrowser?.goForward(active)} title="جلو"><ArrowLeft/></button>
      <button className="icon-btn" onClick={() => window.cafeBrowser?.reload(active)} title="بارگذاری مجدد"><RotateCw/></button>
      <button className="icon-btn" onClick={goHome} title="خانه"><Home/></button>
      <form className="address" onSubmit={e => { e.preventDefault(); void navigate(); }}>
        <ShieldCheck size={17}/><input value={url} onChange={e => setUrl(e.target.value)} placeholder="جستجو یا وارد کردن نشانی وب‌سایت"/>
        <button type="submit"><Search size={18}/></button>
      </form>
      <button className="icon-btn" title="دانلودها" onClick={() => nav('downloads')}><Download/></button>
      <button className="icon-btn" title="چاپ صفحه وب یا میزکار" onClick={() => { if (window.cafeBrowser?.printPage) void window.cafeBrowser.printPage().then(done => { if (!done) window.print(); }); else window.print(); }}><Printer/></button>
    </div>
    <div className="layout">
      <aside className="sidebar">
        <button className={section === 'home' ? 'active' : ''} onClick={goHome}><Home/>صفحه اصلی</button>
        <button className={section === 'services' ? 'active' : ''} onClick={() => nav('services')}><Grid2X2/>خدمات کافی‌نت</button>
        <button className={section === 'notices' ? 'active' : ''} onClick={() => nav('notices')}><Bell/>اعلان‌ها{unreadCount > 0 && <em>{unreadCount}</em>}</button>
        <button className={section === 'bookmarks' ? 'active' : ''} onClick={() => nav('bookmarks')}><Bookmark/>بوکمارک‌ها</button>
        <button className={section === 'history' ? 'active' : ''} onClick={() => nav('history')}><History/>تاریخچه بازدیدها</button>
        <div className="side-separator">ابزارهای کاری</div>
        <button onClick={() => nav('customers')}><Users/>مشتریان</button>
        <button onClick={() => nav('orders')}><BriefcaseBusiness/>سفارش‌ها</button>
        <button onClick={() => nav('documents')}><FileText/>مدیریت اسناد</button>
        <button className={section === 'tools' ? 'active' : ''} onClick={() => nav('tools')}><Printer/>ابزار PDF و چاپ</button>
        <button onClick={() => void navigate('https://www.time.ir/')}><CalendarDays/>تقویم رسمی time.ir</button>
        <div className="side-bottom">
          <button onClick={() => nav('assistant')}><Sparkles/>دستیار هوشمند</button>
          <button onClick={() => nav('settings')}><Settings/>تنظیمات</button>
        </div>
      </aside>
      <main className="content">
        {section === 'home' && <div className="home-view">
          <div className="welcome" style={{ background: ({
            ocean: 'linear-gradient(112deg, #123b59, #087e83)',
            sunset: 'linear-gradient(112deg, #713f67, #d97757)',
            forest: 'linear-gradient(112deg, #174b42, #548b63)',
            midnight: 'linear-gradient(112deg, #20264d, #454b78)',
            graphite: 'linear-gradient(112deg, #343d49, #65717e)'
          } as Record<string, string>)[dashboardBackground] || 'linear-gradient(112deg, #123b59, #087e83)' }}>
            <div><span className="eyebrow">میز کار مدیر کافی‌نت</span><h1>همه خدمات، یک‌جا در دسترس شماست</h1><p>سامانه‌های ثبت‌نام، نوبت‌دهی و خدمات اینترنتی را سریع‌تر پیدا کنید.</p></div>
            <div className="welcome-clock" aria-label="ساعت و تاریخ امروز"><span>ساعت محلی</span><strong>{new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now)}</strong><small>{new Intl.DateTimeFormat('fa-IR', { dateStyle: 'full' }).format(now)}</small></div>
            <div className="welcome-meta"><div className="online-chip"><i/>مرورگر آماده استفاده</div></div>
          </div>
          <div className="dashboard-background-picker" role="group" aria-label="انتخاب پس‌زمینه صفحه اصلی">
            <span>پس‌زمینه میزکار</span>
            {([
              {id:'ocean',label:'اقیانوس',color:'linear-gradient(112deg,#123b59,#087e83)'},
              {id:'sunset',label:'غروب',color:'linear-gradient(112deg,#713f67,#d97757)'},
              {id:'forest',label:'جنگل',color:'linear-gradient(112deg,#174b42,#548b63)'},
              {id:'midnight',label:'نیمه‌شب',color:'linear-gradient(112deg,#20264d,#454b78)'},
              {id:'graphite',label:'گرافیتی',color:'linear-gradient(112deg,#343d49,#65717e)'}
            ]).map(item => <button key={item.id} type="button" className={dashboardBackground === item.id ? 'background-swatch selected' : 'background-swatch'} style={{background:item.color}} onClick={() => setDashboardBackground(item.id)} aria-label={'پس‌زمینه '+item.label} aria-pressed={dashboardBackground === item.id} title={item.label}><span>{dashboardBackground === item.id ? '✓' : ''}</span></button>)}
          </div>
          <section className="dashboard-shortcuts" aria-label="میانبرهای شخصی">
            <div className="section-heading"><div><h2>میانبرهای من</h2><p>سایت‌های پرکاربرد این پروفایل</p></div><button className="outline-btn" type="button" onClick={() => {setEditingShortcutId(null);setShortcutTitle('');setShortcutUrl('');setShowShortcutForm(true);}} disabled={dashboardShortcuts.length >= 12}><Plus size={14}/> افزودن میانبر</button></div>
            {dashboardShortcuts.length ? <div className="dashboard-shortcut-grid">{dashboardShortcuts.map((item,index) => <article className="dashboard-shortcut" key={item.id}>
              <button type="button" className="dashboard-shortcut-open" onClick={() => void navigate(item.url)}><span className="site-favicon">{item.title.slice(0,1)}</span><span><b>{item.title}</b><small>{new URL(item.url).hostname}</small></span><ExternalLink size={14}/></button>
              <div className="dashboard-shortcut-actions"><button type="button" title="انتقال به بالا" aria-label={'انتقال '+item.title+' به بالا'} disabled={index===0} onClick={() => moveDashboardShortcut(item.id,-1)}><ChevronUp size={14}/></button><button type="button" title="انتقال به پایین" aria-label={'انتقال '+item.title+' به پایین'} disabled={index===dashboardShortcuts.length-1} onClick={() => moveDashboardShortcut(item.id,1)}><ChevronDown size={14}/></button><button type="button" title="ویرایش" aria-label={'ویرایش '+item.title} onClick={() => editDashboardShortcut(item)}><Pencil size={14}/></button><button type="button" title="حذف" aria-label={'حذف '+item.title} onClick={() => {if(confirm('این میانبر حذف شود؟')) setDashboardShortcuts(old=>old.filter(x=>x.id!==item.id));}}><Trash2 size={14}/></button></div>
            </article>)}</div> : <div className="dashboard-shortcut-empty">هنوز میانبر شخصی اضافه نکرده‌اید. سایت‌های پراستفاده را اینجا ذخیره کنید.</div>}
          </section>
          {showShortcutForm && <div className="modal-backdrop" onClick={() => setShowShortcutForm(false)}><form className="dialog" onSubmit={saveDashboardShortcut} onClick={e => e.stopPropagation()}><div className="dialog-head"><b>{editingShortcutId ? 'ویرایش میانبر' : 'افزودن میانبر'}</b><button type="button" aria-label="بستن" onClick={() => setShowShortcutForm(false)}><X/></button></div><label>عنوان<input autoFocus value={shortcutTitle} onChange={e => setShortcutTitle(e.target.value)} required maxLength={60} placeholder="مثلاً سامانه مالیاتی"/></label><label>نشانی سایت<input value={shortcutUrl} onChange={e => setShortcutUrl(e.target.value)} required maxLength={2048} placeholder="https://example.ir"/></label><small>حداکثر ۱۲ میانبر؛ اطلاعات فقط در پروفایل فعلی ذخیره می‌شود.</small><button className="primary-btn">{editingShortcutId ? 'ذخیره تغییرات' : 'افزودن به صفحه اصلی'}</button></form></div>}
          <form className="search-card" onSubmit={e => { e.preventDefault(); void navigate(query); }}>
            <Search/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="جستجوی سامانه، خدمت یا بوکمارک..."/>
            {query && <button type="button" className="clear-search" onClick={() => setQuery('')}><X size={16}/></button>}
            <button type="submit">جستجوی وب</button>
          </form>
          <section className="dashboard-widgets" aria-label="ابزارک‌های صفحه اصلی">
            <div className="widgets-toolbar"><div><b>ابزارک‌های من</b><small>یادداشت‌ها و کارهای روزانه، ذخیره‌شده در همین پروفایل</small></div><button className="outline-btn" type="button" onClick={() => setShowWidgetPicker(value => !value)}><SlidersHorizontal size={14}/> مدیریت ابزارک‌ها</button></div>
            {showWidgetPicker && <div className="widget-picker"><span>نمایش ابزارک‌ها:</span>{([{id:'notes',label:'یادداشت سریع'},{id:'tasks',label:'کارهای امروز'},{id:'calendar',label:'تقویم روزانه'}] as const).map(item => <label key={item.id}><input type="checkbox" checked={Boolean(widgetVisibility[item.id])} onChange={event => setWidgetVisibility(old => ({...old,[item.id]:event.target.checked}))}/>{item.label}</label>)}</div>}
            <div className="widget-grid">
              {widgetVisibility.calendar && <article className="dashboard-widget calendar-widget"><div className="widget-title"><CalendarDays size={17}/><b>امروز</b></div><strong>{new Intl.DateTimeFormat('fa-IR',{day:'numeric'}).format(now)}</strong><span>{new Intl.DateTimeFormat('fa-IR',{weekday:'long',month:'long',year:'numeric'}).format(now)}</span><small>{new Intl.DateTimeFormat('en-US',{dateStyle:'full'}).format(now)}</small><button className="calendar-link" onClick={() => void navigate('https://www.time.ir/')}>نمایش تقویم رسمی و مناسبت‌ها در time.ir</button></article>}
              {widgetVisibility.notes && <article className="dashboard-widget"><div className="widget-title"><FileText size={17}/><b>یادداشت سریع</b></div><textarea aria-label="یادداشت سریع" value={dashboardNote} onChange={event => setDashboardNote(event.target.value)} placeholder="یادداشت یا نکته‌ای برای خودتان بنویسید..." /></article>}
              {widgetVisibility.tasks && <article className="dashboard-widget"><div className="widget-title"><Check size={17}/><b>کارهای امروز</b><span>{dailyTasks.filter(task => !task.done).length} باقی‌مانده</span></div><form className="widget-task-form" onSubmit={event => {event.preventDefault();const text=taskDraft.trim();if(!text)return;setDailyTasks(old=>[{id:crypto.randomUUID(),text,done:false},...old].slice(0,30));setTaskDraft('');}}><input value={taskDraft} onChange={event => setTaskDraft(event.target.value)} placeholder="افزودن کار جدید..."/><button type="submit" aria-label="افزودن کار"><Plus size={16}/></button></form><div className="widget-task-list">{dailyTasks.map(task=><label key={task.id}><input type="checkbox" checked={task.done} onChange={event=>setDailyTasks(old=>old.map(item=>item.id===task.id?{...item,done:event.target.checked}:item))}/><span className={task.done?'done':''}>{task.text}</span><button type="button" aria-label="حذف کار" onClick={()=>setDailyTasks(old=>old.filter(item=>item.id!==task.id))}><X size={13}/></button></label>)}</div></article>}
            </div>
          </section>
          <div className="dashboard-columns">
            <section className="main-column">
              <div className="section-heading"><div><h2>دسترسی سریع به خدمات</h2><p>سامانه‌های منتخب و دسته‌بندی‌شده</p></div><button className="text-btn" onClick={() => nav('bookmarks')}>مدیریت بوکمارک‌ها <ArrowLeft size={14}/></button></div>
              <div className="group-list">
                {filteredGroups.map(g => <section className="bookmark-group" key={g.id}>
                  <button className="group-heading" onClick={() => setCollapsed(old => old.includes(g.id) ? old.filter(x => x !== g.id) : [...old, g.id])}>
                    <span className="group-icon">{iconFor(g.icon)}</span><span className="group-title">{g.title}<small>{g.items.length} میانبر</small></span>
                    {collapsed.includes(g.id) ? <ChevronDown size={17}/> : <ChevronUp size={17}/>}
                  </button>
                  {!collapsed.includes(g.id) && <div className="bookmark-grid">{g.items.map(b => <div className="bookmark-tile" key={b.id}>
                    <button className="bookmark-open" onClick={() => void navigate(b.url)}><span className="site-favicon">{b.title.slice(0,1)}</span><span><b>{b.title}</b><small>{b.description || new URL(b.url).hostname}</small></span><ExternalLink size={14}/></button>
                    {b.pinned && <Pin className="pin-mark" size={12}/>}
                  </div>)}</div>}
                </section>)}
                {filteredGroups.length === 0 && <div className="empty-state">موردی با این عبارت پیدا نشد.</div>}
              </div>
            </section>
            <aside className="notice-column">
              <div className="section-heading"><div><h2>مرکز اعلان‌ها</h2><p>یادآورها و اطلاعیه‌های شما</p></div><button className="count-badge" onClick={() => nav('notices')}>{unreadCount} جدید</button></div>
              <div className="notice-panel">
                {notices.length === 0 ? <div className="notice-empty"><div><Bell size={22}/></div><b>فعلاً اعلانی ندارید</b><p>یادآورهای شخصی خود را اضافه کنید. اتصال به منابع رسمی اطلاعیه‌ها در مرحله بعد توسعه می‌یابد.</p><button className="outline-btn" onClick={() => setShowNoticeForm(true)}><Plus size={15}/> افزودن یادآور</button></div> :
                  notices.slice(0, 4).map(n => <button className={`notice-item ${n.read ? 'read' : 'unread'}`} key={n.id} onClick={() => markRead(n.id)}>
                    <span className="notice-dot"/><span className="notice-copy"><b>{n.title}</b><small>{n.category} · {new Date(n.date).toLocaleDateString('fa-IR')}</small>{n.body && <small>{n.body}</small>}</span>
                    {!n.read && <span className="new-label">جدید</span>}
                  </button>)}
                {notices.length > 0 && <button className="all-notices" onClick={() => nav('notices')}>مشاهده همه اعلان‌ها <ArrowLeft size={14}/></button>}
              </div>
              <div className="quick-tools"><div className="section-heading"><div><h2>ابزارهای سریع</h2><p>کارهای روزمره اپراتور</p></div></div>
                <div className="tool-grid"><button onClick={() => nav('tools')}><Printer/>چاپ و اسکن</button><button onClick={() => nav('tools')}><FileText/>ابزار PDF</button><button onClick={() => nav('tools')}><CalendarDays/>تقویم</button><button onClick={() => nav('downloads')}><Download/>دانلودها</button></div>
              </div>
            </aside>
          </div>
          {showNoticeForm && <div className="modal-backdrop" onClick={() => setShowNoticeForm(false)}><form className="dialog" onSubmit={addNotice} onClick={e => e.stopPropagation()}><div className="dialog-head"><b>افزودن یادآور</b><button type="button" onClick={() => setShowNoticeForm(false)}><X/></button></div><label>عنوان یادآور<input autoFocus value={noticeTitle} onChange={e => setNoticeTitle(e.target.value)} required placeholder="مثلاً پیگیری مهلت ثبت‌نام"/></label><label>توضیحات<textarea value={noticeBody} onChange={e => setNoticeBody(e.target.value)} placeholder="توضیحات تکمیلی (اختیاری)"/></label><label>زمان یادآوری (اختیاری)<input type="datetime-local" value={noticeReminder} onChange={e => setNoticeReminder(e.target.value)}/><small>یادآوری هنگام بازبودن برنامه بررسی می‌شود؛ اگر برنامه بسته باشد، در اجرای بعدی بررسی خواهد شد.</small></label><button className="primary-btn">ثبت یادآور</button></form></div>}
        </div>}
        {section === 'notices' && <div className="module-view">
          <div className="page-heading"><div><span className="eyebrow-dark">اطلاع‌رسانی و یادآوری</span><h1>مرکز اعلان‌ها</h1><p>یادآورهای شخصی و اطلاعیه‌های ثبت‌شده برای محیط کاری شما</p></div><button className="primary-btn" onClick={() => setShowNoticeForm(true)}><Plus size={16}/> افزودن یادآور</button></div>
          <div className="notice-controls"><div className="filter-tabs"><button className={noticeFilter === 'all' ? 'chosen' : ''} onClick={() => setNoticeFilter('all')}>همه</button><button className={noticeFilter === 'unread' ? 'chosen' : ''} onClick={() => setNoticeFilter('unread')}>خوانده‌نشده</button><button className={noticeFilter === 'urgent' ? 'chosen' : ''} onClick={() => setNoticeFilter('urgent')}>مهم</button></div><input value={noticeSearch} onChange={e => setNoticeSearch(e.target.value)} placeholder="جستجو در اعلان‌ها..."/></div>
          <div className="notice-list">{filteredNotices.length ? filteredNotices.map(n => <article className={`notice-card ${n.read ? 'read' : ''}`} key={n.id}><div className="notice-card-icon"><Bell/></div><div className="notice-card-body"><div className="notice-card-title"><b>{n.title}</b>{!n.read && <span className="new-label">خوانده‌نشده</span>}</div><p>{n.body || 'بدون توضیحات تکمیلی'}</p><small>{n.category} · {new Date(n.date).toLocaleString('fa-IR')}{n.remindAt ? ' · یادآوری: ' + new Date(n.remindAt).toLocaleString('fa-IR') : ''}</small></div><button className="icon-btn" title="علامت‌گذاری به‌عنوان خوانده‌شده" onClick={() => markRead(n.id)}><Check/></button></article>) : <div className="empty-state large"><Bell size={28}/><b>اعلانی برای نمایش وجود ندارد</b><p>یادآور جدید ایجاد کنید یا بعداً منابع اطلاع‌رسانی را پیکربندی کنید.</p></div>}</div>
          {showNoticeForm && <div className="modal-backdrop" onClick={() => setShowNoticeForm(false)}><form className="dialog" onSubmit={addNotice} onClick={e => e.stopPropagation()}><div className="dialog-head"><b>افزودن یادآور</b><button type="button" onClick={() => setShowNoticeForm(false)}><X/></button></div><label>عنوان یادآور<input autoFocus value={noticeTitle} onChange={e => setNoticeTitle(e.target.value)} required/></label><label>توضیحات<textarea value={noticeBody} onChange={e => setNoticeBody(e.target.value)}/></label><button className="primary-btn">ثبت یادآور</button></form></div>}
        </div>}
        {(section === 'bookmarks' || section === 'services') && <div className="module-view">
          <div className="page-heading"><div><span className="eyebrow-dark">بانک سامانه‌ها</span><h1>{section === 'services' ? 'دسته‌بندی خدمات کافی‌نت' : 'مدیریت بوکمارک‌ها'}</h1><p>دسته‌بندی‌ها و میانبرهای خود را متناسب با خدمات کافی‌نت تنظیم کنید.</p></div><div className="heading-actions"><button className="outline-btn" onClick={importBookmarks}>ورود فایل</button><button className="outline-btn" onClick={exportBookmarks}>خروجی JSON</button><button className="outline-btn" onClick={() => setShowGroupForm(true)}><FolderPlus size={16}/> دسته جدید</button><button className="primary-btn" onClick={() => { setEditingBookmark(null); setBookmarkTitle(''); setBookmarkUrl(''); setBookmarkGroup(groups[0]?.id || ''); setShowBookmarkForm(true); }}><Plus size={16}/> افزودن سامانه</button></div></div>
          <div className="manage-search"><Search/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="جستجو در نام سامانه‌ها..."/><span>{allBookmarks.length} سامانه</span><button className="outline-btn" onClick={() => setBookmarkSort(old => old === 'custom' ? 'title' : 'custom')}>{bookmarkSort === 'custom' ? 'مرتب‌سازی الفبایی' : 'ترتیب دستی'}</button></div>
          <div className="manage-groups">{filteredGroups.map(g => <section className="manage-group" key={g.id}><div className="manage-group-head"><div className="group-icon">{iconFor(g.icon)}</div><b>{g.title}</b><span>{g.items.length} مورد</span><button className="icon-btn" title="حذف دسته" onClick={() => { if (confirm('این دسته و میانبرهای آن حذف شود؟')) setGroups(old => old.filter(x => x.id !== g.id)); }}><Trash2 size={15}/></button></div><div className="manage-bookmarks">{g.items.map(b => <div className="manage-bookmark" key={b.id}><span className="site-favicon">{b.title.slice(0,1)}</span><div><b>{b.title}</b><small>{b.url}</small></div><button className="text-btn" onClick={() => void navigate(b.url)}>باز کردن</button><button className="icon-btn" title="ویرایش سامانه" onClick={() => editBookmark(g.id, b)}><Pencil size={15}/></button><button className="icon-btn danger" title="حذف میانبر" onClick={() => removeBookmark(g.id, b.id)}><Trash2 size={15}/></button></div>)}</div></section>)}</div>
          {showBookmarkForm && <div className="modal-backdrop" onClick={() => setShowBookmarkForm(false)}><form className="dialog" onSubmit={addBookmark} onClick={e => e.stopPropagation()}><div className="dialog-head"><b>{editingBookmark ? 'ویرایش سامانه' : 'افزودن سامانه'}</b><button type="button" onClick={() => setShowBookmarkForm(false)}><X/></button></div><label>نام سامانه<input autoFocus value={bookmarkTitle} onChange={e => setBookmarkTitle(e.target.value)} required/></label><label>نشانی اینترنتی<input value={bookmarkUrl} onChange={e => setBookmarkUrl(e.target.value)} required placeholder="https://example.ir"/></label><label>دسته‌بندی<select value={bookmarkGroup} onChange={e => setBookmarkGroup(e.target.value)}>{groups.map(g => <option value={g.id} key={g.id}>{g.title}</option>)}</select></label><button className="primary-btn">{editingBookmark ? 'ذخیره تغییرات' : 'ذخیره سامانه'}</button></form></div>}
          {showGroupForm && <div className="modal-backdrop" onClick={() => setShowGroupForm(false)}><form className="dialog" onSubmit={addGroup} onClick={e => e.stopPropagation()}><div className="dialog-head"><b>ایجاد دسته‌بندی</b><button type="button" onClick={() => setShowGroupForm(false)}><X/></button></div><label>عنوان دسته<input autoFocus value={groupTitle} onChange={e => setGroupTitle(e.target.value)} required placeholder="مثلاً خدمات بانکی"/></label><button className="primary-btn">ایجاد دسته</button></form></div>}
        </div>}
        {section !== 'home' && section !== 'browser' && section !== 'notices' && section !== 'bookmarks' && section !== 'services' && section !== 'history' && section !== 'downloads' && section !== 'profile-tabs' && section !== 'settings' && section !== 'customers' && section !== 'orders' && section !== 'tools' && <div className="module-placeholder"><div className="module-icon"><Sparkles/></div><h2>{sectionTitles[section] || (section === 'downloads' ? 'مدیریت دانلودها' : section === 'tools' ? 'ابزارهای کافی‌نت' : 'بخش جدید')}</h2><p>این بخش در نقشه توسعه قرار دارد و هنوز به ماژول عملیاتی متصل نشده است.</p><span className="status-pill">در حال توسعه</span></div>}
        {section === 'tools' && <UtilityCenter onPrint={async () => { if (window.cafeBrowser?.printDocument) await window.cafeBrowser.printDocument(); else window.print(); }} onScan={async () => { const opened = await window.cafeBrowser?.openScanner?.(); if (!opened) window.alert('برنامه اسکن سیستم در دسترس نیست؛ از گزینه اسکن با دوربین استفاده کنید.'); }} onCalendar={() => void navigate('https://www.time.ir/')} />}
        {section === 'customers' && <div className="module-view">
          <div className="page-heading"><div><span className="eyebrow-dark">مدیریت ارتباط با مشتری</span><h1>مشتریان</h1><p>اطلاعات تماس، یادداشت‌ها و تعداد سفارش‌های هر مشتری در این دستگاه نگهداری می‌شود.</p></div><button className="primary-btn" onClick={() => setShowCustomerForm(true)}><Plus size={16}/> مشتری جدید</button></div>
          {secureDataMessage && <div className="secure-data-notice" role="status">{secureDataMessage}</div>}
          <div className="manage-search"><Search/><input value={customerSearch} onChange={e => setCustomerSearch(e.target.value)} placeholder="جستجوی نام، تلفن یا یادداشت..."/><span>{customers.length} مشتری</span></div>
          <div className="manage-groups">
            {filteredCustomers.length ? filteredCustomers.map(customer => <section className="manage-group" key={customer.id}>
              <div className="manage-group-head"><div className="group-icon"><Users size={18}/></div><b>{customer.name}</b><span>{orders.filter(order => order.customerId === customer.id).length} سفارش</span><a className="text-btn" href={'tel:' + customer.phone}>تماس</a><button className="icon-btn danger" title="حذف مشتری" onClick={() => removeCustomer(customer.id)}><Trash2 size={15}/></button></div>
              <div className="manage-bookmarks"><div className="manage-bookmark"><b>{customer.phone}</b><small>{customer.notes || 'یادداشتی ثبت نشده است'}</small><small>عضویت: {new Date(customer.createdAt).toLocaleDateString('fa-IR')}</small></div></div>
            </section>) : <div className="empty-state large"><Users size={28}/><b>مشتری‌ای ثبت نشده است</b><p>با افزودن مشتری، اطلاعات تماس و سفارش‌های او را مدیریت کنید.</p></div>}
          </div>
          {showCustomerForm && <div className="modal-backdrop" onClick={() => setShowCustomerForm(false)}><form className="dialog" onSubmit={addCustomer} onClick={e => e.stopPropagation()}><div className="dialog-head"><b>ثبت مشتری جدید</b><button type="button" onClick={() => setShowCustomerForm(false)}><X/></button></div><label>نام و نام خانوادگی<input autoFocus value={customerName} onChange={e => setCustomerName(e.target.value)} required maxLength={100}/></label><label>شماره تماس<input value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} required inputMode="tel" maxLength={30}/></label><label>یادداشت<textarea value={customerNotes} onChange={e => setCustomerNotes(e.target.value)} maxLength={1000}/></label><button className="primary-btn">ذخیره مشتری</button></form></div>}
        </div>}
        {section === 'orders' && <div className="module-view">
          <div className="page-heading"><div><span className="eyebrow-dark">پیگیری خدمات</span><h1>سفارش‌ها</h1><p>سفارش‌های مشتریان، مبلغ و وضعیت انجام خدمت را ثبت و پیگیری کنید.</p></div><div className="heading-actions"><button className="outline-btn" onClick={exportOrdersCsv}>خروجی CSV</button><button className="primary-btn" onClick={() => { if (!customers.length) { window.alert('ابتدا یک مشتری ثبت کنید.'); return; } setShowOrderForm(true); }}><Plus size={16}/> سفارش جدید</button></div></div>
          {secureDataMessage && <div className="secure-data-notice" role="status">{secureDataMessage}</div>}
          <div className="manage-search"><Search/><input value={orderSearch} onChange={e => setOrderSearch(e.target.value)} placeholder="جستجوی خدمت یا نام مشتری..."/><span>{orders.length} سفارش</span></div>
          <div className="manage-groups">
            {filteredOrders.length ? filteredOrders.map(order => {
              const customer = customers.find(item => item.id === order.customerId);
              const statusLabels = { new: 'جدید', 'in-progress': 'در حال انجام', done: 'تکمیل‌شده', cancelled: 'لغوشده' };
              return <section className="manage-group" key={order.id}><div className="manage-group-head"><div className="group-icon"><BriefcaseBusiness size={18}/></div><b>{order.service}</b><span>{statusLabels[order.status]}</span></div><div className="manage-bookmarks"><div className="manage-bookmark"><div><b>{customer?.name || 'مشتری حذف‌شده'}</b><small>{customer?.phone || ''}</small><small>{new Date(order.createdAt).toLocaleString('fa-IR')}</small></div><b>{order.amount.toLocaleString('fa-IR')} تومان</b><select aria-label="وضعیت سفارش" value={order.status} onChange={e => updateOrderStatus(order.id, e.target.value as ServiceOrder['status'])}><option value="new">جدید</option><option value="in-progress">در حال انجام</option><option value="done">تکمیل‌شده</option><option value="cancelled">لغوشده</option></select><button className="icon-btn danger" title="حذف سفارش" onClick={() => removeOrder(order.id)}><Trash2 size={15}/></button></div></div></section>;
            }) : <div className="empty-state large"><BriefcaseBusiness size={28}/><b>سفارشی ثبت نشده است</b><p>برای ثبت سفارش، ابتدا مشتری را اضافه کنید.</p></div>}
          </div>
          {showOrderForm && <div className="modal-backdrop" onClick={() => setShowOrderForm(false)}><form className="dialog" onSubmit={addOrder} onClick={e => e.stopPropagation()}><div className="dialog-head"><b>ثبت سفارش جدید</b><button type="button" onClick={() => setShowOrderForm(false)}><X/></button></div><label>مشتری<select value={orderCustomerId} onChange={e => setOrderCustomerId(e.target.value)} required><option value="">انتخاب مشتری</option>{customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name} — {customer.phone}</option>)}</select></label><label>عنوان خدمت<input autoFocus value={orderService} onChange={e => setOrderService(e.target.value)} required maxLength={120} placeholder="مثلاً ثبت‌نام آزمون"/></label><label>مبلغ (تومان)<input type="number" min="0" step="1" value={orderAmount} onChange={e => setOrderAmount(e.target.value)} required/></label><label>وضعیت<select value={orderStatus} onChange={e => setOrderStatus(e.target.value as ServiceOrder['status'])}><option value="new">جدید</option><option value="in-progress">در حال انجام</option><option value="done">تکمیل‌شده</option><option value="cancelled">لغوشده</option></select></label><button className="primary-btn">ثبت سفارش</button></form></div>}
        </div>}
        {section === 'settings' && <div className="module-view">
          <div className="page-heading"><div><span className="eyebrow-dark">وضعیت و نگهداری</span><h1>تنظیمات و عیب‌یابی</h1><p>گزارش‌های فنی محلی برای بررسی خطاهای مرورگر؛ نشانی کامل صفحات در گزارش‌ها حذف یا محدود می‌شود.</p></div><div className="heading-actions"><button className="outline-btn" onClick={() => void refreshDiagnostics()} disabled={diagnosticsLoading}><RotateCw size={16}/> تازه‌سازی گزارش</button><button className="outline-btn" onClick={() => void clearDiagnostics()}><Trash2 size={16}/> پاک‌سازی گزارش‌ها</button></div></div>
          <section className="manage-group">
            <div className="manage-group-head"><div className="group-icon"><Download size={18}/></div><b>به‌روزرسانی نرم‌افزار</b><span>{updateState.currentVersion ? 'نسخه نصب‌شده: '+updateState.currentVersion : 'مدیریت نسخه'}</span></div>
            <div style={{padding:'14px'}}>
              <p>{updateState.message}</p>
              {updateState.supported && updateState.status === 'downloading' && <div className="download-progress"><span style={{width:updateState.percent+'%'}}/></div>}
              {updateState.supported && updateState.status === 'downloading' && <small>{updateState.percent}%</small>}
              {!updateState.supported && <p>به‌روزرسانی خودکار فقط در نسخه نصب‌شده ویندوز فعال است.</p>}
              <div className="heading-actions">
                <button className="outline-btn" onClick={() => void checkForUpdates()} disabled={!updateState.supported || updateState.status === 'checking' || updateState.status === 'downloading'}><RotateCw size={16}/> بررسی نسخه جدید</button>
                {updateState.status === 'available' && <span>نسخه جدید {updateState.version} پیدا شد؛ دریافت آغاز می‌شود…</span>}
                {updateState.status === 'downloaded' && <button className="primary-btn" onClick={() => void installUpdate()}><Check size={16}/> نصب و راه‌اندازی مجدد</button>}
              </div>
            </div>
          </section>
          <section className="manage-group">
            <div className="manage-group-head"><div className="group-icon"><FileText size={18}/></div><b>پشتیبان اطلاعات میزکار</b></div>
            <div style={{padding:'14px'}}>
              <p>از اطلاعات کاری و تنظیمات همین پروفایل شامل بوکمارک‌ها، یادآورها، تاریخچه، دانلودها، مشتریان، سفارش‌ها، تم، ابزارک‌ها، یادداشت‌ها، کارهای روزانه و میانبرهای شخصی فایل پشتیبان رمزنگاری‌شده تهیه می‌کند. در نسخه دسکتاپ و اندروید، داده‌های اصلی میزکار نیز در مخزن امن دستگاه رمزنگاری می‌شوند. رمز فایل را جداگانه و در جای امن نگه دارید؛ بدون آن بازیابی ممکن نیست.</p>
              <button className="outline-btn" onClick={exportWorkspaceBackup}><Download size={16}/> دریافت نسخه پشتیبان</button>
              <input id="workspace-backup-import" type="file" accept="application/json,.json,.kbackup" style={{display:'none'}} onChange={e => { const file = e.currentTarget.files?.[0]; if (file) void importWorkspaceBackup(file); e.currentTarget.value = ''; }} />
              <button className="outline-btn" style={{marginInlineStart:8}} onClick={() => document.getElementById('workspace-backup-import')?.click()}>بازیابی نسخه پشتیبان</button>
              {backupMessage && <p role="status">{backupMessage}</p>}
            </div>
          </section>
          <section className="manage-group">
            <div className="manage-group-head"><div className="group-icon"><ShieldCheck size={18}/></div><b>گزارش خطاهای مرورگر</b><span>{diagnosticsLoading ? 'در حال خواندن…' : diagnostics ? diagnostics.split('\n').length + ' رویداد' : 'بدون گزارش'}</span></div>
            {diagnosticsMessage && <p style={{padding:'8px 14px'}}>{diagnosticsMessage}</p>}
            <pre dir="ltr" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:420,overflowY:'auto',margin:0,padding:14,fontSize:12,background:'var(--surface-muted, #f4f6f8)',borderRadius:8}}>{diagnostics || (diagnosticsLoading ? 'در حال دریافت گزارش‌ها…' : 'گزارشی ثبت نشده است.')}</pre>
          </section>
                    <section className="manage-group site-policy-panel">
            <div className="manage-group-head"><div className="group-icon"><ShieldCheck size={18}/></div><b>سیاست امنیتی مجوزها</b><span>ویژه پروفایل فعلی</span></div>
            <div className="site-policy-body">
              <p>رفتار پیش‌فرض درخواست‌های دسترسی سایت‌ها را تعیین کنید. حالت امن پیشنهادی «پرسیدن هنگام نیاز» است؛ در حالت مسدودسازی، حتی مجوزهای قبلی نیز تا زمان بازگشت به حالت پرسیدن قابل استفاده نیستند.</p>
              <div className="site-policy-default"><label htmlFor="site-permission-default">سیاست عمومی</label>
                <select id="site-permission-default" value={sitePermissionPolicy.defaultPolicy} disabled={sitePermissionPolicySaving} onChange={e => void saveSitePermissionPolicy({ ...sitePermissionPolicy, defaultPolicy: e.target.value as 'ask' | 'block' })}>
                  <option value="ask">پرسیدن هنگام نیاز (پیش‌فرض)</option><option value="block">مسدودسازی همه مجوزها</option>
                </select>
              </div>
              <div className="site-policy-options"><b>مسدودسازی مجوزهای مشخص</b>
                {SITE_PERMISSION_OPTIONS.map(option => <label key={option.key}><input type="checkbox" checked={sitePermissionPolicy.blockedPermissions.includes(option.key)} disabled={sitePermissionPolicySaving || sitePermissionPolicy.defaultPolicy === 'block'} onChange={e => {
                  const blockedPermissions = e.target.checked ? [...sitePermissionPolicy.blockedPermissions, option.key] : sitePermissionPolicy.blockedPermissions.filter(key => key !== option.key);
                  void saveSitePermissionPolicy({ ...sitePermissionPolicy, blockedPermissions });
                }}/><span>{option.label}</span></label>)}
              </div>
              {sitePermissionPolicy.defaultPolicy === 'block' && <small className="site-policy-note">سیاست عمومی همه موارد را مسدود کرده است؛ فهرست مجوزهای اختصاصی پس از بازگشت به حالت پرسیدن دوباره قابل تنظیم خواهد بود.</small>}
            </div>
          </section>
          <section className="manage-group site-permissions-panel">
            <div className="manage-group-head"><div className="group-icon"><ShieldCheck size={18}/></div><b>مجوزهای وب‌سایت‌ها</b><span>{sitePermissions.length.toLocaleString('fa-IR')} دسترسی فعال</span></div>
            <div className="site-permissions-toolbar">
              <p>فقط مجوزهایی نمایش داده می‌شوند که قبلاً برای همین پروفایل تأیید کرده‌اید. موارد ناشناس و همه درخواست‌های حالت ناشناس به‌صورت پیش‌فرض مسدود هستند.</p>
              <div className="heading-actions">
                <button className="outline-btn" onClick={() => void refreshSitePermissions()} disabled={sitePermissionsLoading}><RotateCw size={15}/> تازه‌سازی</button>
                <button className="outline-btn" onClick={() => void resetSitePermissions()} disabled={!sitePermissions.length}><ShieldCheck size={15}/> لغو همه مجوزها</button>
              </div>
            </div>
            {sitePermissionsMessage && <p className="site-permissions-message" role="status">{sitePermissionsMessage}</p>}
            <div className="site-permission-list">
              {sitePermissionsLoading ? <p className="site-permission-empty">در حال دریافت مجوزها…</p> : sitePermissions.length ? sitePermissions.map(item => <article className="site-permission-row" key={item.origin+'|'+item.permission}>
                <div className="site-permission-info"><b dir="ltr">{item.origin}</b><small>{item.label}</small></div>
                <button className="outline-btn danger-outline" onClick={() => void revokeSitePermission(item.origin,item.permission)}><X size={14}/> لغو دسترسی</button>
              </article>) : <p className="site-permission-empty">هیچ مجوز ذخیره‌شده‌ای برای این پروفایل وجود ندارد.</p>}
            </div>
          </section>
          <section className="manage-group">
            <div className="manage-group-head"><div className="group-icon"><ShieldCheck size={18}/></div><b>حریم خصوصی و داده‌های وب</b></div>
            <div style={{padding:'14px'}}>
              <p>پاک‌سازی، کوکی‌ها، نشست‌های ورود، حافظه محلی سایت‌ها، کش و اطلاعات فرم ذخیره‌شده را در فضای مرور فعال حذف می‌کند. پس از آن ممکن است لازم باشد دوباره وارد وب‌سایت‌ها شوید.</p>
              <button className="outline-btn" onClick={() => void clearSiteData()}><Trash2 size={16}/> پاک‌سازی داده‌های وب</button>
              {siteDataMessage && <p role="status">{siteDataMessage}</p>}
            </div>
          </section>
          <section className="manage-group">
            <div className="manage-group-head"><div className="group-icon"><ShieldCheck size={18}/></div><b>وضعیت قابلیت‌ها</b></div>
            <div className="manage-bookmarks"><div className="manage-bookmark"><b>ذخیره تب‌های عادی</b><small>نشانی تب‌ها و تب فعال روی همین پروفایل ذخیره می‌شوند.</small></div><div className="manage-bookmark"><b>حالت ناشناس</b><small>تب‌های ناشناس در بازیابی نشست عادی وارد نمی‌شوند.</small></div><div className="manage-bookmark"><b>گزارش خطا</b><small>گزارش‌ها در حافظه محلی برنامه نگهداری می‌شوند و از این صفحه قابل پاک‌سازی هستند.</small></div></div>
          </section>
        </div>}
        {section === 'downloads' && <div className="module-view">
          <div className="page-heading"><div><span className="eyebrow-dark">مدیریت فایل‌ها</span><h1>دانلودها</h1><p>سوابق دانلود روی همین دستگاه ذخیره می‌شوند و پس از اجرای مجدد باقی می‌مانند</p></div><button className="outline-btn" onClick={() => setDownloads([])}><Trash2 size={16}/> پاک‌سازی فهرست</button></div>
          <div className="download-list">{downloads.length ? downloads.map(item => <article className="download-item" key={item.id}><div className="download-icon"><Download size={19}/></div><div className="download-copy"><b>{item.filename}</b><small dir="ltr">{item.url}</small><div className="download-progress"><span style={{ width: item.totalBytes > 0 ? Math.min(100, item.receivedBytes / item.totalBytes * 100) + '%' : item.state === 'completed' ? '100%' : '0%' }}/></div><small>{item.state === 'completed' ? 'تکمیل شد' : item.state === 'paused' ? 'موقتاً متوقف شده' : item.state === 'interrupted' ? 'ارتباط قطع شد' : item.state === 'cancelled' ? 'لغو شد' : 'در حال دریافت'} · {item.totalBytes > 0 ? Math.round(item.receivedBytes / item.totalBytes * 100).toLocaleString('fa-IR') + '٪' : 'در حال دریافت اطلاعات حجم'}</small><small>{formatBytes(item.receivedBytes)} از {item.totalBytes > 0 ? formatBytes(item.totalBytes) : 'حجم نامشخص'}{(item.state === 'progressing' || item.state === 'paused') && item.speedBps ? ' · سرعت ' + formatBytes(item.speedBps) + '/s' + (item.remainingSeconds != null ? ' · حدود ' + formatDuration(item.remainingSeconds) + ' باقی‌مانده' : '') : ''}</small></div>{item.state === 'completed' && item.savePath && <><button className="text-btn" onClick={() => void window.cafeBrowser?.openDownload?.(item.id, item.savePath)}>بازکردن فایل</button><button className="icon-btn" title="نمایش در پوشه" onClick={() => void window.cafeBrowser?.revealDownload?.(item.savePath!)}><FolderOpen size={15}/></button></>}{(item.state === 'progressing' || item.state === 'paused') && <><button className="icon-btn" title={item.state === 'paused' ? 'ادامه دانلود' : 'توقف موقت'} onClick={() => void (item.state === 'paused' ? window.cafeBrowser?.resumeDownload?.(item.id) : window.cafeBrowser?.pauseDownload?.(item.id))}>{item.state === 'paused' ? <Play size={15}/> : <Pause size={15}/>}</button><button className="icon-btn danger" title="لغو دانلود" onClick={() => void window.cafeBrowser?.cancelDownload?.(item.id)}><X size={15}/></button></>}{item.state === 'interrupted' && <button className="text-btn" disabled title="این دانلود پس از قطع اتصال قابل ادامه نیست">اتصال قطع شده</button>}</article>) : <div className="empty-state large"><Download size={28}/><b>هنوز فایلی دانلود نشده است</b><p>دانلود فایل از صفحات وب در این بخش نمایش داده می‌شود.</p></div>}</div>
        </div>}
        {section === 'history' && <div className="module-view">
          <div className="page-heading"><div><span className="eyebrow-dark">سوابق مرور وب</span><h1>تاریخچه بازدیدها</h1><p>سوابق همین پروفایل؛ حذف موارد از این بخش در نسخه پشتیبان رمزنگاری‌شده نیز اعمال می‌شود.</p></div><button className="outline-btn" onClick={() => { if (confirm('تمام تاریخچه بازدیدها پاک شود؟')) { setHistory([]); setSelectedHistoryIds([]); } }}><Trash2 size={16}/> پاک‌سازی تاریخچه</button></div>
          <div className="manage-search"><Search/><input value={historySearch} onChange={e => setHistorySearch(e.target.value)} placeholder="جستجو در عنوان یا نشانی..."/><span>{filteredHistory.length} بازدید</span></div>
          <div className="history-bulk-actions">
            <label><input type="checkbox" checked={filteredHistory.length > 0 && filteredHistory.every(item => selectedHistoryIds.includes(item.id))} onChange={e => setSelectedHistoryIds(e.target.checked ? Array.from(new Set([...selectedHistoryIds, ...filteredHistory.map(item => item.id)])) : selectedHistoryIds.filter(id => !filteredHistory.some(item => item.id === id)))}/> انتخاب موارد نمایش‌داده‌شده</label>
            <span>{selectedHistoryCount.toLocaleString('fa-IR')} مورد انتخاب‌شده</span>
            <button className="outline-btn" disabled={selectedHistoryCount === 0} onClick={() => { setHistory(old => old.filter(item => !selectedHistoryIds.includes(item.id))); setSelectedHistoryIds([]); }}><Trash2 size={14}/> حذف انتخاب‌شده‌ها</button>
          </div>
          <div className="history-list">{filteredHistory.length ? filteredHistory.map(item => {
            let hostname = '';
            try { hostname = new URL(item.url).hostname; } catch { /* invalid legacy URL */ }
            return <article className="history-item" key={item.id}><input className="history-select" type="checkbox" aria-label={'انتخاب '+item.title} checked={selectedHistoryIds.includes(item.id)} onChange={e => setSelectedHistoryIds(old => e.target.checked ? [...old, item.id] : old.filter(id => id !== item.id))}/><div className="history-icon"><History size={18}/></div><div className="history-copy"><b>{item.title}</b><small dir="ltr">{item.url}</small><small>{new Date(item.visitedAt).toLocaleString('fa-IR')}</small></div><button className="text-btn" onClick={() => void navigate(item.url)}>باز کردن</button>{hostname && <button className="text-btn" title="حذف تمام سوابق همین دامنه" onClick={() => { if (confirm('تمام سوابق دامنه '+hostname+' حذف شود؟')) setHistory(old => old.filter(entry => { try { return new URL(entry.url).hostname !== hostname; } catch { return true; } })); setSelectedHistoryIds([]); }}>حذف دامنه</button>}<button className="icon-btn danger" title="حذف از تاریخچه" onClick={() => { setHistory(old => old.filter(x => x.id !== item.id)); setSelectedHistoryIds(old => old.filter(id => id !== item.id)); }}><Trash2 size={15}/></button></article>;
          }) : <div className="empty-state large"><History size={28}/><b>تاریخچه‌ای برای نمایش وجود ندارد</b><p>پس از باز کردن وب‌سایت‌ها، سوابق مرور در این بخش ثبت می‌شوند.</p></div>}</div>
        </div>}
        {section === 'profile-tabs' && <div className="module-view">
          <div className="page-heading"><div><span className="eyebrow-dark">کنترل مرورگرهای ایزوله</span><h1>تب‌های پروفایل</h1><p>داشبورد فقط عنوان و نشانی تب‌ها را می‌بیند؛ کوکی‌ها و داده‌های وب در فرایند مستقل پروفایل باقی می‌مانند.</p></div><button className="outline-btn" onClick={() => void refreshProfileTabs()}><RotateCw size={16}/> تازه‌سازی</button></div>
          {profiles.length === 0 ? <div className="empty-state large">ابتدا یک پروفایل مستقل بسازید.</div> : <div className="manage-groups">
            {profiles.map(profile => <section className="manage-group" key={profile.id}>
              <div className="manage-group-head"><div className="group-icon"><Users size={18}/></div><b>{profile.name}</b><span>پروفایل {profile.slot || '—'}</span><button className="text-btn" onClick={() => void changeProfile(profile.id)}>بازکردن مرورگر</button></div>
              {profile.id === activeProfileId && <div className="manage-bookmarks">
                {(profileTabs?.tabs || []).map(tab => <div className="manage-bookmark" key={tab.id}>
                  <span className="site-favicon">{tab.title.slice(0,1)}</span><div><b>{tab.title || 'تب بدون عنوان'}</b><small dir="ltr">{tab.url}</small></div>
                  <button className="text-btn" onClick={() => void controlProfileTab('activate', tab.id)}>فعال‌سازی</button>
                  <button className="icon-btn danger" title="بستن تب" onClick={() => void controlProfileTab('close', tab.id)}><X size={15}/></button>
                </div>)}
                {profileTabsLoading && <small>در حال دریافت فهرست تب‌ها…</small>}
                {!profileTabsLoading && (!profileTabs || profileTabs.tabs.length === 0) && <small>هنوز اطلاعات تب‌ها دریافت نشده است؛ مرورگر پروفایل را باز کنید و دوباره تازه‌سازی کنید.</small>}
              </div>}
              {profile.id === activeProfileId && <div className="heading-actions" style={{padding:'10px 14px'}}>
                <button className="outline-btn" onClick={() => void controlProfileTab('new')}>تب جدید</button>
                <button className="outline-btn" onClick={() => void controlProfileTab('back')}>بازگشت</button>
                <button className="outline-btn" onClick={() => void controlProfileTab('reload')}>بارگذاری مجدد</button>
              </div>}
            </section>)}
          </div>}
        </div>}
        {section === 'browser' && <div className="browser-placeholder"><div className="browser-placeholder-icon"><Search size={30}/></div><h2>فضای مرور وب</h2><p>صفحه وب در پنجره مرورگر نمایش داده می‌شود. برای بازگشت به میز کار، خانه را انتخاب کنید.</p><button onClick={goHome}>بازگشت به صفحه اصلی</button></div>}
      </main>
    </div>
    <footer><span><i className="online-dot"/>محیط کاری Karsabt</span><span>نسخه ۰.۲.۰ · فارسی</span></footer>
  </div>);
}
