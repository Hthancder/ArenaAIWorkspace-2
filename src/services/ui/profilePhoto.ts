import { launchImageLibraryAsync } from 'expo-image-picker';
import { Platform } from 'react-native';

// The only disposable files are picker/manipulator cache copies created by
// this call. Never delete a library asset, an arbitrary file: URI, or a directory.
export async function discardCopy(uri?: string) {
  if (!uri) return;
  if (Platform.OS === 'web') {
    if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
    return;
  }
  try {
    const { File, Directory, Paths } = await import('expo-file-system');
    const file = new File(uri);
    if (['ImagePicker', 'ImageManipulator'].some(folder =>
      file.parentDirectory.uri === new Directory(Paths.cache, folder).uri) && file.exists) file.delete();
  } catch { /* Managed caches can already have been purged. */ }
}

export async function choosePortrait() {
  const result = await launchImageLibraryAsync({
    mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1],
    quality: 1, exif: false, shouldDownloadFromNetwork: false,
  });
  const asset = result.assets?.[0];
  if (!asset) return;
  try {
    const { width, height } = asset;
    const side = Math.floor(Math.min(width, height));
    if (!side || side < 1 || width * height > 64_000_000 || (asset.fileSize ?? 0) > 40_000_000 ||
      (Platform.OS === 'web' && !/^image\/(png|jpeg|webp|gif|avif)$/i.test(asset.mimeType ?? ''))) {
      throw Error('Unsupported photo');
    }
    // Always re-render to pixels, even if the input was already small and
    // square. A direct copy would retain the source file's EXIF/GPS fields.
    const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
    const ctx = ImageManipulator.manipulate(asset.uri);
    try {
      ctx.crop({ originX: Math.floor((width-side)/2), originY: Math.floor((height-side)/2), width:side, height:side });
      if (side > 512) ctx.resize({ width: 512, height: 512 });
      const image = await ctx.renderAsync();
      try {
        const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: .88, base64: true });
        await discardCopy(saved.uri);
        if (!saved.base64 || !saved.width || saved.width !== saved.height || saved.width > 512) throw Error('Invalid photo');
        return 'data:image/jpeg;base64,' + saved.base64;
      } finally {
        if (Platform.OS === 'web') await discardCopy((image as {uri?:string}).uri);
        image.release?.();
      }
    } finally { ctx.release?.(); }
  } finally { await discardCopy(asset.uri); }
}
