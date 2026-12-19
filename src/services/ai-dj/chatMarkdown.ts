// A deliberately small, non-HTML Markdown grammar. Works on every prefix of an SSE reply.
export type InlinePart = { text:string; kind:'text'|'bold'|'italic'|'code'|'link'; href?:string };
export type ChatBlock =
  | {kind:'paragraph'|'heading'|'item'|'quote'|'code'|'rule'; text:string; marker?:string; depth?:number}
  | {kind:'table'; text:string; rows:string[][]; align:('left'|'center'|'right')[]};

// Parse only bounded, unambiguous tables. Escaped pipes and single-backtick
// inline code stay intact for chatInline. Unsupported layouts remain legible text.
function cells(line:string):string[]|undefined {
  const s=line.trim();
  if(!s.includes('|'))return;
  const result:string[]=[];
  let start=s.startsWith('|')?1:0, code=false;
  for(let i=start;i<s.length;i++){
    if(s[i]==='\\'){i++;continue;}
    if(s[i]==='`')code=!code;
    if(s[i]!=='|'||code)continue;
    result.push(s.slice(start,i).trim());
    if(result.length>6)return;
    start=i+1;
  }
  if(start<s.length)result.push(s.slice(start).trim());
  if(!code&&result.length>=2&&result.length<=6)return result;
}
function tableAt(lines:string[],i:number):ChatBlock|undefined {
  const rule=lines[i+1];
  if(!rule?.includes('|')||!/^\s*\|?\s*:?-/.test(rule))return;
  const divider=cells(rule), header=cells(lines[i]);
  if(!divider||!header||header.length!==divider.length||header.some(c=>!c||c.length>96)
    ||divider.some(c=>!/^:?-{3,}:?$/.test(c)))return;
  const rows=[header];
  for(let j=i+2;j<lines.length&&rows.length<=41;j++){
    const row=cells(lines[j]);
    if(!row||row.length!==header.length)break;
    rows.push(row);
  }
  if(rows.length<2||rows.length>41)return;
  return {kind:'table',text:lines.slice(i,i+rows.length+1).join('\n'),rows,
    align:divider.map(c=>!c.endsWith(':')?'left':c.startsWith(':')?'center':'right')};
}

export function safeChatLink(raw:string):string|undefined {
  if(!/^https?:\/\//i.test(raw) || /[\s\\\u0000-\u001f\u007f]/.test(raw)) return;
  try { const u=new URL(raw); if(u.hostname && !u.username && !u.password) return u.href; } catch { /* literal, not a link */ }
}
export function chatBlocks(source:string):ChatBlock[] {
  const out:ChatBlock[]=[]; let fence=0, code:string[]=[], lines:string[]=[];
  const flush=()=>{if(lines.length) out.push({kind:'paragraph',text:lines.join('\n')}); lines=[];};
  const input=source.replace(/\r\n?/g,'\n').split('\n');
  for(let i=0;i<input.length;i++){
    const line=input[i];
    const m=/^ {0,3}(`{3,})(.*)$/.exec(line);
    if(fence){
      if(m && m[1].length>=fence && !m[2].trim()){out.push({kind:'code',text:code.join('\n')});fence=0;code=[];}
      else code.push(line);
      continue;
    }
    if(m){flush();fence=m[1].length;continue;}
    if(!line.trim()){flush();continue;}
    const table=tableAt(input,i);
    if(table?.kind==='table'){flush();out.push(table);i+=table.rows.length;continue;}
    if(/^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)){flush();out.push({kind:'rule',text:''});continue;}
    const item=/^\s{0,8}([-*+]|\d{1,3}[.)])\s+(.+)$/.exec(line);
    const title=/^ {0,3}(#{1,6})\s+(.+)$/.exec(line);
    const quote=/^ {0,3}> ?(.*)$/.exec(line);
    if(item){flush();out.push({kind:'item',marker:/^\d/.test(item[1])?item[1]:'•',text:item[2]});}
    else if(title){flush();out.push({kind:'heading',text:title[2],depth:title[1].length});}
    else if(quote){
      flush();
      const parts=[quote[1]];
      while(i+1<input.length){
        const next=/^ {0,3}> ?(.*)$/.exec(input[i+1]);
        if(!next)break;
        parts.push(next[1]);i++;
      }
      out.push({kind:'quote',text:parts.join('\n')});
    }
    else lines.push(line);
  }
  flush(); if(fence)out.push({kind:'code',text:code.join('\n')}); return out;
}
export function chatInline(s:string, streaming=false):InlinePart[] {
  const out:InlinePart[]=[];let i=0, plain='';
  const flush=()=>{if(plain)out.push({kind:'text',text:plain});plain='';};
  while(i<s.length){
    const c=s[i];
    if(c==='\\' && i+1<s.length && /[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(s[i+1])){plain+=s[i+1];i+=2;continue;}
    if(c==='['){
      const end=s.indexOf(']',i+1);
      if(end>=0 && s[end+1]==='('){
        let j=end+2, level=1;
        for(;j<s.length && level;j++){if(s[j]==='(')level++;else if(s[j]===')')level--;}
        if(!level){const href=safeChatLink(s.slice(end+2,j-1));flush();
          out.push(href?{kind:'link',text:s.slice(i+1,end),href}:{kind:'text',text:s.slice(i,j)});i=j;continue;}
        if(streaming){plain+=s.slice(i+1,end);break;}
      }
    }
    const mark=s.startsWith('**',i)?'**':s.startsWith('__',i)?'__':c==='`'?c:c==='*'||c==='_'?c:'';
    if(mark && (c!=='_'||i===0||!/[\w]/.test(s[i-1]))){
      const start=i+mark.length, end=s.indexOf(mark,start);
      if(s[start] && !/\s/.test(s[start]) && (end>start || (streaming&&end<0))){
        flush();out.push({kind:mark==='`'?'code':mark.length===2?'bold':'italic',text:s.slice(start,end<0?(mark.length===2&&s.endsWith(c)?-1:undefined):end)});
        i=end<0?s.length:end+mark.length;continue;
      }
    }
    plain+=c;i++;
  }
  flush();return out;
}
