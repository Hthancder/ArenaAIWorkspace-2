/** Move audio and its sidecar together. Preserve both original files on failure. */
export interface PairedMoveBackend {
  exists(path: string): boolean;
  move(path: string, directory: string, name: string): void;
}
export function moveAudioWithSidecar(
  backend: PairedMoveBackend, source: string, directory: string, name: string, sidecar?: string
) {
  const target = directory ? directory + '/' + name : name;
  const oldDirectory = source.includes('/') ? source.slice(0, source.lastIndexOf('/')) : '';
  const oldName = source.slice(source.lastIndexOf('/') + 1);
  const sideName = sidecar ? name.replace(/\.[^.]+$/, '') + sidecar.slice(sidecar.lastIndexOf('.')) : '';
  const sideTarget = directory ? directory + '/' + sideName : sideName;
  // Never overwrite a song or an unrelated sidecar, even if the cached directory is stale.
  if (target !== source && backend.exists(target)) throw Error('file_exists');
  if (sidecar && sideTarget !== sidecar && backend.exists(sideTarget)) throw Error('lyrics_file_exists');
  backend.move(source, directory, name);
  if (!sidecar || sideTarget === sidecar) return;
  try {
    backend.move(sidecar, directory, sideName);
  } catch (cause) {
    try { backend.move(target, oldDirectory, oldName); }
    catch { throw Error('file_move_recovery_required'); }
    throw Error('lyrics_file_move_failed', {cause});
  }
}
