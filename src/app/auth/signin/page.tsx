"use client";

import React, { useState } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Logo } from '@/components/layout/Sidebar';
import './signin.css';

export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    const res = await signIn('credentials', { redirect: false, email, password });
    if (res?.error) { setError('Invalid email or password.'); setLoading(false); }
    else router.push('/');
  };

  return (
    <div className="signin-page">
      <form onSubmit={handleSubmit} className="signin-card" aria-labelledby="signin-title">
        <Logo size={56} />
        <h1 id="signin-title">Sign in to DreamShift</h1>
        <p className="signin-sub">Projects, time and team in one place.</p>

        {error && <div className="signin-error" role="alert">{error}</div>}

        <label htmlFor="signin-email">Email</label>
        <input id="signin-email" type="email" className="input" autoComplete="email" placeholder="you@dreamshift.net" value={email} onChange={e => setEmail(e.target.value)} required />

        <div className="signin-row">
          <label htmlFor="signin-password">Password</label>
          <Link href="/auth/reset-password" className="forgot-link">Forgot password?</Link>
        </div>
        <input id="signin-password" type="password" className="input" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />

        <button type="submit" className="btn btn-primary signin-btn" disabled={loading}>
          {loading ? <span className="signin-spinner" aria-label="Signing in" /> : 'Sign in'}
        </button>
        <p className="signin-footer-note">No account yet? Ask your workspace administrator to invite you.</p>
      </form>
    </div>
  );
}
