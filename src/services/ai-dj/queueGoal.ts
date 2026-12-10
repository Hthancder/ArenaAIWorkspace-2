// A narrow, verifiable goal: a real app-built music preview, not a model's statement that it made one.
export interface AiDjQueueGoal { target: number; explicitCount: boolean }
const fold = (s:string) => s.normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/giu,'d').toLowerCase();
export function aiDjQueueGoal(message:string): AiDjQueueGoal | undefined {
  const q = fold(message);
  if (!/\b(?:make|build|create|find|choose|pick|queue|assemble|recommend|prepare|suggest|tao|len|chon|xep|goi y|tim|lam|lap|them)\b/.test(q) ||
      !/\b(?:preview|shortlist|playlist|mix|queue|setlist|tracks?|songs?|danh sach|hang cho|bai)\b/.test(q)) return;
  const count = q.match(/\b(\d{1,2})\s+(?:tracks?|songs?|bai)\b/);
  return {target:count ? Math.max(1,Number(count[1])) : 1,explicitCount:!!count};
}
export type AiDjGoalStatus = 'ready' | 'partial' | 'stalled';
export function aiDjGoalSummary(goal:AiDjQueueGoal, prepared:number, language:'vi'|'en'): string {
  if (prepared) return language==='vi' ? `Đã chuẩn bị ${prepared}${goal.explicitCount ? '/'+goal.target : ''} bài có thể xác minh để bạn duyệt. Chưa thay đổi hàng chờ hay playlist.` :
    `I prepared ${prepared}${goal.explicitCount ? ' of '+goal.target : ''} verified tracks for your review. Your queue and playlists haven't changed.`;
  return language==='vi' ? 'Chưa tạo được danh sách bài có thể xác minh từ các nguồn và quyền đang có. Chưa thay đổi hàng chờ hay playlist. Bạn có thể thử một tên bài hoặc thể loại cụ thể.' :
    "I couldn't build a verified preview with the available sources and permissions. Your queue and playlists haven't changed. Try a specific artist or genre.";
}
