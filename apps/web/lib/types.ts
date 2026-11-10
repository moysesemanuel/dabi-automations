export type Role = "OWNER" | "ADMIN" | "MEMBER";
export type DeliveryStatus = "PENDING" | "HELD" | "SENT" | "FAILED" | "UNKNOWN" | "CANCELED";

export interface Membership { role: Role; organization: { id: string; name: string } }
export interface Profile { id: string; email: string; name: string | null }

export interface Account {
  id: string; username: string; providerAccountId: string; createdAt: string; mediaCount: number; automationCount: number;
  webhookStatus: "UNKNOWN" | "SUBSCRIBED" | "FAILED"; webhookSubscribedAt: string | null; webhookError: string | null;
  credential: { connected: false } | { connected: true; loginMode: "INSTAGRAM" | "FACEBOOK"; expiresAt: string | null; scopes: string[]; updatedAt: string; status: "ACTIVE" | "NEEDS_RECONNECT"; statusReason: string | null };
}

export interface Overview {
  accounts: number; needsReconnect: number; needsReview: number; media: number; automations: { active: number; paused: number };
  directMessages: Record<DeliveryStatus, number>; publicReplies: Record<DeliveryStatus, number>;
  sending: { global: boolean; manualReplies: boolean; directMessages: boolean; publicReplies: boolean };
}

export interface MediaItem { id: string; socialAccountId: string; providerMediaId: string; permalink: string | null; caption: string | null; mediaType: string | null; createdAt: string }

export interface Automation {
  id: string; socialAccountId: string; mediaId: string; keyword: string; replyMessage: string; linkUrl: string | null;
  replyFormat: "TEXT" | "BUTTON"; buttonTitle: string | null; dmEnabled: boolean; publicReplyEnabled: boolean; publicReplyMessage: string | null;
  status: "ACTIVE" | "PAUSED"; createdAt: string; updatedAt: string; media: { providerMediaId: string; permalink: string | null };
}

export interface HistoryItem {
  id: string; commentId: string; status: DeliveryStatus; attempts: number; error: string | null; createdAt: string; updatedAt: string;
  provider: { code?: number; error_subcode?: number; fbtrace_id?: string; http?: number; rateLimited?: boolean; replyId?: string; messageId?: string } | null;
  automation: { id: string; keyword: string; permalink: string | null };
}
export interface History { page: number; pageSize: number; total: number; totalPages: number; items: HistoryItem[] }

export const canWrite = (role: Role) => role === "OWNER" || role === "ADMIN";

export interface Member { userId: string; email: string; name: string | null; role: Role }
export interface Invitation { id: string; email: string; role: Role; expiresAt: string; createdAt: string; expired: boolean }
export const roleLabel: Record<Role, string> = { OWNER: "Proprietário", ADMIN: "Administrador", MEMBER: "Membro" };

export type OnboardingAnswer = "YES" | "NO" | "UNSURE";
export type OnboardingStep = "PREPARE" | "CONNECT" | "RESULT";
export interface ConnectionOnboarding {
  step: OnboardingStep;
  professionalAccount: OnboardingAnswer | null;
  businessPortfolio: OnboardingAnswer | null;
  instagramInPortfolio: OnboardingAnswer | null;
  lastOutcome: string | null;
  helpEmail: string | null;
}

/** Eventos que requerem análise: só IDs internos e textos fixos do catálogo (nunca dados do comentário). */
export interface AttentionEvents {
  total: number;
  items: { id: string; receivedAt: string; state: string; severity: "info" | "attention" | "error"; headline: string; detail: string; reason: string | null }[];
}

export type ContactSubscription = "NOT_SUBSCRIBED" | "SUBSCRIBED";
export interface Contact {
  id: string; username: string | null; account: { id: string; username: string };
  subscription: ContactSubscription; subscribedAt: string | null; subscriptionSource: string | null;
  firstInteractionAt: string; lastInteractionAt: string; lastInteraction: "COMMENT" | "MESSAGE";
}
export interface ContactDetail extends Contact { lastAutomation: { id: string; keyword: string } | null }
export interface ContactsPage { page: number; pageSize: number; total: number; totalPages: number; items: Contact[] }

export interface InboxConversation { contactId: string; unread: boolean; username: string | null; account: { id: string; username: string }; last: { direction: "IN" | "OUT"; text: string | null; attachmentKind: string | null; sentAt: string } | null }
export interface InboxPage { page: number; pageSize: number; total: number; totalPages: number; items: InboxConversation[] }
export interface InboxMessage { id: string; direction: "IN" | "OUT"; text: string | null; attachmentKind: string | null; sentAt: string }
export interface InboxThread { reply: { sendEnabled: boolean; windowOpen: boolean; windowEndsAt: string | null }; contact: { id: string; username: string | null; account: { id: string; username: string }; subscription: ContactSubscription }; messages: InboxMessage[] }
export interface InboxUnread { unread: number; byAccount: Record<string, number> }
