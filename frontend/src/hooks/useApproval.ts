import { useMutation, useQueryClient } from '@tanstack/react-query';
import { mutate } from '../services/api';
import type { Preview } from '../types';
export function useApproval(preview: Preview) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      action,
      draft,
    }: {
      action: 'approve' | 'reject' | 'edit';
      draft?: { recipientEmail: string; subject: string; body: string };
    }) =>
      mutate<Preview>(
        action === 'edit' ? 'patch' : 'post',
        `/approvals/${preview.approvalId}${action === 'edit' ? '' : `/${action}`}`,
        { draftVersion: preview.draftVersion, ...draft },
      ),
    onSettled: () => client.invalidateQueries({ queryKey: ['history', preview.conversationId] }),
  });
}
