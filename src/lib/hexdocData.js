// hexdoc 图案数据提取（浏览器 / Node 通用：PyPI 元数据 + wheel 解压 + 图案/语言合并）
// 与 scripts/fetch-hexdoc-patterns.mjs 共用同一套解析逻辑。
import { parseZip } from './zipReader.js';
import { parseJsonLoose } from './jsonLoose.js';

export const PYPI_JSON_URL = (pkg) => `https://pypi.org/pypi/${pkg}/json`;
export const USER_AGENT = 'hexcasting-cn-fetch/1.0';

/** HexBug-data 未收录、但已发布到 PyPI 的 hexdoc 包 */
export const EXTRA_PACKAGES = [
    'hexdoc-miehex-revolution',
    'hexdoc-abadoned-greatwork',
    'hexdoc-almightly-staff',
    'hexdoc-miehex',
];

/**
 * 未发布到 PyPI、但上游 HexBug/data/pyproject.toml 固定了 commit SHA 的直链 wheel。
 * 构建脚本可直接拉取；浏览器端若受 CORS 限制会自动回退至站内静态数据。
 */
export const DIRECT_WHEEL_URLS = {
    'hexdoc-complexhex': 'https://github.com/kineticneticat/ComplexHex/raw/51cf2bbac7183cd6b4be360f205bd20d99d56952/docs/v/latest/0.1.x/dist/hexdoc_complexhex-0.1.6.1.0.dev0-py3-none-any.whl',
    'hexdoc-efhexs': 'https://github.com/miyucomics/efhexs/raw/4c3503aac60e7c0ab4b21b1aafddbb00a0ccfcb4/docs/v/latest/main/dist/hexdoc_efhexs-1.0.0.1.0.0-py3-none-any.whl',
    'hexdoc-ephemera': 'https://github.com/beholderface/Ephemera/raw/74e80eddd991059785eede8435981716480b69ae/docs/v/latest/1.20.1/dist/hexdoc_ephemera-0.3.0.1.0.dev0-py3-none-any.whl',
    'hexdoc-hextended': 'https://github.com/abilliontrillionstars/hextended-staves/raw/0e6e0a61b7f4d3e79761b216cfebc1141e19b30b/docs/v/latest/main/dist/hexdoc_hextended-2.0.1.1.0.dev0-py3-none-any.whl',
    'hexdoc-hexxyskies': 'https://github.com/TechTastic/HexxySkies/raw/8ff07da666f74a334264c449a42e4e237cc3da7a/docs/v/latest/master/dist/hexdoc_hexxyskies-2.0.2.2.0.dev0-py3-none-any.whl',
    'hexdoc-overevaluate': 'https://github.com/miyucomics/overevaluate/raw/6c92a93c51fd966cf3709468f0a126c746ae85ba/docs/v/latest/main/dist/hexdoc_overevaluate-1.0.0.1.0.0-py3-none-any.whl',
    'hexdoc-scryglass': 'https://github.com/miyucomics/scryglass/raw/2b414d0ba9e9c0770c8b13bb01a67398630a4690/docs/v/latest/main/dist/hexdoc_scryglass-1.0.0.1.0.0-py3-none-any.whl',
};

/** 保留导出以兼容旧脚本；7 个非 PyPI 模组已改由 DIRECT_WHEEL_URLS 拉取 */
export const PYPI_SKIP_PACKAGES = new Set();

export async function fetchPyPIJson(pkg) {
    const opts = {
        cache: 'no-store',
        signal: AbortSignal.timeout(45_000),
    };
    // 浏览器禁止自定义 User-Agent；仅 Node/构建脚本发送
    if (typeof window === 'undefined') {
        opts.headers = { 'User-Agent': USER_AGENT };
    }
    const res = await fetch(PYPI_JSON_URL(pkg), opts);
    if (!res.ok) throw new Error(`HTTP ${res.status} ${pkg}`);
    return res.json();
}

/** HexBug-data 的 requires_dist 里所有 hexdoc-* 依赖名 */
export async function getHexBugDependencies() {
    const info = await fetchPyPIJson('HexBug-data');
    const requires = info.info?.requires_dist || [];
    return requires
        .map((r) => r.match(/^\s*([A-Za-z0-9._-]+)/)?.[1]?.toLowerCase())
        .filter((n) => n && n.startsWith('hexdoc-'));
}

/** 构建与页面刷新共用：HexBug-data 依赖 + 额外包 + 直链包，去重 */
export async function getPatternPackages() {
    const deps = await getHexBugDependencies();
    const merged = [...new Set([...deps, ...EXTRA_PACKAGES, ...Object.keys(DIRECT_WHEEL_URLS)])];
    return merged.filter((pkg) => !PYPI_SKIP_PACKAGES.has(pkg));
}

function versionFromWheelUrl(url) {
    const m = String(url).match(/-([0-9][^/-]*)-py\d/i);
    return m ? m[1] : 'direct';
}

/** 取包在 PyPI 上的最新版本 wheel（不走缓存） */
export async function getLatestWheel(pkg) {
    if (DIRECT_WHEEL_URLS[pkg]) {
        const url = DIRECT_WHEEL_URLS[pkg];
        return { url, version: versionFromWheelUrl(url) };
    }
    const info = await fetchPyPIJson(pkg);
    const version = info.info?.version ?? 'unknown';
    const files = (info.urls?.length ? info.urls : info.releases?.[version]) || [];
    const wheels = files.filter((f) => f.packagetype === 'bdist_wheel' && !f.yanked);
    wheels.sort((a, b) => {
        const prefer = (f) => (String(f.filename || '').includes('py3-none-any') ? 1 : 0);
        if (prefer(a) !== prefer(b)) return prefer(b) - prefer(a);
        return String(b.upload_time_iso_8601 || '').localeCompare(String(a.upload_time_iso_8601 || ''));
    });
    const wheel = wheels[0];
    if (!wheel) throw new Error(`no wheel for ${pkg} ${version}`);
    return { url: wheel.url, version };
}

function pickWheelFile(files) {
    const wheels = (files || []).filter((f) => f.packagetype === 'bdist_wheel' && !f.yanked);
    wheels.sort((a, b) => {
        const prefer = (f) => (String(f.filename || '').includes('py3-none-any') ? 1 : 0);
        if (prefer(a) !== prefer(b)) return prefer(b) - prefer(a);
        return String(b.upload_time_iso_8601 || '').localeCompare(String(a.upload_time_iso_8601 || ''));
    });
    return wheels[0] ?? null;
}

/** 各版本 wheel，按上传时间从新到旧 */
export function listWheelReleases(info) {
    const rows = [];
    for (const [version, files] of Object.entries(info.releases || {})) {
        const wheel = pickWheelFile(files);
        if (!wheel?.url) continue;
        rows.push({ version, url: wheel.url, uploaded: wheel.upload_time_iso_8601 || wheel.upload_time || '' });
    }
    rows.sort((a, b) => String(b.uploaded).localeCompare(String(a.uploaded)));
    return rows;
}

/**
 * 从最新发布的 wheel 提取图案。
 * 优先走 DIRECT_WHEEL_URLS（如上游 HexBug 固定的 7 个直链模组）；
 * 否则查 PyPI，若最新 wheel 没打进 patterns.hexdoc.json，则往更早的发布找。
 * @param {string} pkg
 * @param {(url: string) => Promise<ArrayBuffer|Uint8Array>} fetchBytes
 */
export async function fetchLatestPatternRelease(pkg, fetchBytes) {
    if (DIRECT_WHEEL_URLS[pkg]) {
        const url = DIRECT_WHEEL_URLS[pkg];
        const bytes = await fetchBytes(url);
        const extracted = extractPatternsFromWheel(bytes, pkg);
        return { ...extracted, version: versionFromWheelUrl(url), skipped: [] };
    }
    const info = await fetchPyPIJson(pkg);
    const releases = listWheelReleases(info);
    if (!releases.length) throw new Error(`no wheel for ${pkg} ${info.info?.version ?? 'unknown'}`);
    const skipped = [];
    let lastError = null;
    for (const rel of releases) {
        const bytes = await fetchBytes(rel.url);
        try {
            const extracted = extractPatternsFromWheel(bytes, pkg);
            return { ...extracted, version: rel.version, skipped };
        } catch (e) {
            lastError = e;
            if (!String(e.message).includes('patterns.hexdoc.json')) throw e;
            skipped.push(rel.version);
        }
    }
    throw lastError ?? new Error(`${pkg}: 已发布版本都没有图案表`);
}

/**
 * 从 wheel 中查找 patterns.hexdoc.json。
 * 优先匹配 hexdoc_<modpostfix>/ 前缀下的（wheel 里可能打包了其它 mod 的数据文件）。
 */
export function findPatternsEntry(zip, modpostfix) {
    const prefix = `hexdoc_${modpostfix}/`;
    let fallback = null;
    for (const name of zip.keys()) {
        if (!name.endsWith('.patterns.hexdoc.json')) continue;
        if (name.startsWith(prefix)) return name;
        if (!fallback) fallback = name;
    }
    return fallback;
}

/** 收集 assets/<modid>/lang/<lang>.json|json5 → { lang: 表 }；flatten 副本仅在无原始文件时补缺 */
export function loadLangFiles(zip) {
    const langs = {};
    const flatten = {};
    for (const [name, data] of zip) {
        const m = name.match(/assets\/([^/]+)\/lang\/([^/]+)\.json5?$/);
        if (!m) continue;
        const [, , tail] = m;
        const base = tail.replace(/\.json5?$/, '');
        let lang = base;
        if (base.endsWith('.flatten')) lang = base.slice(0, -'.flatten'.length);
        if (!lang) continue;
        let table;
        try {
            table = parseJsonLoose(new TextDecoder().decode(data));
        } catch {
            continue;
        }
        if (table && typeof table === 'object' && !Array.isArray(table)) {
            if (base.includes('.flatten')) flatten[lang] = Object.assign(flatten[lang] || {}, table);
            else langs[lang] = Object.assign(langs[lang] || {}, table);
        }
    }
    for (const [lang, table] of Object.entries(flatten)) {
        if (!langs[lang]) langs[lang] = table;
        else {
            const base = langs[lang];
            for (const [k, v] of Object.entries(table)) if (!(k in base)) base[k] = v;
        }
    }
    return langs;
}

/** 查一个 pattern 在 lang 表里的名称（键为 hexcasting.action.<rawId>，rawId 带命名空间前缀） */
export function resolveName(pattern, langs) {
    const names = {};
    const keys = [];
    if (pattern.rawId) {
        keys.push(`hexcasting.action.${pattern.rawId}`);
        keys.push(`hexcasting.action.book.${pattern.rawId}`);
    }
    keys.push(`hexcasting.action.${pattern.id}`);
    keys.push(`hexcasting.action.book.${pattern.id}`);
    if (typeof pattern.display_name === 'string') keys.push(pattern.display_name);
    for (const [lang, table] of Object.entries(langs)) {
        for (const key of keys) {
            if (Object.prototype.hasOwnProperty.call(table, key)) {
                const v = table[key];
                if (typeof v === 'string' && v) { names[lang] = v; break; }
            }
        }
    }
    return names;
}

/**
 * 从 wheel 二进制提取图案（标准化为 {id, modid, pkg, startDir, angles, names}）。
 * @param {ArrayBuffer|Uint8Array} bytes
 * @param {string} pkg 包名（hexdoc-xxx）
 */
export function extractPatternsFromWheel(bytes, pkg) {
    const postfix = pkg.slice('hexdoc-'.length);
    const modpostfix = postfix.replace(/-/g, '_');
    const zip = parseZip(bytes);
    const patternsEntry = findPatternsEntry(zip, modpostfix);
    if (!patternsEntry) throw new Error(`patterns.hexdoc.json not found in ${pkg}`);
    const patternsData = JSON.parse(new TextDecoder().decode(zip.get(patternsEntry)));
    const patterns = patternsData.patterns || [];
    const langs = loadLangFiles(zip);
    return {
        patterns: patterns
            .map((p) => {
                const rawId = String(p.id ?? '');
                const nsMatch = rawId.match(/^([a-z0-9_]+):/);
                const ns = nsMatch ? nsMatch[1] : null;
                const id = rawId.replace(/^[a-z0-9_]+:/i, '');
                const row = {
                    id,
                    ns,
                    modid: modpostfix,
                    pkg,
                    startDir: toStartDir(p),
                    angles: toAngles(p),
                    names: resolveName({ id, rawId, display_name: p.display_name }, langs),
                    is_per_world: Boolean(p.is_per_world),
                };
                if (p.args != null) row.args = p.args;
                return row;
            })
            .filter((p) => p.id),
        langs: Object.keys(langs).sort(),
        modid: modpostfix,
    };
}

// hexdoc 数据两代格式兼容：新版 startdir(NORTH_EAST)+signature(qaq) / 旧版 start_dir+angles
const DIR_INDEX = { NORTH_EAST: 0, EAST: 1, SOUTH_EAST: 2, SOUTH_WEST: 3, WEST: 4, NORTH_WEST: 5 };
const CHAR_INDEX = { w: 0, e: 1, d: 2, s: 3, a: 4, q: 5 };

function toStartDir(p) {
    if (typeof p.startdir === 'string') return DIR_INDEX[p.startdir.toUpperCase()] ?? 0;
    const v = p.start_dir ?? p.startDir ?? 0;
    return typeof v === 'number' ? ((v % 6) + 6) % 6 : 0;
}

function toAngles(p) {
    if (Array.isArray(p.angles)) return p.angles.map((a) => ((Number(a) % 6) + 6) % 6);
    if (typeof p.signature === 'string') {
        return [...p.signature].map((c) => CHAR_INDEX[c.toLowerCase()]).filter((v) => v !== undefined);
    }
    return [];
}
