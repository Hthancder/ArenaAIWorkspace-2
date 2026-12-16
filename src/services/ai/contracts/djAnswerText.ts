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
