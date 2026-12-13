import { useMutation, useQueryClient } from '@tanstack/react-query';
import { mutate } from '../services/api';
export function useChat(conversationId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (message: string) =>
      mutate('post', '/chat', {
        conversationId,
        clientMessageId: crypto.randomUUID(),
        message,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['history', conversationId] });
      await client.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
}
