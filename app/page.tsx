'use client';
import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

function containsContactInfo(text: string): boolean {
  const phonePattern = /(\+?\d[\d\s\-().]{6,}\d)/;
  const emailPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
  const socialPattern = /(whatsapp|viber|telegram|facebook|linkedin\.com|t\.me|wa\.me)/i;
  return phonePattern.test(text) || emailPattern.test(text) || socialPattern.test(text);
}

export default function KaamBridgeFullApp() {
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');

  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'employer' | 'seeker'>('employer');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [companyPan, setCompanyPan] = useState('');
  const [agreedTerms, setAgreedTerms] = useState(false);

  const [jobs, setJobs] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [selectedApp, setSelectedApp] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatWarning, setChatWarning] = useState('');

  // Interview & Video Call States
  const [interviewSlot, setInterviewSlot] = useState('');
  const [inVideoCall, setInVideoCall] = useState(false);

  const [jobTitle, setJobTitle] = useState('');
  const [jobLocation, setJobLocation] = useState('Kathmandu');
  const [jobSalary, setJobSalary] = useState('NPR 40,000/mo');
  const [placementFee, setPlacementFee] = useState(10000);

  const [payingApp, setPayingApp] = useState<any>(null);
  const [paymentGateway, setPaymentGateway] = useState<'esewa' | 'khalti' | 'connectips' | 'stripe'>('esewa');

  async function refreshAll() {
    const { data: jobData } = await supabase
      .from('jobs')
      .select('*, profiles(full_name, company_name)')
      .order('created_at', { ascending: false });
    if (jobData) setJobs(jobData);

    const { data: appData } = await supabase
      .from('applications')
      .select('*, jobs(*, profiles(full_name, company_name)), profiles(full_name, email, phone)')
      .order('created_at', { ascending: false });
    if (appData) {
      setApplications(appData);
      if (selectedApp) {
        const updated = appData.find((a) => a.id === selectedApp.id);
        if (updated) setSelectedApp(updated);
      }
    }
  }

  async function loadMessages(appId: string) {
    const { data } = await supabase
      .from('messages')
      .select('*, profiles(full_name, role)')
      .eq('application_id', appId)
      .order('created_at', { ascending: true });
    if (data) setMessages(data);
  }

  useEffect(() => {
    refreshAll();
  }, []);

  useEffect(() => {
    setInVideoCall(false);
    if (selectedApp) loadMessages(selectedApp.id);
  }, [selectedApp]);

  async function handleAuth(e: React.FormEvent) {
    e.preventDefault();
    if (authMode === 'login') {
      const { data } = await supabase.from('profiles').select('*').eq('email', email).single();
      if (data) setCurrentUser(data);
      else alert('Account not found. Please click Create Account first.');
      return;
    }

    if (role === 'employer' && !agreedTerms) {
      alert('Please tick the checkbox agreeing to pay the success fee after hiring.');
      return;
    }

    const { data, error } = await supabase
      .from('profiles')
      .insert([
        {
          full_name: fullName,
          role,
          email,
          phone,
          company_name: role === 'employer' ? companyName : null,
          company_pan: role === 'employer' ? companyPan : null,
        },
      ])
      .select()
      .single();

    if (error) alert(error.message);
    else if (data) setCurrentUser(data);
  }

  async function handlePostJob(e: React.FormEvent) {
    e.preventDefault();
    if (!jobTitle) return;
    await supabase.from('jobs').insert([
      {
        employer_id: currentUser.id,
        title: jobTitle,
        location: jobLocation,
        salary_range: jobSalary,
        placement_fee: Number(placementFee),
      },
    ]);
    setJobTitle('');
    refreshAll();
  }

  async function handleApply(jobId: string) {
    const exists = applications.some((a) => a.job_id === jobId && a.seeker_id === currentUser.id);
    if (exists) return alert('You already applied for this job.');

    await supabase.from('applications').insert([
      { job_id: jobId, seeker_id: currentUser.id, status: 'applied' },
    ]);
    refreshAll();
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!chatInput.trim() || !selectedApp) return;

    if (!selectedApp.contact_unlocked && containsContactInfo(chatInput)) {
      setChatWarning('Blocked: Phone numbers, emails, and links stay hidden until the hire fee is paid.');
      return;
    }

    setChatWarning('');
    await supabase.from('messages').insert([
      {
        application_id: selectedApp.id,
        sender_id: currentUser.id,
        content: chatInput.trim(),
      },
    ]);
    setChatInput('');
    loadMessages(selectedApp.id);
  }

  // Employer sets an interview time
  async function handleScheduleInterview(e: React.FormEvent) {
    e.preventDefault();
    if (!interviewSlot || !selectedApp) return;
    await supabase
      .from('applications')
      .update({ status: 'interviewing', interview_time: interviewSlot })
      .eq('id', selectedApp.id);

    await supabase.from('messages').insert([
      {
        application_id: selectedApp.id,
        sender_id: currentUser.id,
        content: `📅 Interview scheduled for: ${interviewSlot}. Click "Join Video Call" at the scheduled time.`,
      },
    ]);
    setInterviewSlot('');
    refreshAll();
    loadMessages(selectedApp.id);
  }

  async function handleSendOffer(appId: string) {
    await supabase.from('applications').update({ status: 'offered' }).eq('id', appId);
    refreshAll();
  }

  async function handleAcceptOffer(appId: string) {
    await supabase.from('applications').update({ status: 'hired_unpaid' }).eq('id', appId);
    refreshAll();
  }

  async function handleCompletePayment() {
    if (!payingApp) return;
    const res = await fetch('/api/payment-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        application_id: payingApp.id,
        gateway: paymentGateway,
        transaction_id: `TXN-${Date.now()}`,
      }),
    });

    if (res.ok) {
      setPayingApp(null);
      refreshAll();
    }
  }

  if (!currentUser) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4 text-slate-900">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-lg">
          <h1 className="text-2xl font-bold text-indigo-600">KaamBridge</h1>
          <p className="mt-1 text-sm text-slate-500">Zero upfront fees. Employers pay only after a successful hire.</p>

          <div className="mt-5 flex rounded-lg bg-slate-100 p-1 text-sm font-medium">
            <button
              onClick={() => setAuthMode('register')}
              className={`flex-1 rounded-md py-1.5 ${authMode === 'register' ? 'bg-white shadow' : ''}`}
            >
              Create Account
            </button>
            <button
              onClick={() => setAuthMode('login')}
              className={`flex-1 rounded-md py-1.5 ${authMode === 'login' ? 'bg-white shadow' : ''}`}
            >
              Sign In
            </button>
          </div>

          <form onSubmit={handleAuth} className="mt-5 space-y-3">
            {authMode === 'register' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRole('employer')}
                    className={`rounded-lg border p-2.5 text-sm font-semibold ${
                      role === 'employer' ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-200'
                    }`}
                  >
                    I am Hiring (Employer)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole('seeker')}
                    className={`rounded-lg border p-2.5 text-sm font-semibold ${
                      role === 'seeker' ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-200'
                    }`}
                  >
                    I Want a Job (Seeker)
                  </button>
                </div>
                <input
                  required
                  className="w-full rounded-lg border p-2.5 text-sm"
                  placeholder="Full Name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
                <input
                  required
                  className="w-full rounded-lg border p-2.5 text-sm"
                  placeholder="Phone Number (Kept hidden until hired)"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                {role === 'employer' && (
                  <>
                    <input
                      required
                      className="w-full rounded-lg border p-2.5 text-sm"
                      placeholder="Company Name"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                    />
                    <input
                      required
                      className="w-full rounded-lg border p-2.5 text-sm"
                      placeholder="Company PAN / Tax ID"
                      value={companyPan}
                      onChange={(e) => setCompanyPan(e.target.value)}
                    />
                    <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                      <input
                        type="checkbox"
                        checked={agreedTerms}
                        onChange={(e) => setAgreedTerms(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        I agree to pay the placement fee upon hiring any candidate introduced through KaamBridge.
                      </span>
                    </label>
                  </>
                )}
              </>
            )}
            <input
              required
              type="email"
              className="w-full rounded-lg border p-2.5 text-sm"
              placeholder="Email Address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              {authMode === 'register' ? 'Enter Platform' : 'Sign In'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  const myApplications =
    currentUser.role === 'seeker'
      ? applications.filter((a) => a.seeker_id === currentUser.id)
      : applications.filter((a) => a.jobs?.employer_id === currentUser.id);

  const unpaidHires = myApplications.filter((a) => a.status === 'hired_unpaid');

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <nav className="border-b bg-white px-6 py-4">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <div>
            <span className="text-xl font-bold text-indigo-600">KaamBridge</span>
            <span className="ml-3 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium capitalize">
              {currentUser.role}: {currentUser.full_name}
            </span>
          </div>
          <button
            onClick={() => setCurrentUser(null)}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-slate-100"
          >
            Switch Account / Logout
          </button>
        </div>
      </nav>

      {currentUser.role === 'employer' && unpaidHires.length > 0 && (
        <div className="bg-amber-500 px-6 py-3 text-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold">
              Offer Accepted! {unpaidHires[0].profiles?.full_name} accepted your job offer. Settle the fee to unlock their contact details.
            </p>
            <button
              onClick={() => setPayingApp(unpaidHires[0])}
              className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
            >
              Pay NPR {unpaidHires[0].jobs?.placement_fee?.toLocaleString()} & Unlock Contact
            </button>
          </div>
        </div>
      )}

      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 p-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          {currentUser.role === 'employer' && (
            <form onSubmit={handlePostJob} className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
              <h2 className="font-bold text-slate-800">Post a New Job (Free Until Hire)</h2>
              <input
                required
                className="w-full rounded-lg border p-2 text-sm"
                placeholder="Role Title (e.g., Senior Accountant)"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  className="rounded-lg border p-2 text-sm"
                  placeholder="Location"
                  value={jobLocation}
                  onChange={(e) => setJobLocation(e.target.value)}
                />
                <input
                  required
                  className="rounded-lg border p-2 text-sm"
                  placeholder="Monthly Salary"
                  value={jobSalary}
                  onChange={(e) => setJobSalary(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs text-slate-500">Agreed Placement Fee (NPR)</label>
                <input
                  type="number"
                  className="mt-1 w-full rounded-lg border p-2 text-sm"
                  value={placementFee}
                  onChange={(e) => setPlacementFee(Number(e.target.value))}
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Publish Job
              </button>
            </form>
          )}

          <div className="space-y-3">
            <h2 className="font-bold text-slate-800">Open Positions ({jobs.length})</h2>
            {jobs.map((job) => (
              <div key={job.id} className="rounded-xl border bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-bold text-slate-900">{job.title}</h3>
                    <p className="text-xs text-slate-500">
                      {job.profiles?.company_name || 'Verified Employer'} • {job.location}
                    </p>
                    <p className="mt-1 text-sm font-medium text-indigo-600">{job.salary_range}</p>
                  </div>
                  <span className="rounded bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
                    Fee: NPR {job.placement_fee.toLocaleString()}
                  </span>
                </div>
                {currentUser.role === 'seeker' && (
                  <button
                    onClick={() => handleApply(job.id)}
                    className="mt-3 w-full rounded-lg bg-indigo-600 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    1-Click Apply
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border bg-white p-5 shadow-sm">
            <h2 className="font-bold text-slate-800">
              {currentUser.role === 'employer' ? 'Applicants & Hiring Pipeline' : 'My Applications & Offers'}
            </h2>
            <div className="mt-3 space-y-2">
              {myApplications.length === 0 && (
                <p className="text-sm text-slate-400">No active applications yet.</p>
              )}
              {myApplications.map((app) => (
                <div
                  key={app.id}
                  onClick={() => setSelectedApp(app)}
                  className={`cursor-pointer rounded-lg border p-3 transition ${
                    selectedApp?.id === app.id ? 'border-indigo-600 bg-indigo-50/40' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-bold">
                        {currentUser.role === 'employer' ? app.profiles?.full_name : app.jobs?.title}
                      </p>
                      <p className="text-xs text-slate-500">
                        Role: {app.jobs?.title} • Status:{' '}
                        <span className="font-semibold uppercase text-indigo-600">{app.status.replace('_', ' ')}</span>
                      </p>
                      {app.interview_time && (
                        <p className="mt-0.5 text-xs font-medium text-purple-700">
                          Interview: {app.interview_time}
                        </p>
                      )}
                    </div>
                    <div className="text-right text-xs">
                      {app.contact_unlocked ? (
                        <span className="rounded bg-emerald-100 px-2 py-1 font-semibold text-emerald-800">
                          Unlocked: {app.profiles?.phone}
                        </span>
                      ) : (
                        <span className="rounded bg-slate-100 px-2 py-1 text-slate-600">
                          Phone: +977-98********
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {selectedApp && (
            <div className="rounded-xl border bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                <div>
                  <h3 className="font-bold">
                    Interview Room: {selectedApp.profiles?.full_name} — {selectedApp.jobs?.title}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedApp.contact_unlocked
                      ? `Direct Contact Unlocked: ${selectedApp.profiles?.phone} | ${selectedApp.profiles?.email}`
                      : 'Anti-Bypass Guard Active: Phone & email hidden; conduct calls inside this room.'}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {/* Video / Voice Call Toggle Button */}
                  <button
                    onClick={() => setInVideoCall(!inVideoCall)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold text-white ${
                      inVideoCall ? 'bg-red-600 hover:bg-red-700' : 'bg-purple-600 hover:bg-purple-700'
                    }`}
                  >
                    {inVideoCall ? 'End Video Call' : 'Join Video Call'}
                  </button>

                  {currentUser.role === 'employer' &&
                    (selectedApp.status === 'applied' || selectedApp.status === 'interviewing') && (
                      <button
                        onClick={() => handleSendOffer(selectedApp.id)}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        Send Official Offer
                      </button>
                    )}
                  {currentUser.role === 'seeker' && selectedApp.status === 'offered' && (
                    <button
                      onClick={() => handleAcceptOffer(selectedApp.id)}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      Accept Official Offer
                    </button>
                  )}
                  {currentUser.role === 'employer' && selectedApp.status === 'hired_unpaid' && (
                    <button
                      onClick={() => setPayingApp(selectedApp)}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                    >
                      Pay NPR {selectedApp.jobs?.placement_fee?.toLocaleString()} to Unlock
                    </button>
                  )}
                </div>
              </div>

              {/* Employer Interview Scheduler Bar */}
              {currentUser.role === 'employer' && (
                <form
                  onSubmit={handleScheduleInterview}
                  className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-purple-50 p-2.5"
                >
                  <span className="text-xs font-semibold text-purple-900">Schedule Call:</span>
                  <input
                    className="flex-1 rounded border bg-white px-2.5 py-1 text-xs"
                    placeholder="e.g., Tomorrow at 2:00 PM"
                    value={interviewSlot}
                    onChange={(e) => setInterviewSlot(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="rounded bg-purple-700 px-3 py-1 text-xs font-semibold text-white hover:bg-purple-800"
                  >
                    Set Time
                  </button>
                </form>
              )}

              {/* Embedded In-App Video/Audio Call Frame */}
              {inVideoCall && (
                <div className="mt-3 overflow-hidden rounded-xl border border-purple-200 bg-slate-900">
                  <iframe
                    title="KaamBridge Interview Call"
                    src={`https://meet.jit.si/kaambridge-interview-${selectedApp.id}#userInfo.displayName="${encodeURIComponent(
                      currentUser.full_name
                    )}"`}
                    allow="camera; microphone; fullscreen; display-capture"
                    className="h-80 w-full border-0"
                  />
                </div>
              )}

              <div className="my-4 h-48 space-y-2 overflow-y-auto rounded-lg bg-slate-50 p-3">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`max-w-xs rounded-lg p-2.5 text-xs ${
                      m.sender_id === currentUser.id
                        ? 'ml-auto bg-indigo-600 text-white'
                        : 'bg-white border text-slate-800'
                    }`}
                  >
                    <p className="font-semibold opacity-75">{m.profiles?.full_name}</p>
                    <p className="mt-0.5">{m.content}</p>
                  </div>
                ))}
              </div>

              {chatWarning && (
                <p className="mb-2 rounded bg-red-50 p-2 text-xs font-medium text-red-700">{chatWarning}</p>
              )}

              <form onSubmit={handleSendMessage} className="flex gap-2">
                <input
                  className="flex-1 rounded-lg border p-2 text-sm"
                  placeholder="Write interview message..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
                >
                  Send
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {payingApp && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold">Settle Placement Success Fee</h3>
            <p className="mt-1 text-xs text-slate-500">
              Candidate <strong>{payingApp.profiles?.full_name}</strong> accepted your offer for{' '}
              <strong>{payingApp.jobs?.title}</strong>.
            </p>
            <div className="my-4 rounded-xl bg-slate-50 p-4 text-center">
              <p className="text-xs text-slate-500">Total Fee Due</p>
              <p className="text-2xl font-extrabold text-indigo-600">
                NPR {payingApp.jobs?.placement_fee?.toLocaleString()}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
              {(['esewa', 'khalti', 'connectips', 'stripe'] as const).map((gw) => (
                <button
                  key={gw}
                  type="button"
                  onClick={() => setPaymentGateway(gw)}
                  className={`rounded-lg border p-2.5 uppercase ${
                    paymentGateway === gw ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : ''
                  }`}
                >
                  {gw}
                </button>
              ))}
            </div>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => setPayingApp(null)}
                className="flex-1 rounded-lg border py-2 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleCompletePayment}
                className="flex-1 rounded-lg bg-emerald-600 py-2 text-sm font-bold text-white hover:bg-emerald-700"
              >
                Confirm & Unlock Contact
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
