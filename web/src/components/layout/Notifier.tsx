// In-app notifications: a toast when a teammate writes while you are elsewhere in the app,
// or when one of your reminders comes due.
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { ChatMessage, RealtimeChange } from '../../../../shared/types.ts';
import { CLIENT_ID } from '../../lib/api.ts';
import { useAuth } from '../../lib/auth.tsx';
import { useUserMap } from '../../lib/queries.ts';
import { onRealtime } from '../../lib/realtime.ts';

export function Notifier() {
  const { user } = useAuth();
  const users = useUserMap();
  const location = useLocation();
  const navigate = useNavigate();
  const onChat = location.pathname.startsWith('/chat');

  useEffect(
    () =>
      onRealtime<RealtimeChange>('change', (ch) => {
        if (ch.origin === CLIENT_ID) return;
        if (ch.entity === 'message' && ch.action === 'created' && !onChat) {
          const m = ch.data as ChatMessage;
          if (m.user_id === user.id) return;
          const name = (m.user_id && users.get(m.user_id)?.name.split(' ')[0]) || 'Nouveau message';
          toast(name, {
            id: 'chat',
            description: m.body.length > 140 ? `${m.body.slice(0, 137)}…` : m.body,
            action: { label: 'Répondre', onClick: () => navigate('/chat') },
          });
        }
        if (ch.entity === 'reminder' && ch.action === 'due') {
          const d = ch.data as { title: string; assignee_id: string | null };
          if (d.assignee_id && d.assignee_id !== user.id) return;
          toast(`Rappel · ${d.title}`, {
            id: `reminder-${ch.id}`,
            duration: 15_000,
            action: { label: 'Voir', onClick: () => navigate(`/reminders?open=${ch.id}`) },
          });
        }
      }),
    [onChat, users, user.id, navigate],
  );
  return null;
}
