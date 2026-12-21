import {Platform} from 'react-native';
import {launchImageLibraryAsync} from 'expo-image-picker';
import {discardCopy} from '../ui/profilePhoto';
import type {JournalPhoto} from './journalAssets';
import {cleanJpeg,JPEG_MAX,jpegUri} from './journalJpeg';

function size(width:number,height:number,edge:number){
  if(!(width>0&&height>0)||width*height>64_000_000)throw Error('photo_pixels');
  const ratio=Math.min(1,edge/Math.max(width,height));
  return {width:Math.max(1,Math.round(width*ratio)),height:Math.max(1,Math.round(height*ratio))};
}

async function draw(uri:string,edge:number,quality:number) {
  if(Platform.OS==='web'){
    // Let the browser resolve EXIF orientation before sizing. Only redrawn pixels leave this canvas.
    const image=new Image();
    image.src=uri;
    await image.decode();
    const canvas=document.createElement('canvas');
    const dims=size(image.naturalWidth,image.naturalHeight,edge);
    canvas.width=dims.width;canvas.height=dims.height;
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('photo_canvas');
    ctx.drawImage(image,0,0,dims.width,dims.height);
    const url=canvas.toDataURL('image/jpeg',quality);
    canvas.width=canvas.height=0;
    if(!url.startsWith('data:image/jpeg;base64,'))throw Error('photo_encoding');
    return url.slice(url.indexOf(',')+1);
  }
  const {ImageManipulator,SaveFormat}=await import('expo-image-manipulator');
  // The iOS manipulator normalises orientation when loading. Read its actual upright
  // dimensions, not possibly unrotated dimensions from an imported HEIC.
  const source=ImageManipulator.manipulate(uri);
  try{
    const upright=await source.renderAsync();
    try{
      const target=ImageManipulator.manipulate(upright);
      try{
        target.resize(size(upright.width,upright.height,edge));
        const result=await target.renderAsync();
        try{
          const saved=await result.saveAsync({format:SaveFormat.JPEG,compress:quality,base64:true});
          await discardCopy(saved.uri);
          if(!saved.base64)throw Error('photo_empty');
          return saved.base64;
        }finally{result.release?.();}
      }finally{target.release?.();}
    }finally{upright.release?.();}
  }finally{source.release?.();}
}

export async function journalPicture(input:string):Promise<JournalPhoto>{
  const {jpeg}=cleanJpeg(input);
  // Thumbnails are produced from the exact durable bytes, never from a sidecar
  // supplied by an imported file. This decode also catches damaged JPEG scans.
  const thumb=cleanJpeg(await draw(jpegUri(jpeg),256,.78),256).jpeg;
  return {jpeg,thumb};
}

export async function chooseJournalPicture(){
  const result=await launchImageLibraryAsync({mediaTypes:['images'],allowsEditing:false,exif:false,
    shouldDownloadFromNetwork:false,quality:1,allowsMultipleSelection:false});
  const image=result.assets?.[0];
  if(!image)return;
  try{
    if((image.fileSize??0)>40_000_000||
      (Platform.OS==='web'?!image.uri.startsWith('blob:')||!/^image\/(png|jpeg|webp|gif|avif)$/i.test(image.mimeType??''):
        !/^file:\/\//.test(image.uri)))throw Error('photo_source');
    size(image.width,image.height,2048);
    let pixels=await draw(image.uri,2048,.87);
    if(pixels.length>JPEG_MAX*4/3)pixels=await draw(image.uri,1600,.76);
    return await journalPicture(pixels);
  }finally{await discardCopy(image.uri);}
}
