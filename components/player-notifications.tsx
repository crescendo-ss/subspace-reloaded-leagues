'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { markAnnouncementRead } from '@/app/actions';
import type { PlayerAnnouncement } from '@/src/announcements';
import { useTimeLeft } from './interactive';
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
                {/* The whole notification opens what it is about; the cross beside it dismisses it */}
                <Link className="notification-link" href={notice.path} onNavigate={(event) => { event.preventDefault(); void mark(notice, true); }}>
                  <h3>{notice.title}</h3>
                  <p>{notice.detail}</p>
                  <p className="notification-context">
                    {notice.league} · {notice.season} · <NoticeTime notice={notice} />
                  </p>
                </Link>
                <button type="button" className="quiet notification-dismiss" aria-label={'Dismiss ' + notice.title} title="Dismiss"
                  disabled={pending !== null} onClick={() => void mark(notice)}>
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="notification-empty">You’re all caught up.</p>}
      </section>
    </div>
  );
}

// One short time per notification: how long until its deadline, ticking (the exact time in its tooltip),
// else how long ago it arrived
function NoticeTime({ notice }: { notice: PlayerAnnouncement }) {
  const due = notice.deadline && notice.date ? notice.date : null;
  const left = useTimeLeft(due ?? notice.createdAt);
  const exact = new Date(due ?? notice.createdAt).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  if (left === null) return null;
  if (due) {
    const span = short(left);
    const text = notice.deadline === 'request'
      ? (left <= 0 ? 'Request expired' : 'Expires in ' + span)
      : (left <= 0 ? 'Draft time passed' : 'Draft in ' + span);
    return <time className={left > 0 ? 'notification-due' : undefined} dateTime={due} title={exact} role="timer">{text}</time>;
  }
  const ago = -left;
  return <time dateTime={notice.createdAt} title={exact}>{ago < 60 ? 'Just now' : short(ago) + ' ago'}</time>;
}

// The two largest units: 28d 22h, 3h 12m, 4:05
function short(seconds: number) {
  const s = Math.max(0, seconds);
  const days = Math.floor(s / 86400), hours = Math.floor(s / 3600) % 24, minutes = Math.floor(s / 60) % 60;
  if (days) return days + 'd ' + hours + 'h';
  if (hours) return hours + 'h ' + minutes + 'm';
  return minutes + ':' + String(s % 60).padStart(2, '0');
}
