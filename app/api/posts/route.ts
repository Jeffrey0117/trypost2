import { NextRequest, NextResponse } from 'next/server';
import { getDb, initDB, logAudit } from '@/lib/db';
import { requireAuth, requireSameOrigin } from '@/lib/auth';
import { createManualDraftPost } from '@/lib/schedule-content';
import { publishStoredPost, type PublishStoredPostResult } from '@/lib/publish';
import { saveToken } from '@/lib/threads-api';

interface StoredPostRow {
  id: number;
  pillar: string;
  post_type: string;
  content: string | null;
  replies: string | null;
  status: string;
  threads_url: string | null;
  created_at: number;
  posted_at: number | null;
  quality_status: string | null;
  quality_reasons: string | null;
  retry_count: number;
}

export async function GET(req: NextRequest) {
  const session = requireAuth(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });

  initDB();
  const db = getDb();
  const url = new URL(req.url);
  const action = url.searchParams.get('action');

  if (action === 'generate') return NextResponse.json({ error: '建立草稿要用 POST' }, { status: 405 });

  const posts = db.prepare(`
    SELECT id, pillar, post_type, content, replies, status, threads_url, created_at, posted_at, quality_status, quality_reasons, retry_count
    FROM posts ORDER BY created_at DESC LIMIT(50)
  `).all() as unknown as StoredPostRow[];
  return NextResponse.json({
    posts: posts.map(post => ({
      id: post.id,
      pillar: post.pillar,
      post_type: post.post_type,
      content: post.content,
      replies: post.replies ? JSON.parse(post.replies) : [],
      status: post.status,
      threads_url: post.threads_url,
      created_at: post.created_at,
      posted_at: post.posted_at,
      quality_status: post.quality_status,
      quality_reasons: post.quality_reasons,
      retry_count: post.retry_count,
    })),
  });
}

export async function POST(req: NextRequest) {
  const session = requireAuth(req);
  if (!session) return NextResponse.json({ error: '請先登入' }, { status: 401 });
  if (!requireSameOrigin(req)) return NextResponse.json({ error: '請求格式不對' }, { status: 403 });

  initDB();
  const db = getDb();
  const body = await req.json();
  const action = body.action;
  const postId = Number(body.postId);

  if (action === 'generate') {
    try {
      const created = await createManualDraftPost(body.pillar || 'github', (body.postType || 'education') as 'education' | 'promotion');
      if ('error' in created) return NextResponse.json({ error: created.error }, { status: 422 });
      const post = db.prepare('SELECT pillar, post_type, content, replies, source_urls, quality_status, quality_reasons FROM posts WHERE id = ?').get(created.postId) as { pillar: string; post_type: string; content: string; replies: string | null; source_urls: string | null; quality_status: string | null; quality_reasons: string | null } | undefined;
      if (!post) return NextResponse.json({ error: '找不到剛建立的草稿' }, { status: 500 });
      logAudit('content_generated', `pillar=${post.pillar} quality=${post.quality_status}`);
      return NextResponse.json({
        content: { pillar: post.pillar, postType: post.post_type, text: post.content, replies: JSON.parse(post.replies || '[]'), sourceUrls: JSON.parse(post.source_urls || '[]') },
        quality: { passed: post.quality_status === 'passed', reasons: JSON.parse(post.quality_reasons || '[]') },
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Gagal membuat draft';
      logAudit('generate_error', message);
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  if ((action === 'approve' || action === 'retry') && Number.isInteger(postId) && postId > 0) {
    return publishResponse(await publishStoredPost(postId, action === 'approve' ? ['draft'] : ['failed']));
  }

  if (action === 'save_token') {
    await saveToken('threads', body.token, body.expiresAt);
    db.prepare("INSERT INTO settings (key, value) VALUES ('threads_username', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(body.username);
    logAudit('token_saved', 'threads');
    return NextResponse.json({ success: true });
  }

  if (action === 'delete' && Number.isInteger(postId) && postId > 0) {
    const result = db.prepare("DELETE FROM posts WHERE id = ? AND status <> 'publishing'").run(postId);
    if (result.changes === 0) return NextResponse.json({ error: '找不到這篇，或正在發送中不能刪' }, { status: 409 });
    logAudit('post_deleted', `post ${postId}`);
    return NextResponse.json({ success: true });
  }

  if (action === 'bulk_approve') {
    const rawPostIds: unknown[] = Array.isArray(body.postIds) ? body.postIds : [];
    const ids = [...new Set(rawPostIds
      .map(value => Number(value))
      .filter((id): id is number => Number.isInteger(id) && id > 0))];
    const results = [];
    for (const id of ids) results.push({ id, ...(await publishStoredPost(id, ['draft'])) });
    return NextResponse.json({ results });
  }

  return NextResponse.json({ error: '不認得這個動作' }, { status: 400 });
}

function publishResponse(result: PublishStoredPostResult) {
  if (result.kind === 'disabled') {
    return NextResponse.json({ error: '急停中，不能發文。' }, { status: 423 });
  }
  if (result.kind === 'posted') {
    return NextResponse.json({ success: true, id: result.id, url: result.url, verified: result.verified });
  }
  if (result.kind === 'already_posted') {
    return NextResponse.json({ error: '這篇已經發到 Threads 了', url: result.url }, { status: 409 });
  }
  if (result.kind === 'publishing') {
    return NextResponse.json({ error: '正在發送，等結果出來，不要重發。' }, { status: 409 });
  }
  if (result.kind === 'failed') {
    return NextResponse.json({ error: result.retryable ? result.error : '不確定有沒有發出，先不要重發。' }, { status: 500 });
  }
  if (result.kind === 'not_publishable') {
    return NextResponse.json({ error: `這個狀態不能發送：${result.status}` }, { status: 409 });
  }
  return NextResponse.json({ error: '找不到這篇' }, { status: 404 });
}
