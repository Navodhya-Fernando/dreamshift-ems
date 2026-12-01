"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/ui/Icon';
import IdleSettingsButton from '@/components/time/IdleSettingsButton';
import { applyTheme } from '@/components/theme/theme';
import { useCachedApi } from '@/lib/useCachedApi';
import { toastError, toastSuccess } from '@/lib/toast';

type SettingsPayload = {
  user: {
    name: string;
    email: string;
    designation?: string;
    role: 'EMPLOYEE' | 'WORKSPACE_ADMIN' | 'ADMIN' | 'Admin' | 'OWNER';
    dateJoined?: string;
    linkedinProfileUrl?: string;
    linkedinProfilePicUrl?: string;
    notificationPreferences?: {
      emailNotifications?: boolean;
      taskReminders?: boolean;
      deadlineAlerts?: boolean;
      weeklyDigest?: boolean;
      dailySummaryTime?: string;
      dailySummaryTimezone?: string;
      messageNotifications?: boolean;
    };
    appearancePreferences?: {
      theme?: 'SYSTEM' | 'LIGHT' | 'DARK';
      density?: 'COMFORTABLE' | 'COMPACT';
      reduceMotion?: boolean;
    };
  };
};

export default function SettingsPage() {
  const { data, loading, error, lastUpdated, isRefreshing, refresh } = useCachedApi<SettingsPayload | null>({
    cacheKey: 'settings-me-v1',
    initialData: null,
    fetcher: async () => {
      const res = await fetch('/api/users/me', { cache: 'no-store' });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Unable to load settings');
      return json.data as SettingsPayload;
    },
    ttlMs: 90_000,
  });

  const [contactForm, setContactForm] = useState({
    email: '',
    linkedinProfileUrl: '',
    linkedinProfilePicUrl: '',
  });
  const [notificationsForm, setNotificationsForm] = useState({
    emailNotifications: true,
    taskReminders: true,
    deadlineAlerts: true,
    weeklyDigest: false,
    dailySummaryTime: '07:45',
    dailySummaryTimezone: 'Asia/Kolkata',
    messageNotifications: true,
  });
  const [appearanceForm, setAppearanceForm] = useState({
    theme: 'SYSTEM' as 'SYSTEM' | 'LIGHT' | 'DARK',
    density: 'COMFORTABLE' as 'COMFORTABLE' | 'COMPACT',
    reduceMotion: false,
  });
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [saving, setSaving] = useState<'none' | 'contact' | 'notifications' | 'appearance' | 'password'>('none');

  useEffect(() => {
    if (!data?.user) return;
    setContactForm({
      email: data.user.email || '',
      linkedinProfileUrl: data.user.linkedinProfileUrl || '',
      linkedinProfilePicUrl: data.user.linkedinProfilePicUrl || '',
    });
    setNotificationsForm({
      emailNotifications: Boolean(data.user.notificationPreferences?.emailNotifications ?? true),
      taskReminders: Boolean(data.user.notificationPreferences?.taskReminders ?? true),
      deadlineAlerts: Boolean(data.user.notificationPreferences?.deadlineAlerts ?? true),
      weeklyDigest: Boolean(data.user.notificationPreferences?.weeklyDigest ?? false),
      dailySummaryTime: data.user.notificationPreferences?.dailySummaryTime || '07:45',
      dailySummaryTimezone: data.user.notificationPreferences?.dailySummaryTimezone || 'Asia/Kolkata',
      messageNotifications: Boolean(data.user.notificationPreferences?.messageNotifications ?? true),
    });
    setAppearanceForm({
      theme: (data.user.appearancePreferences?.theme || 'SYSTEM') as 'SYSTEM' | 'LIGHT' | 'DARK',
      density: (data.user.appearancePreferences?.density || 'COMFORTABLE') as 'COMFORTABLE' | 'COMPACT',
      reduceMotion: Boolean(data.user.appearancePreferences?.reduceMotion ?? false),
    });
  }, [data]);

  const patchSettings = async (payload: Record<string, unknown>, bucket: 'contact' | 'notifications' | 'appearance' | 'password') => {
    setSaving(bucket);
    try {
      const res = await fetch('/api/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to save settings');
      toastSuccess('Settings updated');
      if (bucket === 'password') {
        setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      }
      await refresh();
    } catch (err: unknown) {
      toastError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving('none');
    }
  };

  const Toggle = ({ k, label, hint }: { k: keyof typeof notificationsForm; label: string; hint: string }) => (
    <label className="w-switch"><input type="checkbox" checked={Boolean(notificationsForm[k])} onChange={(e) => setNotificationsForm((prev) => ({ ...prev, [k]: e.target.checked }))} /><span>{label}<small className="text-muted">{hint}</small></span></label>
  );
  return (
    <div className="page-wrapper">
      <div className="w-hd">
        <div><h1>Settings</h1><p>{data?.user.name || 'Your account'} · {data?.user.designation || String(data?.user.role || 'EMPLOYEE').replace('_', ' ').toLowerCase()}</p></div>
        <div className="act"><Link href="/profile" className="btn"><Icon name="user" size={16} />View profile</Link></div>
      </div>
      {error && <div className="w-err" role="alert" style={{ marginBottom: 14 }}>{error} <button type="button" className="btn btn-ghost" onClick={refresh}>Retry</button></div>}

      <section className="w-card w-sec" style={{ marginTop: 0 }}>
        <div className="w-ch"><h2>Notifications and devices</h2></div>
        {([
          ['/settings/notifications', 'bell', 'Device notifications', 'Get alerts on this computer or phone, even when EMS is closed'],
          ['/settings/google-calendar', 'calendar', 'Google Calendar', 'Show your calendar in EMS and send deadlines and meetings to Google'],
          ['/settings/google-tasks', 'tasks', 'Google Tasks', 'Mirror your EMS tasks into Google Tasks'],
          ['/settings/install', 'download', 'Install the app', 'Add EMS to your dock, desktop or home screen'],
        ] as const).map(([href, icon, title, text]) => (
          <Link key={href} href={href} className="w-row"><span className="w-ib"><Icon name={icon} size={16} /></span><span className="t"><b>{title}</b><small>{text}</small></span><Icon name="right" size={16} /></Link>
        ))}
        <div className="w-row"><span className="w-ib"><Icon name="timer" size={16} /></span><span className="t"><b>Away detection</b><small>Ask about time away while the timer runs</small></span><IdleSettingsButton label="Set up" /></div>
      </section>

      <div className="w-split w-sec">
        <section className="w-card p w-form">
          <h2>Email and reminders</h2>
          <Toggle k="emailNotifications" label="Email notifications" hint="Assignments and mentions by email" />
          <Toggle k="taskReminders" label="Task reminders" hint="A reminder before tasks are due" />
          <Toggle k="deadlineAlerts" label="Deadline alerts" hint="When a task becomes due or overdue" />
          <Toggle k="messageNotifications" label="Message notifications" hint="New direct and group messages" />
          <Toggle k="weeklyDigest" label="Weekly digest" hint="A Monday summary of your week" />
          <label className="f" htmlFor="st-daily">Daily summary time</label>
          <input id="st-daily" className="input" type="time" value={notificationsForm.dailySummaryTime} onChange={(e) => setNotificationsForm((prev) => ({ ...prev, dailySummaryTime: e.target.value }))} />
          <p className="w-hint">Sent each morning in {notificationsForm.dailySummaryTimezone || 'Asia/Colombo'} time when you have open tasks.</p>
          <div className="ftr" style={{ marginTop: 14 }}><button className="btn btn-primary" disabled={saving !== 'none'} onClick={() => patchSettings({ notificationPreferences: notificationsForm }, 'notifications')}>{saving === 'notifications' ? 'Saving…' : 'Save'}</button></div>
        </section>

        <section className="w-card p w-form">
          <h2>Profile and contact</h2>
          <label className="f" htmlFor="st-email">Email address</label>
          <input id="st-email" className="input" type="email" value={contactForm.email} onChange={(e) => setContactForm((prev) => ({ ...prev, email: e.target.value }))} />
          <label className="f" htmlFor="st-li">LinkedIn profile URL</label>
          <input id="st-li" className="input" value={contactForm.linkedinProfileUrl} onChange={(e) => setContactForm((prev) => ({ ...prev, linkedinProfileUrl: e.target.value }))} placeholder="https://www.linkedin.com/in/…" />
          <label className="f" htmlFor="st-pic">Profile photo URL</label>
          <input id="st-pic" className="input" value={contactForm.linkedinProfilePicUrl} onChange={(e) => setContactForm((prev) => ({ ...prev, linkedinProfilePicUrl: e.target.value }))} placeholder="https://…" />
          <div className="ftr" style={{ marginTop: 14 }}><button className="btn btn-primary" disabled={saving !== 'none'} onClick={() => patchSettings(contactForm, 'contact')}>{saving === 'contact' ? 'Saving…' : 'Save'}</button></div>
        </section>

        <section className="w-card p w-form">
          <h2>Appearance</h2>
          <label className="f" htmlFor="st-theme">Theme</label>
          <select id="st-theme" className="input" value={appearanceForm.theme} onChange={(e) => { const v = e.target.value as 'SYSTEM' | 'LIGHT' | 'DARK'; setAppearanceForm((prev) => ({ ...prev, theme: v })); applyTheme(v === 'SYSTEM' ? 'auto' : v === 'LIGHT' ? 'light' : 'dark'); }}>
            <option value="SYSTEM">Match my computer</option><option value="LIGHT">Light</option><option value="DARK">Dark</option>
          </select>
          <label className="f" htmlFor="st-density">Density</label>
          <select id="st-density" className="input" value={appearanceForm.density} onChange={(e) => setAppearanceForm((prev) => ({ ...prev, density: e.target.value as 'COMFORTABLE' | 'COMPACT' }))}>
            <option value="COMFORTABLE">Comfortable</option><option value="COMPACT">Compact</option>
          </select>
          <label className="w-switch"><input type="checkbox" checked={appearanceForm.reduceMotion} onChange={(e) => setAppearanceForm((prev) => ({ ...prev, reduceMotion: e.target.checked }))} /><span>Reduce motion<small className="text-muted">Fewer animations and transitions</small></span></label>
          <div className="ftr" style={{ marginTop: 14 }}><button className="btn btn-primary" disabled={saving !== 'none'} onClick={() => patchSettings({ appearancePreferences: appearanceForm }, 'appearance')}>{saving === 'appearance' ? 'Saving…' : 'Save'}</button></div>
        </section>

        <section className="w-card p w-form">
          <h2>Password</h2>
          <label className="f" htmlFor="st-cur">Current password</label>
          <input id="st-cur" className="input" type="password" autoComplete="current-password" value={passwordForm.currentPassword} onChange={(e) => setPasswordForm((prev) => ({ ...prev, currentPassword: e.target.value }))} />
          <label className="f" htmlFor="st-new">New password</label>
          <input id="st-new" className="input" type="password" autoComplete="new-password" value={passwordForm.newPassword} onChange={(e) => setPasswordForm((prev) => ({ ...prev, newPassword: e.target.value }))} />
          <label className="f" htmlFor="st-conf">Confirm new password</label>
          <input id="st-conf" className="input" type="password" autoComplete="new-password" value={passwordForm.confirmPassword} onChange={(e) => setPasswordForm((prev) => ({ ...prev, confirmPassword: e.target.value }))} />
          <div className="ftr" style={{ marginTop: 14 }}><button className="btn btn-primary" disabled={saving !== 'none' || !passwordForm.newPassword} onClick={() => patchSettings(passwordForm, 'password')}>{saving === 'password' ? 'Updating…' : 'Change password'}</button></div>
        </section>
      </div>
      <p className="text-muted w-sec" style={{ fontSize: 12.5 }}>Your role, join date and employment details are managed by an administrator.{loading ? ' Loading…' : ''}{isRefreshing ? ' Refreshing…' : ''}{lastUpdated ? '' : ''}</p>
    </div>
  );
}
