export interface User {
  id: string;
  email: string;
  fullName?: string;
}
export interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
}
export type Status =
  'PENDING' | 'SENDING' | 'SENT' | 'REJECTED' | 'SUPERSEDED' | 'EXPIRED' | 'FAILED' | 'UNKNOWN';
export interface Preview {
  approvalId: string;
  conversationId: string;
  draftVersion: number;
  from: string;
  to: string;
  subject: string;
  body: string;
  status: Status;
  expiresAt: string;
  errorCode?: string;
}
export interface StoredApproval {
  id: string;
  conversationId: string;
  draftVersion: number;
  senderEmail: string;
  recipientEmail: string;
  subject: string;
  body: string;
  status: Status;
  expiresAt: string;
}
export const toPreview = (a: StoredApproval): Preview => ({
  approvalId: a.id,
  conversationId: a.conversationId,
  draftVersion: a.draftVersion,
  from: a.senderEmail,
  to: a.recipientEmail,
  subject: a.subject,
  body: a.body,
  status: a.status,
  expiresAt: a.expiresAt,
});
export interface EmailResult {
  id?: string;
  sender?: string;
  subject?: string;
  date?: string;
  snippet?: string;
  summary?: string;
  content?: string;
}
export interface Message {
  id: string;
  role: 'USER' | 'ASSISTANT';
  messageType: string;
  content: string;
  metadataJson?: { approvalId?: string; results?: EmailResult[] };
}
export interface History {
  messages: Message[];
  approvals: StoredApproval[];
}
