import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StyleAiClient } from '@styleai/api-client';
import {
  Activity,
  FileText,
  LogOut,
  Plus,
  Scissors,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3001/api/v1';
const client = new StyleAiClient(API_URL);

type TabKey = 'overview' | 'catalogue' | 'jobs' | 'users' | 'reports' | 'audit';

export function App() {
  const qc = useQueryClient();
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('styleai_admin_token'));
  const [email, setEmail] = useState('admin@styleai.app');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('overview');

  // New hairstyle form state
  const [newName, setNewName] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newLength, setNewLength] = useState<'short' | 'medium' | 'long'>('short');
  const [newMaintenance, setNewMaintenance] = useState<'low' | 'medium' | 'high'>('medium');
  const [newStyleCategory, setNewStyleCategory] = useState<'unisex' | 'masculine' | 'feminine'>('unisex');
  const [newTexture, setNewTexture] = useState<'straight' | 'wavy' | 'curly' | 'coily' | 'any'>('straight');
  const [newLicense, setNewLicense] = useState('Unsplash License (commercial permitted)');
  const [newSource, setNewSource] = useState('unsplash');
  const [newImg, setNewImg] = useState(
    'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=600&q=80'
  );

  if (token) {
    client.setAccessToken(token);
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    try {
      const res = await client.post<{
        accessToken: string;
        user: { role: string };
      }>('/auth/login', { email, password });

      if (res.user.role !== 'admin' && res.user.role !== 'moderator') {
        setLoginError('Admin or moderator role required.');
        return;
      }
      localStorage.setItem('styleai_admin_token', res.accessToken);
      client.setAccessToken(res.accessToken);
      setToken(res.accessToken);
    } catch (err: unknown) {
      setLoginError(err instanceof Error ? err.message : 'Login failed');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('styleai_admin_token');
    client.setAccessToken(null);
    setToken(null);
  };

  const overviewQuery = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () =>
      client.get<{
        totalUsers: number;
        totalHairstyles: number;
        totalJobs: number;
        failedJobs: number;
        openReports: number;
      }>('/admin/overview'),
    enabled: !!token,
  });

  const catalogueQuery = useQuery({
    queryKey: ['admin-hairstyles'],
    queryFn: () => client.get<{ items: Array<Record<string, unknown>> }>('/admin/hairstyles'),
    enabled: !!token && (tab === 'catalogue' || tab === 'overview'),
  });

  const jobsQuery = useQuery({
    queryKey: ['admin-jobs'],
    queryFn: () => client.get<{ items: Array<Record<string, unknown>> }>('/admin/jobs'),
    enabled: !!token && tab === 'jobs',
  });

  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => client.get<{ items: Array<Record<string, unknown>> }>('/admin/users'),
    enabled: !!token && tab === 'users',
  });

  const reportsQuery = useQuery({
    queryKey: ['admin-reports'],
    queryFn: () => client.get<{ items: Array<Record<string, unknown>> }>('/admin/reports'),
    enabled: !!token && tab === 'reports',
  });

  const auditQuery = useQuery({
    queryKey: ['admin-audit'],
    queryFn: () => client.get<{ items: Array<Record<string, unknown>> }>('/admin/audit-logs'),
    enabled: !!token && tab === 'audit',
  });

  const createStyleMutation = useMutation({
    mutationFn: () =>
      client.post('/admin/hairstyles', {
        name: newName,
        slug: newSlug || newName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        description: newDesc || 'Curated studio hairstyle reference.',
        length: newLength,
        textures: [newTexture],
        styleCategories: [newStyleCategory],
        maintenance: newMaintenance,
        occasions: ['everyday', 'professional'],
        compatibleFaceShapes: ['oval', 'square', 'round'],
        referenceImageUrl: newImg,
        imageLicense: newLicense,
        imageSource: newSource,
        isPublished: true,
        isSampleCatalogue: true,
      }),
    onSuccess: () => {
      setNewName('');
      setNewSlug('');
      setNewDesc('');
      qc.invalidateQueries({ queryKey: ['admin-hairstyles'] });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  const togglePublishMutation = useMutation({
    mutationFn: ({ id, isPublished }: { id: string; isPublished: boolean }) =>
      client.patch(`/admin/hairstyles/${id}`, { isPublished: !isPublished }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-hairstyles'] }),
  });

  const deleteStyleMutation = useMutation({
    mutationFn: (id: string) => client.delete(`/admin/hairstyles/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-hairstyles'] });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  const resolveReportMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      client.patch(`/admin/reports/${id}`, { status, resolutionNote: 'Reviewed by admin' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-reports'] });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  if (!token) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-6">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-8 shadow-xl space-y-5"
        >
          <div>
            <h1 className="text-2xl font-bold text-white">StyleAI Admin Console</h1>
            <p className="text-sm text-slate-400 mt-1">
              Sign in with an administrator account to manage catalogue, AI jobs, and moderation.
            </p>
          </div>
          {loginError && (
            <div className="rounded-lg bg-red-950/60 border border-red-700 px-4 py-2 text-sm text-red-200">
              {loginError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white"
              required
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-lg bg-indigo-600 hover:bg-indigo-500 py-2.5 font-semibold text-white transition"
          >
            Sign In
          </button>
        </form>
      </div>
    );
  }

  const navItems: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
    { key: 'overview', label: 'Overview', icon: <Activity className="w-4 h-4" /> },
    { key: 'catalogue', label: 'Hairstyles', icon: <Scissors className="w-4 h-4" /> },
    { key: 'jobs', label: 'AI Jobs', icon: <Activity className="w-4 h-4" /> },
    { key: 'users', label: 'Users', icon: <Users className="w-4 h-4" /> },
    { key: 'reports', label: 'Moderation', icon: <ShieldAlert className="w-4 h-4" /> },
    { key: 'audit', label: 'Audit Logs', icon: <FileText className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen flex bg-slate-950 text-slate-100">
      <aside className="w-60 border-r border-slate-800 bg-slate-900 p-5 flex flex-col justify-between">
        <div>
          <div className="text-xl font-bold text-white mb-6">StyleAI Admin</div>
          <nav className="space-y-1">
            {navItems.map((n) => (
              <button
                key={n.key}
                onClick={() => setTab(n.key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                  tab === n.key
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                {n.icon}
                {n.label}
              </button>
            ))}
          </nav>
        </div>
        <button
          onClick={handleLogout}
          className="flex items-center gap-2 text-sm text-slate-400 hover:text-white px-3 py-2"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </aside>

      <main className="flex-1 p-8 overflow-y-auto">
        {tab === 'overview' && (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold">Platform Overview</h2>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              {[
                { label: 'Total Users', value: overviewQuery.data?.totalUsers ?? '—' },
                { label: 'Hairstyles', value: overviewQuery.data?.totalHairstyles ?? '—' },
                { label: 'AI Try-On Jobs', value: overviewQuery.data?.totalJobs ?? '—' },
                { label: 'Failed Jobs', value: overviewQuery.data?.failedJobs ?? '—' },
                { label: 'Open Reports', value: overviewQuery.data?.openReports ?? '—' },
              ].map((card) => (
                <div key={card.label} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
                  <div className="text-xs text-slate-400">{card.label}</div>
                  <div className="text-2xl font-bold mt-1">{card.value}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'catalogue' && (
          <div className="space-y-6">
            <h2 className="text-2xl font-bold">Hairstyle Catalogue Management</h2>
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                placeholder="Style name (e.g. Modern Taper)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              />
              <input
                placeholder="Slug (optional)"
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              />
              <select
                value={newLength}
                onChange={(e) => setNewLength(e.target.value as 'short' | 'medium' | 'long')}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="short">Short</option>
                <option value="medium">Medium</option>
                <option value="long">Long</option>
              </select>
              <select
                value={newMaintenance}
                onChange={(e) => setNewMaintenance(e.target.value as 'low' | 'medium' | 'high')}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="low">Low Maintenance</option>
                <option value="medium">Medium Maintenance</option>
                <option value="high">High Maintenance</option>
              </select>
              <select
                value={newStyleCategory}
                onChange={(e) => setNewStyleCategory(e.target.value as 'unisex' | 'masculine' | 'feminine')}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="unisex">Unisex</option>
                <option value="masculine">Masculine</option>
                <option value="feminine">Feminine</option>
              </select>
              <select
                value={newTexture}
                onChange={(e) => setNewTexture(e.target.value as 'straight' | 'wavy' | 'curly' | 'coily' | 'any')}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              >
                <option value="straight">Straight</option>
                <option value="wavy">Wavy</option>
                <option value="curly">Curly</option>
                <option value="coily">Coily</option>
                <option value="any">Any Texture</option>
              </select>
              <input
                placeholder="Image license"
                value={newLicense}
                onChange={(e) => setNewLicense(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              />
              <input
                placeholder="Image source (e.g. unsplash, studio)"
                value={newSource}
                onChange={(e) => setNewSource(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              />
              <input
                placeholder="Reference Image URL"
                value={newImg}
                onChange={(e) => setNewImg(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              />
              <input
                placeholder="Description"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              />
              <button
                onClick={() => createStyleMutation.mutate()}
                disabled={!newName}
                className="md:col-span-3 inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 py-2 text-sm font-semibold"
              >
                <Plus className="w-4 h-4" /> Add Hairstyle to Catalogue
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-800/70 text-slate-300">
                  <tr>
                    <th className="p-3">Name</th>
                    <th className="p-3">Length</th>
                    <th className="p-3">Style / Texture</th>
                    <th className="p-3">License</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {(catalogueQuery.data?.items ?? []).map((item) => {
                    const id = String(item.id);
                    const published = Boolean(item.isPublished);
                    const cats = Array.isArray(item.styleCategories) ? item.styleCategories.join(', ') : 'unisex';
                    const tex = Array.isArray(item.textures) ? item.textures.join(', ') : 'any';
                    return (
                      <tr key={id}>
                        <td className="p-3 font-medium">{String(item.name)}</td>
                        <td className="p-3 capitalize">{String(item.length)}</td>
                        <td className="p-3 text-xs capitalize">{cats} • {tex}</td>
                        <td className="p-3 text-xs text-slate-400">{String(item.imageLicense ?? '—')}</td>
                        <td className="p-3">
                          <button
                            onClick={() => togglePublishMutation.mutate({ id, isPublished: published })}
                            className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
                              published
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-700'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {published ? 'Published' : 'Unpublished'}
                          </button>
                        </td>
                        <td className="p-3 text-right">
                          <button
                            onClick={() => deleteStyleMutation.mutate(id)}
                            className="text-red-400 hover:text-red-300 p-1"
                            aria-label="Delete hairstyle"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'jobs' && (
          <div className="space-y-4">
            <h2 className="text-2xl font-bold">AI Job Health & Latency</h2>
            <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-800/70 text-slate-300">
                  <tr>
                    <th className="p-3">Job ID</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Model</th>
                    <th className="p-3">Latency</th>
                    <th className="p-3">Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {(jobsQuery.data?.items ?? []).map((j) => (
                    <tr key={String(j.id)}>
                      <td className="p-3 font-mono text-xs">{String(j.id).slice(0, 8)}…</td>
                      <td className="p-3">{String(j.type)}</td>
                      <td className="p-3">{String(j.status)}</td>
                      <td className="p-3 text-xs">{String(j.modelName)} ({String(j.modelVersion)})</td>
                      <td className="p-3">{j.processingMs ? `${j.processingMs} ms` : '—'}</td>
                      <td className="p-3 text-xs text-red-300">{j.errorMessage ? String(j.errorMessage) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="space-y-4">
            <h2 className="text-2xl font-bold">Users & Credits (Privacy-Safe Support View)</h2>
            <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-800/70 text-slate-300">
                  <tr>
                    <th className="p-3">Email</th>
                    <th className="p-3">Name</th>
                    <th className="p-3">Role</th>
                    <th className="p-3">Plan</th>
                    <th className="p-3">Credits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {(usersQuery.data?.items ?? []).map((u) => (
                    <tr key={String(u.id)}>
                      <td className="p-3">{String(u.email)}</td>
                      <td className="p-3">{String(u.displayName)}</td>
                      <td className="p-3">{String(u.role)}</td>
                      <td className="p-3">{String(u.plan ?? 'free')}</td>
                      <td className="p-3">{String(u.creditsBalance ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'reports' && (
          <div className="space-y-4">
            <h2 className="text-2xl font-bold">Community Moderation Reports</h2>
            <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-800/70 text-slate-300">
                  <tr>
                    <th className="p-3">Target</th>
                    <th className="p-3">Reason</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {(reportsQuery.data?.items ?? []).map((r) => {
                    const id = String(r.id);
                    return (
                      <tr key={id}>
                        <td className="p-3">{String(r.targetType)}</td>
                        <td className="p-3">{String(r.reason)}</td>
                        <td className="p-3">{String(r.status)}</td>
                        <td className="p-3 text-right space-x-2">
                          <button
                            onClick={() => resolveReportMutation.mutate({ id, status: 'resolved' })}
                            className="px-2 py-1 rounded bg-emerald-700 text-xs"
                          >
                            Resolve
                          </button>
                          <button
                            onClick={() => resolveReportMutation.mutate({ id, status: 'dismissed' })}
                            className="px-2 py-1 rounded bg-slate-700 text-xs"
                          >
                            Dismiss
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div className="space-y-4">
            <h2 className="text-2xl font-bold">Administrative Audit Logs</h2>
            <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-800/70 text-slate-300">
                  <tr>
                    <th className="p-3">Action</th>
                    <th className="p-3">Resource</th>
                    <th className="p-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {(auditQuery.data?.items ?? []).map((a) => (
                    <tr key={String(a.id)}>
                      <td className="p-3 font-mono text-xs">{String(a.action)}</td>
                      <td className="p-3">{String(a.resourceType)}</td>
                      <td className="p-3 text-xs text-slate-400">{String(a.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
