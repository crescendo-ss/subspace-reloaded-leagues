'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { markAnnouncementRead } from '@/app/actions';
import type { PlayerAnnouncement } from '@/src/announcements';
import { Deadline, LocalTime } from './interactive';
import { Icon } from './symbols';

export function PlayerNotifications({ initial }: { initial: PlayerAnnouncement[] }) {
  const [notices, setNotices] = useState(initial);
  const [open, setOpen] = useState(initial.length > 0);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const read = useRef(new Set<string>());
  const toggle = useRef<HTMLButtonElement>(null);
  const router = useRouter();

  useEffect(() => {
    setNotices(initial.filter((notice) => !read.current.has(notice.id)));
  }, [initial]);

  useEffect(() => {
    let current = true;
    let fetching = false;
    async function update() {
      if (fetching || document.hidden) return;
      fetching = true;
      try {
        const response = await fetch('/api/notifications', { cache: 'no-store' });
        if (response.ok && current) {
          const next: PlayerAnnouncement[] = await response.json();
          if (current) setNotices(next.filter((notice) => !read.current.has(notice.id)));
        }
      } catch {
        // The next refresh retries.
      } finally {
        fetching = false;
      }
    }
    const timer = setInterval(update, 12_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  async function mark(notice: PlayerAnnouncement, view?: boolean) {
    if (pending) return;
    setPending(notice.id);
    setError('');
    try {
      if (!await markAnnouncementRead(notice.id)) throw new Error();
      read.current.add(notice.id);
      setNotices((items) => items.filter((item) => item.id !== notice.id));
      if (view || notices.length === 1) setOpen(false);
      if (view) router.push(notice.path);
      else if (notices.length === 1) toggle.current?.focus();
    } catch {
      setError('Could not mark this notification as read. Try again.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="player-notifications">
      <button ref={toggle} type="button" className="notification-toggle" aria-expanded={open} aria-controls="player-notifications"
        aria-label={'Notifications' + (notices.length ? ', ' + notices.length + ' unread' : '')}
        onClick={() => setOpen(!open)}>
        <Icon name="bell" />
        {!!notices.length && <span className="notification-count" aria-hidden="true">{notices.length}</span>}
      </button>
      <section className="notification-panel" id="player-notifications" aria-labelledby="notifications-title" hidden={!open}>
        <div className="notification-head">
          <h2 id="notifications-title">Notifications</h2>
          <button type="button" className="quiet" aria-label="Close notifications" onClick={() => { setOpen(false); toggle.current?.focus(); }}><Icon name="close" /></button>
        </div>
        {error && <p role="alert" className="notice error">{error}</p>}
        {notices.length ? (
          <ul>
            {notices.map((notice) => (
              <li key={notice.id}>
                <p className="notification-context">{notice.league} · {notice.season}</p>
                <h3>{notice.title}</h3>
                <p>{notice.detail}</p>
                {notice.deadline && notice.date
                  ? <Deadline iso={notice.date} expired={notice.deadline === 'request' ? 'Request expired' : 'Scheduled time passed'} />
                  : <p className="notification-context"><LocalTime iso={notice.createdAt} /></p>}
                <div className="notification-actions">
                  <Link className="button" href={notice.path} onNavigate={(event) => { event.preventDefault(); void mark(notice, true); }}>View</Link>
                  <button type="button" className="quiet" disabled={pending !== null} onClick={() => void mark(notice)}>Dismiss</button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="notification-empty">You’re all caught up.</p>}
      </section>
    </div>
  );
}
