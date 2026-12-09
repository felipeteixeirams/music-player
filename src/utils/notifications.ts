export interface AppNotification {
  id: string;
  title?: string;
  body?: string;
  createdAt: string;
  readAt: string | null;
  kind?: string;
}

export function countUnread(notices: AppNotification[]): number {
  return notices.filter((n) => n.readAt === null).length;
}

export function noticeTitle(notice: AppNotification): string {
  return notice.title || 'Aviso';
}

export function noticeBody(notice: AppNotification): string {
  return notice.body || '';
}
