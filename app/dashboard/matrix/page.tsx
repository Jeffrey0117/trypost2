'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MatrixRow, safeUrl, type PickableAccount, type Row, type RowPatch } from './matrix-row';

// 矩陣: per brand, which platforms have an account yet. IG / Threads / YouTube rows can be linked to the accounts
// already connected in PooPi instead of typed. (Was a standalone HTML sheet kept in one browser.)
interface Brand { id: number; name: string; rows: Row[] }
type View = 'all' | 'todo' | 'open';

const BRAND_KEY = 'matrix-brand';
const isOpen = (r: Row) => r.status === '已開通';
const isTodo = (r: Row) => !['已開通', '略過'].includes(r.status);

async function send(method: 'POST' | 'PATCH', body: object): Promise<{ error?: string; rows?: number }> {
  const res = await fetch('/api/matrix', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return { error: '連不上，等一下再試' };
  const data = await res.json().catch(() => ({}));
  return res.ok ? data : { error: data.error || '沒存成功' };
}

export default function MatrixPage() {
  const [brands, setBrands] = useState<Brand[] | null>(null);
  const [accounts, setAccounts] = useState<PickableAccount[]>([]);
  const [brandId, setBrandId] = useState<number | null>(null);
  const [view, setView] = useState<View>('all');
  const [note, setNote] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/matrix').catch(() => null);
    if (!res?.ok) { setNote('讀不到矩陣，重新整理看看'); return; }
    const data = await res.json();
    const list: Brand[] = [...(data.brands || [])];
    setBrands(list);
    setAccounts([...(data.accounts || [])]);
    setBrandId(prev => {
      const wanted = prev ?? Number(localStorage.getItem(BRAND_KEY));
      return list.some(b => b.id === wanted) ? wanted : list[0]?.id ?? null;
    });
  }, []);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  const pickBrand = (id: number) => { setBrandId(id); localStorage.setItem(BRAND_KEY, String(id)); };

  const saveRow = async (brand: number, name: string, patch: RowPatch) => {
    const result = await send('PATCH', { brandId: brand, name, ...patch });
    if (result.error) { setNote(`${name}：${result.error}`); return; }
    setNote(`已儲存 ${name}`);
    // Linking / unlinking changes what the row shows (account, status): read it back. Typing does not.
    if (patch.accountId !== undefined) { void load(); return; }
    setBrands(prev => prev && prev.map(b => b.id !== brand ? b : { ...b, rows: b.rows.map(r => r.name !== name ? r : { ...r, ...patch }) }));
  };

  const addBrand = async () => {
    const name = prompt('新矩陣名稱？')?.trim();
    if (!name) return;
    const result = await send('POST', { action: 'add_brand', name }) as { error?: string; id?: number };
    if (result.error) { setNote(result.error); return; }
    if (result.id) pickBrand(result.id);
    await load();
  };

  const addPlatform = async () => {
    if (brandId === null) return;
    const name = prompt('平台名稱？')?.trim();
    if (!name) return;
    const link = prompt('官方入口網址？可留空。');
    if (link === null) return;
    if (link.trim() && !safeUrl(link)) { setNote('官方入口網址須以 https:// 或 http:// 開頭。'); return; }
    const result = await send('POST', { action: 'add_platform', brandId, name, link });
    setNote(result.error || `已新增 ${name}`);
    if (!result.error) await load();
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 3_000_000) throw new Error();
      const data: unknown = JSON.parse(await file.text());
      const result = await send('POST', { action: 'import', data });
      setNote(result.error || `舊表已匯入（${result.rows ?? 0} 列）`);
      if (!result.error) await load();
    } catch {
      setNote('這不是可匯入的矩陣備份。');
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  if (brands === null) return <div className="p-6 text-gray-500">{note || '載入中…'}</div>;
  const brand = brands.find(b => b.id === brandId) ?? null;
  const rows = brand?.rows ?? [];
  const shown = rows.filter(r => view === 'all' || (view === 'open' ? isOpen(r) : isTodo(r)));
  const openCount = rows.filter(isOpen).length;
  const todoCount = rows.filter(isTodo).length;

  return (
    <div className="p-6">
      <h1>矩陣</h1>
      <p className="matrix-lead">開官方入口 → 自己申請或沿用 → 回來填帳號。IG、Threads、YouTube 可以直接連 PooPi 已連好的帳號。</p>

      <div className="accounts-bar">
        {brands.length > 0 && (
          <label className="matrix-brand">矩陣
            <select value={brandId ?? ''} onChange={e => pickBrand(Number(e.target.value))}>
              {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}
        <button type="button" className="px-3 py-1.5 text-sm" onClick={() => void addBrand()}>＋ 矩陣</button>
        {brand && <button type="button" className="px-3 py-1.5 text-sm" onClick={() => void addPlatform()}>＋ 平台</button>}
      </div>

      {brand && (
        <div className="accounts-bar">
          <div className="compose-segment" role="group" aria-label="篩選狀態">
            {([['all', '全部'], ['todo', '待開／待測'], ['open', '已開通']] as [View, string][]).map(([v, label]) => (
              <button key={v} type="button" aria-pressed={view === v} className={view === v ? 'is-on' : ''} onClick={() => setView(v)}>{label}</button>
            ))}
          </div>
          <span className="matrix-mini">{openCount} 已開通 · {todoCount} 待開／待測</span>
        </div>
      )}
      <p role="status" className="matrix-note">{note}</p>

      {brand ? (
        <div className="matrix-sheet">
          <table aria-label={`${brand.name} 開帳表`}>
            <thead><tr><th scope="col">平台／入口</th><th scope="col">狀態</th><th scope="col">帳號名稱／網址</th></tr></thead>
            <tbody>
              {shown.map(r => <MatrixRow key={`${brand.id}|${r.name}`} row={r} accounts={accounts} onSave={patch => void saveRow(brand.id, r.name, patch)} />)}
              {shown.length === 0 && <tr><td colSpan={3} className="matrix-empty">這個篩選目前沒有項目。</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <section className="bg-white p-6 text-sm text-gray-500">還沒有矩陣。按「＋ 矩陣」開一個，或從下面匯入舊表。</section>
      )}

      <details className="matrix-import">
        <summary>匯入舊表</summary>
        <p className="matrix-mini">舊的「矩陣開帳表」網頁裡按「匯出 JSON」，再把那個檔案選進來。同名的矩陣和平台會合併，已連好的 PooPi 帳號不會被蓋掉。</p>
        <button type="button" className="px-3 py-1.5 text-sm" onClick={() => fileInput.current?.click()}>選擇 JSON 檔</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={e => void importFile(e.target.files?.[0])} />
      </details>
    </div>
  );
}
