// A deliberately small, non-HTML Markdown grammar. Works on every prefix of an SSE reply.
export type InlinePart = { text:string; kind:'text'|'bold'|'italic'|'code'|'link'; href?:string };
export type ChatBlock = {kind:'paragraph'|'heading'|'item'|'quote'|'code'; text:string; marker?:string};

export function safeChatLink(raw:string):string|undefined {
  if(!/^https?:\/\//i.test(raw) || /[\s\\\u0000-\u001f\u007f]/.test(raw)) return;
  try { const u=new URL(raw); if(u.hostname && !u.username && !u.password) return u.href; } catch { /* literal, not a link */ }
}
export function chatBlocks(source:string):ChatBlock[] {
  const out:ChatBlock[]=[]; let fence=0, code:string[]=[], lines:string[]=[];
  const flush=()=>{if(lines.length) out.push({kind:'paragraph',text:lines.join('\n')}); lines=[];};
  for(const line of source.replace(/\r\n?/g,'\n').split('\n')){
    const m=/^ {0,3}(`{3,})(.*)$/.exec(line);
    if(fence){
      if(m && m[1].length>=fence && !m[2].trim()){out.push({kind:'code',text:code.join('\n')});fence=0;code=[];}
      else code.push(line);
      continue;
    }
    if(m){flush();fence=m[1].length;continue;}
    if(!line.trim()){flush();continue;}
    const item=/^\s{0,8}([-*+]|\d{1,3}[.)])\s+(.+)$/.exec(line);
    const title=/^ {0,3}#{1,6}\s+(.+)$/.exec(line);
    const quote=/^ {0,3}> ?(.*)$/.exec(line);
    if(item){flush();out.push({kind:'item',marker:/^\d/.test(item[1])?item[1]:'•',text:item[2]});}
    else if(title||quote){flush();out.push({kind:title?'heading':'quote',text:(title||quote)![1]});}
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
    const mark=s.startsWith('**',i)?'**':s.startsWith('__',i)?'__':c==='`'?c:c==='*'?c:'';
    if(mark && (mark!=='__'||i===0||!/[\w]/.test(s[i-1]))){
      const start=i+mark.length, end=s.indexOf(mark,start);
      if(s[start] && !/\s/.test(s[start]) && (end>start || (streaming&&end<0))){
        flush();out.push({kind:mark==='`'?'code':mark.length===2?'bold':'italic',text:s.slice(start,end<0?undefined:end)});
        i=end<0?s.length:end+mark.length;continue;
      }
    }
    plain+=c;i++;
  }
  flush();return out;
}
