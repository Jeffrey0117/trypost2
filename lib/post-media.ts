import { isVideoName } from './video';

// What a post's media list means. A post is images, or one video — optionally with ONE image next to it,
// which becomes the Reel's cover on IG (Threads has no cover, so it is skipped there).
export type PostKind = 'post' | 'story';

export function splitMedia(media: string[]): { video?: string; cover?: string; images: string[] } {
  const video = media.find(isVideoName);
  const images = media.filter(name => !isVideoName(name));
  return video ? { video, cover: images[0], images: [] } : { images };
}

export function mediaShapeError(media: string[]): string | null {
  const videos = media.filter(isVideoName).length;
  if (videos > 1) return '一篇只能有一支影片';
  if (videos === 1 && media.length > 2) return '影片旁邊只能再放一張圖（當封面）';
  return null;
}
