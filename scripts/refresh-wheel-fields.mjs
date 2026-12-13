#!/usr/bin/env node
// 仅从 PyPI wheel 重新提取图案字段（is_per_world / args / names），保留已有 desc/category
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinyin } from 'pinyin-pro';
import {
  PYPI_SKIP_PACKAGES,
  USER_AGENT,
  fetchLatestPatternRelease,
} from '../src/lib/hexdocData.js';
import { enrichPattern, PATTERN_SCHEMA_VERSION } from '../src/lib/patternEnrich.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'public', 'pattern-data');
const fetchOpts = () => ({ headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(45_000) });

const old = JSON.parse(readFileSync(join(DIR, 'patterns.json'), 'utf8'));
const byReg = new Map(old.map((p) => [(p.ns ? `${p.ns}:${p.id}` : p.id), p]));
const packages = JSON.parse(readFileSync(join(DIR, 'packages.json'), 'utf8'))
  .map((r) => r.pkg)
  .filter((pkg) => pkg && !PYPI_SKIP_PACKAGES.has(pkg) && !String(pkg).includes('error'));

const fresh = [];
for (const pkg of packages) {
  process.stdout.write(`… ${pkg}\n`);
  try {
    const { patterns } = await fetchLatestPatternRelease(pkg, async (url) => {
      const res = await fetch(url, fetchOpts());
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    });
    for (const p of patterns) {
      const reg = p.ns ? `${p.ns}:${p.id}` : p.id;
      const prev = byReg.get(reg);
      if (prev?.desc) p.desc = prev.desc;
      if (prev?.category) p.category = prev.category;
      fresh.push(enrichPattern(p, { pinyinFn: pinyin }));
    }
  } catch (e) {
    console.warn(`  skip ${pkg}: ${e.message}`);
    fresh.push(...old.filter((p) => p.pkg === pkg));
  }
}

fresh.sort((a, b) => a.pkg.localeCompare(b.pkg) || a.id.localeCompare(b.id));
writeFileSync(join(DIR, 'patterns.json'), JSON.stringify(fresh));
const meta = JSON.parse(readFileSync(join(DIR, 'meta.json'), 'utf8'));
meta.schemaVersion = PATTERN_SCHEMA_VERSION;
meta.total = fresh.length;
meta.updatedAt = new Date().toISOString();
writeFileSync(join(DIR, 'meta.json'), JSON.stringify(meta, null, 2));
console.log(`[refresh-wheel-fields] ${fresh.length} patterns, per_world=${fresh.filter((p) => p.is_per_world).length}`);