const fs = require('node:fs');
const path = require('node:path');

const source = path.resolve(__dirname, '../../shared-ui/dist');
const target = path.resolve(__dirname, '../ui');

if (!fs.existsSync(path.join(source, 'index.html'))) {
  throw new Error('رابط مشترک ساخته نشده است؛ ابتدا apps/shared-ui را build کنید.');
}
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.cpSync(source, target, { recursive: true });
console.log('رابط Karsabt در پوشه دسکتاپ کپی شد.');
