import { cp, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
const source = resolve('../shared-ui/dist');
const target = resolve('app/src/main/assets/web');
await mkdir(target, { recursive: true });
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true });
console.log(`رابط مشترک به دارایی‌های اندروید کپی شد: ${target}`);
