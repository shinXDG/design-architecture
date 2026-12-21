// Kiểm tra Dependency Rule: code trong mọi thư mục `core/` dưới src/
// không được import NestJS, pg, express, hay bất cứ file nào nằm ngoài `core/`.
// Chạy: npm run check:core
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const SRC = resolve('src');
const FORBIDDEN = [
  /^@nestjs\//, /^pg$/, /^pg\//, /^express$/, /^typeorm/, /^@prisma\//, /^prisma/,
  // Chặng 2: gửi email, đọc tham số dòng lệnh, message broker cũng là hạ tầng
  /^nodemailer/, /^@sendgrid\//, /^commander$/, /^yargs/, /^kafkajs$/, /^ioredis$/, /^redis$/, /^@aws-sdk\//,
  /^node:child_process$/, /^child_process$/,
];

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const inCore = (p) => p.split(sep).includes('core');
const files = walk(SRC).filter((f) => f.endsWith('.ts') && inCore(relative(SRC, f)));

if (files.length === 0) {
  console.error('✗ Chưa tìm thấy thư mục core/ nào trong src/. Hãy tạo cấu trúc Hexagonal trước.');
  process.exit(1);
}

const importRe = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)|import\(\s*['"]([^'"]+)['"]\s*\)/g;
const errors = [];

for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(importRe)) {
    const spec = m[1] ?? m[2] ?? m[3];
    const where = `${relative(process.cwd(), file)}  →  '${spec}'`;
    if (spec.startsWith('.')) {
      const target = relative(SRC, resolve(dirname(file), spec));
      if (!inCore(target)) errors.push(`${where}  (import file nằm ngoài core/)`);
    } else if (FORBIDDEN.some((re) => re.test(spec))) {
      errors.push(`${where}  (core/ không được phụ thuộc framework hay thư viện hạ tầng)`);
    }
  }
}

if (errors.length) {
  console.error(`✗ Vi phạm Dependency Rule (${errors.length}):\n  ` + errors.join('\n  '));
  process.exit(1);
}
console.log(`✓ ${files.length} file trong core/ không phụ thuộc framework hay adapter.`);
