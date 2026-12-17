// Local composer shortcuts. Match the whole request so a song search mentioning
// "remember" or a question about a lyric still goes through ordinary chat.
export type ChatMemoryAction = { kind: 'view' } | { kind: 'draft'; text: string };

const viewRequests = new Set([
  'dieu dj nho', 'xem so thich da luu', 'xem bo nho', 'mo bo nho', 'show my saved preferences', 'xem ghi chu dj', 'mo ghi chu dj',
  'show my dj notes', 'open my dj notes',
]);
// Preserve the old private shortcut when sharing isn't available. In ordinary
// opted-in Chat these natural questions must reach the model like any other.
const privateShortcuts=new Set(['dj nho gi ve minh', 'ban nho gi ve minh', 'ban nho gi ve toi',
  'dj da luu nhung gi', 'what do you remember about me']);

export function chatMemoryAction(message: string,options:{online?:boolean;sharedRecall?:boolean}={}): ChatMemoryAction | undefined {
  const trimmed = message.trim();
  const folded = trimmed.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/đ/g, 'd').replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim();
  if (viewRequests.has(folded)||(!(options.online&&options.sharedRecall)&&privateShortcuts.has(folded))) return { kind: 'view' };
  const match = /^(?:ghi chú dj|ghi chu dj|dj note)\s*:\s*([\s\S]+)$/iu.exec(trimmed);
  if (match?.[1].trim()) return { kind: 'draft', text: match[1].trim() };
  if(options.online)return;
  // Explicit notes do not require an endpoint, model or permission to *share* notes.
  // Bare 'nhớ' is ambiguous ('nhớ bật hẹn giờ'); only a clear note or a first-person
  // preference is routed here. Quoted examples, negatives and requests with no content
  // are not commands. Text stays in a local draft until a distinct Save tap.
  const noteLabel=/^(?:(?:hãy|hay|please)\s+)?(?:lưu|luu|ghi nhớ|ghi nho|save|remember)\s+(?:giúp mình |cho mình |my )?(?:sở thích(?: của (?:mình|tôi))?|so thich(?: cua (?:minh|toi))?|ghi chú|ghi chu|preference|note)\s*[:：]\s*(.+)$/iu.exec(trimmed);
  if(noteLabel?.[1].trim())return {kind:'draft',text:noteLabel[1].trim()};
  const request=/^(?:(?:hãy|hay|please|bạn)\s+)?(?:ghi nhớ|ghi nho|nhớ|nho|lưu lại|luu lai|lưu|luu|remember|save)(?:\s+(?:giúp mình|giúp tôi|cho mình|cho tôi|that|rằng|là|rang|la))*[,:：]?\s+((?:(?:mình|tôi|tớ|em|tui|minh|toi|to)\s+(?:(?:rất|thường|luôn|rat|thuong|luon|không|khong)\s+)*(?:thích|thich|nghe|muốn|muon|mê|ghét|ghet|chuộng|chuong)|i (?:usually |really |always )?(?:like|love|prefer|enjoy|listen to|dislike)|my favou?rite)\s+.+)$/iu.exec(trimmed);
  if(request?.[1].trim() && !/[?？]$/.test(trimmed))return {kind:'draft',text:request[1].trim()};

}
