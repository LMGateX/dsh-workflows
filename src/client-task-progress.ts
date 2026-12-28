type TaskText = (zh: string, en: string) => string
export function taskHandle(t: TaskText, workflowId: string, localTicketId: string): string {
  return t('组 ', 'Group ') + workflowId + t(' · 本地句柄 ', ' · Local handle ') + localTicketId
}
