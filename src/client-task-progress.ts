type TaskText = (zh: string, en: string) => string
export function taskHandle(t: TaskText, workflowId: string, taskId: string): string {
  return t('任务 ', 'Task ') + workflowId + '/' + taskId
}
