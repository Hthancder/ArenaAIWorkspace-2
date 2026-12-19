import {splitDjExpressions} from '../../ai-dj/djExpression';

/** Only the DJ compatible-endpoint fallback accepts ordinary assistant prose. This
 * check is shared with the incremental renderer; it is never proof of completion. */
export function isDjPlainText(value: string): boolean {
  if(!value||value.length>4_000)return false;
  // An expression must not turn a JSON/tool/thought envelope into plain prose.
  value=splitDjExpressions(value).text;
  return !!value && !/^(?:[\[{"<]|```|data:|event:)/i.test(value) &&
    !/"(?:reply|tool_calls?|function_call|reasoning_content|arguments)"\s*:|<\/?(?:think|analysis|reasoning|tool_call|function_call)\b/i.test(value);
}

/** Presentation-only contradiction check for a provider that explicitly
 * rejected tools. Never interpret user words as a request or a permission. */
export function claimsUnverifiedActivity(text:string):boolean {
  return text.split(/[.!?。！？\n]+/u).some(sentence=>{
    const line=sentence.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/đ/g,'d')
      .replace(/[*_~]+/g,'').replace(/\s+/g,' ').trim();
    const claim=/^(?:(?:(?:miu|minh|toi|em|dj) )?(?:da|vua|moi) |(?:i|we|miu)(?:['’]ve| have)? (?:just |already )?)(.+)$/u.exec(line)?.[1];
    if (!claim) return false;
    if (/^(?:tam dung|tua|chuyen bai|bat nhac|phat bai|phat nhac|chinh am luong|paused|skipped|resumed|muted|started playing|stopped playing|played|adjusted the volume)\b/u.test(claim)) return true;
    return /^(?:tra|tim|xem|doc|kiem tra|mo|quet|searched|checked|found|read|scanned|opened|looked up)\b/u.test(claim) &&
      /\b(?:web|mang|thu vien|hang cho|bo nho|lich su|danh sach phat|playlist|online|library|queue|memory|history)\b/u.test(claim);
  });
}
