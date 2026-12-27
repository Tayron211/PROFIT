// Reproductor unificado de miniaturas 3D de la misma fuente (OpenGym3D)
// Todos los ejercicios (gimnasio, casa, cardio y recuperación) comparten el mismo modelo 3D anatómico.

window.ProfitSequence = (function () {
  function stopAll() {}

  function machineThumbAttr(ex) {
    if (!ex || !ex.model3d || !ex.model3d.startsWith('machine:')) return '';
    return `data-machine-thumb="${ex.model3d.slice(8)}"`;
  }

  function glbThumbAttr(ex) {
    if (!ex || !ex.model3d || !window.ProfitGlbThumbs) return '';
    return window.ProfitGlbThumbs.needsCleanThumb(ex.model3d) ? `data-glb-thumb="${ex.model3d}"` : '';
  }

  function renderCard(ex) {
    const mId = ex.model3d && ex.model3d.startsWith('machine:') ? ex.model3d.slice(8) : '';
    const useGlb = ex.model3d && window.ProfitGlbThumbs && window.ProfitGlbThumbs.needsCleanThumb(ex.model3d);
    const cached = mId && window.ProfitMachineThumbs
      ? window.ProfitMachineThumbs.get(mId)
      : useGlb
        ? window.ProfitGlbThumbs.get(ex.model3d)
        : '';
    const rawThumb = ex.frames?.[0] || '';
    const cleanThumb = rawThumb && rawThumb.startsWith('assets/3d/') && !rawThumb.includes('?') ? `${rawThumb}?v=2` : rawThumb;
    const thumb = cached || ((mId || useGlb) ? 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' : cleanThumb);
    const tag = ex.machine ? 'Máquina' : ex.home ? 'Sin máquinas' : 'Gimnasio';
    return `
      <div class="exercise-seq-frame exercise-3d-thumb">
        <img src="${thumb}" ${machineThumbAttr(ex)} ${glbThumbAttr(ex)} alt="${ex.name}" class="seq-img seq-a active" loading="lazy" />
        <div class="seq-env-pill">${tag}</div>
      </div>
    `;
  }

  function startAll() {
    if (window.ProfitMachineThumbs) window.ProfitMachineThumbs.hydrate();
    if (window.ProfitGlbThumbs) window.ProfitGlbThumbs.hydrate();
  }

  return { renderCard, startAll, stopAll };
})();
