// Only the host that received the search results can attach a real source to a
// turn. Never turn a URL generated in chat prose into a "verified" citation.
export type DjWebSource = Readonly<{ id: string; title: string; domain: string; excerpt: string }>;
export type DjWebReason = 'offline'|'key'|'quota'|'invalid'|'unreachable'|'timeout'|'denied'|'oversize'|'limits';
export type DjWebReceipt = Readonly<{
  status: 'ok'|'empty'|'unavailable'; sources: readonly DjWebSource[];
  reason?: DjWebReason; receipt?: number;
}>;

let epoch = 0;
const listeners = new Set<() => void>();
export function subscribeDjWeb(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function djWebEpoch() { return epoch; }
const links = new WeakMap<DjWebSource,{url:string; epoch:number}>();
const receipts = new Map<number, readonly DjWebSource[]>();
let nextReceipt = 1;
export function invalidateDjWebSources(){
  ++epoch;
  receipts.clear();
  for(const listener of listeners)listener();
}

export function registerDjWebSources(rows: readonly {source:DjWebSource; url:string}[]): DjWebReceipt {
  const sources = rows.map(row => {
    const source = Object.freeze({ ...row.source });
    links.set(source, { url:row.url, epoch });
    return source;
  });
  if (!sources.length) return { status:'empty', sources:[] };
  const receipt = nextReceipt++;
  if (receipts.size >= 8) receipts.delete(receipts.keys().next().value!);
  receipts.set(receipt, Object.freeze(sources));
  return { status:'ok', sources, receipt };
}

export function djWebSources(value: unknown): readonly DjWebSource[] {
  const r = value as Partial<DjWebReceipt> | undefined;
  if (r?.status !== 'ok' || typeof r.receipt !== 'number' || !Array.isArray(r.sources)) return [];
  const sources = receipts.get(r.receipt);
  if (!sources || sources.length !== r.sources.length ||
    !sources.every((s,i) => { const row = r.sources?.[i]; return row?.id===s.id && row.domain===s.domain &&
      row.title===s.title && row.excerpt===s.excerpt; })) return [];
  return sources;
}

export function djWebHref(source: DjWebSource): string | undefined {
  const link = links.get(source);
  return link?.epoch===epoch ? link.url : undefined;
}

export function djWebReason(value:unknown, vi:boolean):string|undefined {
  const reason=(value as Partial<DjWebReceipt>|undefined)?.reason;
  switch(reason){
    case 'key':return vi?'Kiểm tra khóa Tavily trong Quyền & dữ liệu.':'Check your Tavily key in Permissions & data.';
    case 'quota':return vi?'Tavily đã giới hạn lượt tra cứu.':'Tavily’s limit was reached.';
    case 'invalid':return vi?'Không có nguồn hợp lệ cho lượt này.':'No valid source for this request.';
    case 'denied':return vi?'Chưa gửi yêu cầu này cho Tavily.':'This request wasn’t sent to Tavily.';
    case 'oversize':return vi?'Nguồn quá lớn, chưa đọc được.':'Source too large to read.';
    case 'timeout':return vi?'Tavily chưa trả lời kịp.':'Tavily timed out.';
    case 'limits':return vi?'Đã hết lượt đọc cho câu hỏi này.':'No more page reads for this question.';
    case 'offline':return vi?'Đang ngoại tuyến.':'You’re offline.';
    case 'unreachable':return vi?'Không nhận được phản hồi từ Tavily. Kiểm tra mạng hoặc quyền truy cập của trình duyệt.':'No response from Tavily. Check your connection or browser access.';
  }
}
