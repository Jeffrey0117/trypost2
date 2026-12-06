// Uploads one image or video to /api/media (shared by the composer and 也發到 IG).
/** fetch() cannot report upload progress; XHR can. Resolves with the JSON body either way. */
export function uploadWithProgress(file: File, onProgress: (pct: number) => void): Promise<{ ok: boolean; data: { name?: string; error?: string } }> {
  return new Promise(resolve => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/media');
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100))); };
    xhr.upload.onload = () => onProgress(100);
    xhr.onload = () => {
      let data: { name?: string; error?: string } = {};
      try { data = JSON.parse(xhr.responseText); } catch { data = { error: xhr.status === 413 ? '檔案太大' : '上傳失敗' }; }
      resolve({ ok: xhr.status >= 200 && xhr.status < 300, data });
    };
    xhr.onerror = () => resolve({ ok: false, data: { error: '網路斷了，再傳一次' } });
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}
