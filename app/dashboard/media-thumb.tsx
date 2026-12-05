// An uploaded image or video, shown the same way everywhere (composer, preview, post list).
export const isVideo = (name: string) => name.endsWith('.mp4');

export function MediaThumb({ name, controls = false }: { name: string; controls?: boolean }) {
  const src = `/api/media/${name}`;
  if (isVideo(name)) {
    // #t=0.1 makes browsers paint the first frame as the poster.
    return <video src={`${src}#t=0.1`} muted playsInline preload="metadata" controls={controls} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" />;
}
