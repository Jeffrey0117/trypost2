// 研究素材的種類 (pure, shared by the server and the 素材庫 page).
import type { MaterialKind } from './schema';

export const MATERIAL_KINDS: Record<MaterialKind, string> = {
  github: 'GitHub 專案', package: '套件', doc: '官方文件', knowledge: '技術知識點', person: '國外工程師', video: 'YouTube 影片',
  book: '書籍', case: '商業案例', interview: '創業者訪談', revenue: '網站營收資料', tool: '免費工具', experience: '個人真實經歷', product: '自己做過的產品',
};
/** Kinds that are the owner's own life: only these may be told as "I did / I felt". */
export const OWN_KINDS: MaterialKind[] = ['experience', 'product'];
