import type { FolderNode } from '../local/localLibrary';

export type FolderDoor = `folder:${string}`;
export const isFolderDoor = (s:unknown):s is FolderDoor =>
  typeof s==='string' && /^folder:[a-f0-9]{32}$/.test(s);
export type FolderIndex = ReadonlyMap<FolderDoor,FolderNode>;
type Lookup = (paths:string[])=>Promise<string[]>;

// Keys are assigned by storage, never derived from a path or a song title.
// If storage supplies an ambiguous key, neither of the folders can be opened by it.
export async function indexFolders(root:FolderNode, lookup:Lookup):Promise<FolderIndex>{
  const nodes:FolderNode[]=[];
  const visit=(node:FolderNode)=>{
    for(const folder of node.folders){
      nodes.push(folder);
      visit(folder);
    }
  };
  visit(root);
  const index=new Map<FolderDoor,FolderNode>();
  const seen=new Set<FolderDoor>();
  for(let start=0;start<nodes.length;start+=128){
    const batch=nodes.slice(start,start+128);
    const keys=await lookup(batch.map(n=>n.path));
    if(keys.length!==batch.length)throw Error('Incomplete folder lookup');
    keys.forEach((key,i)=>{
      const id='folder:'+key;
      if(!isFolderDoor(id))return;
      if(seen.has(id))index.delete(id);
      else {seen.add(id);index.set(id,batch[i]);}
    });
  }
  return index;
}

export async function verifyFolder(index:FolderIndex,id:FolderDoor,lookup:Lookup){
  const folder=index.get(id);
  if(!folder)return null;
  const keys=await lookup([folder.path]);
  return keys.length===1 && 'folder:'+keys[0]===id ? folder : null;
}
