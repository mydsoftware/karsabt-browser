import { useEffect, useRef, useState } from 'react';
import { PDFDocument, degrees } from 'pdf-lib';
import { FileText, Printer, ScanLine, CalendarDays, Merge, RotateCw, Scissors, Minimize2, Download, Camera, AlertCircle, CheckCircle2 } from 'lucide-react';

type Props = { onPrint: () => void | Promise<void>; onScan: () => void | Promise<void>; onCalendar: () => void };

type PdfMode = 'merge' | 'split' | 'rotate' | 'optimize';

function parsePageRange(value: string, pageCount: number): number[] {
  const indexes = new Set<number>();
  const normalized = value.replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))).replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/[،؛]/g, ',');
  for (const raw of normalized.split(',')) {
    const part = raw.trim();
    if (!part) continue;
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) throw new Error('بازه صفحات معتبر نیست؛ نمونه: 1-3,5');
    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);
    if (start < 1 || end < start || end > pageCount) throw new Error(`شماره صفحه باید بین ۱ تا ${pageCount} باشد.`);
    for (let page = start; page <= end; page++) indexes.add(page - 1);
  }
  if (!indexes.size) throw new Error('حداقل یک صفحه را مشخص کنید.');
  return [...indexes].sort((a, b) => a - b);
}

function saveBlob(bytes: Uint8Array, filename: string) {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  return url;
}

export default function UtilityCenter({ onPrint, onScan, onCalendar }: Props) {
  const [mode, setMode] = useState<PdfMode>('merge');
  const [files, setFiles] = useState<File[]>([]);
  const [pageRange, setPageRange] = useState('1');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const cameraInput = useRef<HTMLInputElement>(null);
  const previewFrame = useRef<HTMLIFrameElement>(null);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  function chooseMode(next: PdfMode) {
    setMode(next);
    setMessage('');
    setError('');
  }

  async function processPdf() {
    setBusy(true); setMessage(''); setError('');
    try {
      if (!files.length) throw new Error('ابتدا فایل PDF را انتخاب کنید.');
      if (files.some(file => file.size > 100 * 1024 * 1024)) throw new Error('حداکثر حجم مجاز هر فایل ۱۰۰ مگابایت است.');
      if (mode === 'merge' && files.length < 2) throw new Error('برای ادغام، حداقل دو فایل PDF انتخاب کنید.');
      if (mode !== 'merge' && files.length !== 1) throw new Error('برای این عملیات فقط یک فایل PDF انتخاب کنید.');
      const output = await PDFDocument.create();
      if (mode === 'merge') {
        for (const file of files) {
          const source = await PDFDocument.load(await file.arrayBuffer());
          const pages = await output.copyPages(source, source.getPageIndices());
          pages.forEach(page => output.addPage(page));
        }
      } else {
        const source = await PDFDocument.load(await files[0].arrayBuffer());
        if (mode === 'rotate') {
          source.getPages().forEach(page => page.setRotation(degrees((page.getRotation().angle + 90) % 360)));
          const bytes = await source.save({ useObjectStreams: true });
          const nextUrl = saveBlob(bytes, 'karsabt-rotated.pdf');
          setPreviewUrl(old => { if (old) URL.revokeObjectURL(old); return nextUrl; });
          setMessage('تمام صفحات فایل ۹۰ درجه چرخانده شدند.');
          return;
        }
        if (mode === 'split') {
          const indexes = parsePageRange(pageRange, source.getPageCount());
          const pages = await output.copyPages(source, indexes);
          pages.forEach(page => output.addPage(page));
        } else {
          const pages = await output.copyPages(source, source.getPageIndices());
          pages.forEach(page => output.addPage(page));
        }
      }
      const bytes = await output.save({ useObjectStreams: true });
      const filename = mode === 'merge' ? 'karsabt-merged.pdf' : mode === 'split' ? 'karsabt-pages.pdf' : 'karsabt-optimized.pdf';
      const nextUrl = saveBlob(bytes, filename);
      setPreviewUrl(old => { if (old) URL.revokeObjectURL(old); return nextUrl; });
      setMessage(mode === 'merge' ? 'فایل‌ها با موفقیت ادغام شدند.' : mode === 'split' ? 'صفحات انتخاب‌شده استخراج شدند.' : 'ساختار فایل PDF بهینه‌سازی شد.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'پردازش فایل انجام نشد.');
    } finally { setBusy(false); }
  }

  async function convertCameraImages(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const pdf = await PDFDocument.create();
      for (const file of Array.from(list)) {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('امکان آماده‌سازی تصویر اسکن‌شده وجود ندارد.');
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        const jpeg = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('تبدیل تصویر ناموفق بود.')), 'image/jpeg', 0.88));
        const image = await pdf.embedJpg(await jpeg.arrayBuffer());
        const page = pdf.addPage([595.28, 841.89]);
        const scale = Math.min(page.getWidth() / image.width, page.getHeight() / image.height);
        const width = image.width * scale; const height = image.height * scale;
        page.drawImage(image, { x: (page.getWidth() - width) / 2, y: (page.getHeight() - height) / 2, width, height });
      }
      const nextUrl = saveBlob(await pdf.save({ useObjectStreams: true }), 'karsabt-scan.pdf');
      setPreviewUrl(old => { if (old) URL.revokeObjectURL(old); return nextUrl; });
      setMessage('تصاویر به یک فایل PDF چندصفحه‌ای تبدیل شدند.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'تبدیل تصاویر به PDF انجام نشد.');
    } finally { setBusy(false); if (cameraInput.current) cameraInput.current.value = ''; }
  }

  return <div className="module-view utility-center">
    <div className="page-heading"><div><span className="eyebrow-dark">ابزارهای کاربردی مرورگر</span><h1>مرکز ابزارها</h1><p>مدیریت PDF، چاپ، اسکن و دسترسی به تقویم رسمی ایران</p></div></div>
    <div className="utility-action-grid">
      <button className="utility-action-card" onClick={() => void onPrint()}><Printer/><b>چاپ صفحه جاری</b><small>ارسال صفحه وب به چاپگر متصل</small></button>
      <button className="utility-action-card" onClick={() => void onScan()}><ScanLine/><b>اسکن با دستگاه</b><small>بازکردن ابزار اسکن سیستم‌عامل</small></button>
      <button className="utility-action-card" onClick={() => cameraInput.current?.click()}><Camera/><b>اسکن با دوربین</b><small>گرفتن تصویر و ساخت PDF چندصفحه‌ای</small></button>
      <button className="utility-action-card" onClick={onCalendar}><CalendarDays/><b>تقویم رسمی time.ir</b><small>تاریخ، مناسبت‌ها و تعطیلات</small></button>
    </div>
    <input ref={cameraInput} type="file" accept="image/*" capture="environment" multiple hidden onChange={event => void convertCameraImages(event.currentTarget.files)} />
    <section className="manage-group pdf-tools-panel">
      <div className="manage-group-head"><div className="group-icon"><FileText size={18}/></div><b>ابزارهای PDF</b><span>پردازش روی همین دستگاه</span></div>
      <div className="pdf-tool-tabs">
        <button className={mode === 'merge' ? 'chosen' : ''} onClick={() => chooseMode('merge')}><Merge size={16}/> ادغام</button>
        <button className={mode === 'split' ? 'chosen' : ''} onClick={() => chooseMode('split')}><Scissors size={16}/> استخراج صفحات</button>
        <button className={mode === 'rotate' ? 'chosen' : ''} onClick={() => chooseMode('rotate')}><RotateCw size={16}/> چرخش</button>
        <button className={mode === 'optimize' ? 'chosen' : ''} onClick={() => chooseMode('optimize')}><Minimize2 size={16}/> بهینه‌سازی</button>
      </div>
      <div className="pdf-tool-body">
        <label className="pdf-file-picker"><FileText size={20}/><span>{files.length ? files.map(file => file.name).join('، ') : 'انتخاب فایل PDF'}</span><input type="file" accept="application/pdf,.pdf" multiple={mode === 'merge'} onChange={event => { setFiles(Array.from(event.currentTarget.files || [])); setMessage(''); setError(''); }} /></label>
        {mode === 'split' && <label className="pdf-range-field">شماره صفحات یا بازه‌ها (مثلاً ۱-۳،۵)<input value={pageRange} onChange={event => setPageRange(event.target.value)} placeholder="1-3,5" dir="ltr"/></label>}
        <p className="pdf-help">{mode === 'merge' ? 'چند فایل را انتخاب کنید تا صفحات آن‌ها به ترتیب در یک PDF قرار بگیرند.' : mode === 'split' ? 'صفحات دلخواه را با شماره یا بازه مشخص کنید؛ شماره‌گذاری از ۱ شروع می‌شود.' : mode === 'rotate' ? 'تمام صفحات فایل انتخابی ۹۰ درجه ساعت‌گرد چرخانده می‌شوند.' : 'ساختار PDF با ذخیره‌سازی فشرده‌تر بازنویسی می‌شود؛ فشرده‌سازی تصویریِ بدون افت یا OCR انجام نمی‌شود.'}</p>
        <button className="primary-btn" disabled={busy || !files.length} onClick={() => void processPdf()}>{busy ? 'در حال پردازش…' : 'اجرای عملیات و دریافت PDF'} <Download size={16}/></button>
        {message && <p className="utility-success"><CheckCircle2 size={16}/>{message}</p>}
        {error && <p className="utility-error"><AlertCircle size={16}/>{error}</p>}
        {previewUrl && <div className="pdf-preview"><div className="pdf-preview-head"><b>پیش‌نمایش خروجی</b><button className="outline-btn" onClick={() => previewFrame.current?.contentWindow?.print()}><Printer size={15}/> چاپ PDF</button></div><iframe ref={previewFrame} src={previewUrl} title="پیش‌نمایش فایل PDF"/></div>}
      </div>
    </section>
    <p className="utility-footnote">فایل‌ها در مرورگر پردازش می‌شوند و برای انجام عملیات PDF به سرور ارسال نمی‌شوند. برای اسکن با دستگاه، برنامه اسکن سیستم‌عامل باز می‌شود؛ برای اسکن سریع نیز می‌توانید از دوربین استفاده کنید.</p>
  </div>;
}
