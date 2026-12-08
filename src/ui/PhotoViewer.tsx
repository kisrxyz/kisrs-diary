import { photos } from '../state/diary';
import { viewerPhoto } from '../state/ui';

export function PhotoViewer() {
  const id = viewerPhoto.value;
  const p = id ? photos.value.get(id) : undefined;
  if (!p) return null;
  return (
    <div class="viewer" role="dialog" aria-label="Фото" onClick={() => (viewerPhoto.value = null)}>
      <img src={p.url} width={p.width} height={p.height} alt="" />
    </div>
  );
}
