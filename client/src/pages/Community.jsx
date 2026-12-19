import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays, Camera, CheckCircle2, ChevronDown, ChevronUp, Heart, Image as ImageIcon,
  MapPin, MessageCircle, MessageSquare, Plus, RefreshCw, Search, Send, Sparkles,
  Tag, Trash2, Users, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import api from '../lib/api';
import { cn, dateFmt, timeAgo, timeFmt, titleCase, safeImageSrc } from '../lib/utils';
import {
  Avatar, Badge, Button, Card, EmptyState, Field, InfoBanner, Input, Modal,
  PageHeader, PageLoader, SearchInput, SectionHeader, Select, StatCard, Tabs, Textarea,
} from '../components/ui';

const categories = [
  { id: 'all', label: 'All posts' },
  { id: 'discussion', label: 'Discussions' },
  { id: 'marketplace', label: 'Marketplace' },
  { id: 'lost_found', label: 'Lost & found' },
  { id: 'event', label: 'Events' },
];

const categoryMeta = {
  discussion: { label: 'Discussion', variant: 'info', emoji: '💬' },
  marketplace: { label: 'Marketplace', variant: 'violet', emoji: '🛍️' },
  lost_found: { label: 'Lost & found', variant: 'warning', emoji: '🔎' },
  event: { label: 'Event', variant: 'brand', emoji: '🎉' },
};

const emptyPost = { title: '', content: '', category: 'discussion', price: '', item_type: '', image: '', is_pinned: false };

export default function Community() {
  const { user, toast, systemPulse } = useApp();
  const isManager = ['admin', 'committee'].includes(user?.role);
  const [posts, setPosts] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('feed');
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [tick, setTick] = useState(0);
  const [expanded, setExpanded] = useState(null);
  const [commentDraft, setCommentDraft] = useState({});
  const [busy, setBusy] = useState('');

  const [composeOpen, setComposeOpen] = useState(false);
  const [postForm, setPostForm] = useState(emptyPost);
  const [savingPost, setSavingPost] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);

  const [eventOpen, setEventOpen] = useState(false);
  const [eventForm, setEventForm] = useState({ title: '', description: '', event_date: '', start_time: '10:00', end_time: '12:00', venue: 'Clubhouse' });
  const [savingEvent, setSavingEvent] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (category !== 'all') params.set('category', category);
    if (debounced) params.set('q', debounced);
    try {
      const [feed, eventData] = await Promise.all([
        api.get(`/community/posts?${params.toString()}`),
        api.get('/community/events'),
      ]);
      setPosts(feed.posts || []);
      setEvents(eventData.events || []);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, debounced, tick]);

  useEffect(() => {
    load();
  }, [load, systemPulse]);

  const stats = useMemo(() => ({
    posts: posts.length,
    comments: posts.reduce((sum, p) => sum + Number(p.comment_count || 0), 0),
    likes: posts.reduce((sum, p) => sum + Number(p.likes || 0), 0),
    events: events.filter((e) => new Date(e.event_date) >= new Date(new Date().toDateString())).length,
  }), [posts, events]);

  const addImage = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImageBusy(true);
    try {
      const { resizeImage } = await import('../lib/utils');
      const image = await resizeImage(file, 900, 0.72);
      setPostForm((f) => ({ ...f, image }));
    } catch {
      toast('Could not process that image', 'error');
    } finally {
      setImageBusy(false);
      event.target.value = '';
    }
  };

  const createPost = async () => {
    if (!postForm.title.trim() || !postForm.content.trim()) {
      toast('Add a title and some content before posting', 'error');
      return;
    }
    setSavingPost(true);
    try {
      const result = await api.post('/community/posts', {
        ...postForm,
        title: postForm.title.trim(),
        content: postForm.content.trim(),
        price: postForm.price === '' ? null : Number(postForm.price),
      });
      toast(result.message || 'Posted to the community', 'success');
      setComposeOpen(false);
      setPostForm(emptyPost);
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingPost(false);
    }
  };

  const toggleLike = async (post) => {
    setBusy(`l-${post.id}`);
    setPosts((prev) => prev.map((p) => (p.id === post.id
      ? { ...p, likes: Number(p.likes) + (p.liked_by_me ? -1 : 1), liked_by_me: !p.liked_by_me }
      : p)));
    try {
      const result = await api.post(`/community/posts/${post.id}/like`);
      setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, likes: result.likes, liked_by_me: result.liked_by_me } : p)));
    } catch (err) {
      toast(err.message, 'error');
      setTick((t) => t + 1);
    } finally {
      setBusy('');
    }
  };

  const addComment = async (post) => {
    const content = (commentDraft[post.id] || '').trim();
    if (!content) return;
    setBusy(`c-${post.id}`);
    try {
      const result = await api.post(`/community/posts/${post.id}/comments`, { content });
      setPosts((prev) => prev.map((p) => (p.id === post.id
        ? { ...p, comments: [...(p.comments || []), result.comment], comment_count: Number(p.comment_count || 0) + 1 }
        : p)));
      setCommentDraft((d) => ({ ...d, [post.id]: '' }));
      toast('Comment added', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const removePost = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const result = await api.delete(`/community/posts/${deleteTarget.id}`);
      toast(result.message || 'Post deleted', 'info');
      setPosts((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const toggleRsvp = async (event) => {
    setBusy(`e-${event.id}`);
    try {
      const result = await api.post(`/community/events/${event.id}/rsvp`);
      setEvents((prev) => prev.map((e) => (e.id === event.id
        ? { ...e, my_rsvp: result.rsvp ? 1 : 0, rsvp_count: Number(e.rsvp_count) + (result.rsvp ? 1 : -1) }
        : e)));
      toast(result.message, 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const createEvent = async () => {
    if (!eventForm.title.trim() || !eventForm.event_date) {
      toast('Add an event title and date', 'error');
      return;
    }
    setSavingEvent(true);
    try {
      const result = await api.post('/community/events', eventForm);
      toast(result.message || 'Event created', 'success');
      setEventOpen(false);
      setEventForm({ title: '', description: '', event_date: '', start_time: '10:00', end_time: '12:00', venue: 'Clubhouse' });
      setTick((t) => t + 1);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSavingEvent(false);
    }
  };

  if (loading) return <PageLoader rows={3} />;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Neighbourhood network"
        title="Community Hub"
        description="Share updates, sell or lend items, find lost belongings and RSVP to society events — all inside your verified community."
        actions={
          <>
            {isManager ? <Button variant="secondary" icon={CalendarDays} onClick={() => setEventOpen(true)}>Host event</Button> : null}
            <Button icon={Plus} onClick={() => { setPostForm(emptyPost); setComposeOpen(true); }}>Create post</Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active posts" value={stats.posts} icon={MessageSquare} accent="brand" sub="Across all community boards" />
        <StatCard label="Conversations" value={stats.comments} icon={MessageCircle} accent="sky" sub="Comments from neighbours" />
        <StatCard label="Appreciations" value={stats.likes} icon={Heart} accent="rose" sub="Likes across the community" />
        <StatCard label="Upcoming events" value={stats.events} icon={CalendarDays} accent="violet" sub="RSVP to reserve your spot" />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          tabs={[
            { id: 'feed', label: 'Community feed', count: posts.length },
            { id: 'events', label: 'Events', count: events.length },
          ]}
          active={tab}
          onChange={setTab}
          className="w-fit"
        />
        {tab === 'feed' ? (
          <div className="flex flex-wrap items-center gap-2">
            <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 w-[150px]">
              {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>
            <SearchInput value={search} onChange={setSearch} placeholder="Search the community..." className="w-full sm:w-64" />
            <button onClick={() => setTick((t) => t + 1)} className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-50" title="Refresh">
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        ) : null}
      </div>

      {tab === 'feed' ? (
        <div className="grid gap-5 xl:grid-cols-[1fr_290px]">
          <div className="space-y-4">
            {posts.length === 0 ? (
              <Card>
                <EmptyState
                  icon={MessageSquare}
                  title="No posts yet"
                  message={search ? 'Try a different search or category.' : 'Start the conversation — share news, ask a question or list something in the marketplace.'}
                  action={<Button size="sm" variant="soft" icon={Plus} onClick={() => setComposeOpen(true)}>Create the first post</Button>}
                />
              </Card>
            ) : posts.map((post) => {
              const meta = categoryMeta[post.category] || categoryMeta.discussion;
              const isOpen = expanded === post.id;
              const canDelete = post.user_id === user?.id || isManager;
              const postImage = safeImageSrc(post.image);
              return (
                <Card key={post.id} className="overflow-hidden">
                  {post.is_pinned ? (
                    <div className="flex items-center gap-1.5 border-b border-amber-100 bg-amber-50/70 px-4 py-1.5 text-[9.5px] font-bold uppercase tracking-wider text-amber-700">
                      <Sparkles className="h-3 w-3" /> Pinned by the committee
                    </div>
                  ) : null}
                  <div className="p-4 sm:p-5">
                    <div className="flex items-start gap-3">
                      <Avatar name={post.user_name} src={post.avatar} size="md" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="text-[12.5px] font-extrabold text-slate-900">{post.user_name}</p>
                          {post.flat ? <Badge variant="neutral">{post.flat}</Badge> : null}
                          <Badge variant={meta.variant}>{meta.emoji} {meta.label}</Badge>
                        </div>
                        <p className="mt-0.5 text-[9.5px] font-medium text-slate-400">{titleCase(post.user_role)} · {timeAgo(post.created_at)}</p>
                      </div>
                      {canDelete ? (
                        <button onClick={() => setDeleteTarget(post)} className="rounded-lg p-1.5 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600" title="Delete post">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>

                    <div className="mt-3">
                      <h3 className="text-[15px] font-bold leading-snug text-slate-900">{post.title}</h3>
                      <p className={cn('mt-1 whitespace-pre-wrap text-[12px] leading-relaxed text-slate-600', !isOpen && 'line-clamp-4')}>{post.content}</p>
                      {post.content?.length > 260 ? (
                        <button onClick={() => setExpanded(isOpen ? null : post.id)} className="mt-1 flex items-center gap-1 text-[10.5px] font-bold text-brand-700 hover:text-brand-900">
                          {isOpen ? <>Show less <ChevronUp className="h-3 w-3" /></> : <>Read more <ChevronDown className="h-3 w-3" /></>}
                        </button>
                      ) : null}
                    </div>

                    {postImage ? (
                      <div className="mt-3 overflow-hidden rounded-xl border border-slate-100">
                        <img src={postImage} alt={post.title} className="max-h-80 w-full object-cover" />
                      </div>
                    ) : null}

                    {post.category === 'marketplace' && post.price != null ? (
                      <div className="mt-3 flex items-center justify-between rounded-xl border border-violet-100 bg-violet-50/50 px-3.5 py-2.5">
                        <div className="flex items-center gap-2">
                          <Tag className="h-4 w-4 text-violet-600" />
                          <p className="text-[12px] font-bold text-violet-900">₹{Number(post.price).toLocaleString('en-IN')}</p>
                          {post.item_type ? <span className="text-[10px] text-violet-600">· {post.item_type}</span> : null}
                        </div>
                        <span className="text-[9.5px] font-semibold text-violet-600">Contact the seller in comments</span>
                      </div>
                    ) : null}

                    <div className="mt-3 flex items-center gap-1.5 border-t border-slate-100 pt-3">
                      <button
                        onClick={() => toggleLike(post)}
                        disabled={busy === `l-${post.id}`}
                        className={cn(
                          'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10.5px] font-bold transition',
                          post.liked_by_me ? 'bg-rose-50 text-rose-600' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                        )}
                      >
                        <Heart className={cn('h-3.5 w-3.5', post.liked_by_me && 'fill-rose-500')} /> {post.likes || 0}
                      </button>
                      <button
                        onClick={() => setExpanded(isOpen ? null : post.id)}
                        className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10.5px] font-bold text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
                      >
                        <MessageCircle className="h-3.5 w-3.5" /> {post.comment_count || 0} comments
                      </button>
                    </div>

                    {isOpen ? (
                      <div className="mt-3 space-y-3 rounded-xl bg-slate-50/70 p-3">
                        {(post.comments || []).length === 0 ? (
                          <p className="text-[10.5px] text-slate-400">No comments yet — be the first to reply.</p>
                        ) : (post.comments || []).map((comment) => (
                          <div key={comment.id} className="flex items-start gap-2.5">
                            <Avatar name={comment.user_name} src={comment.avatar} size="xs" />
                            <div className="min-w-0 flex-1 rounded-xl bg-white px-3 py-2 shadow-sm">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-[10.5px] font-bold text-slate-800">{comment.user_name}</p>
                                {comment.flat ? <span className="text-[8.5px] font-semibold text-slate-400">{comment.flat}</span> : null}
                                <span className="text-[8.5px] text-slate-400">· {timeAgo(comment.created_at)}</span>
                              </div>
                              <p className="mt-0.5 whitespace-pre-wrap text-[10.5px] leading-relaxed text-slate-600">{comment.content}</p>
                            </div>
                          </div>
                        ))}
                        <div className="flex gap-2">
                          <input
                            className="input h-9 flex-1 bg-white text-[11px]"
                            placeholder="Write a friendly reply..."
                            value={commentDraft[post.id] || ''}
                            onChange={(e) => setCommentDraft((d) => ({ ...d, [post.id]: e.target.value }))}
                            onKeyDown={(e) => { if (e.key === 'Enter') addComment(post); }}
                          />
                          <Button size="sm" icon={Send} loading={busy === `c-${post.id}`} onClick={() => addComment(post)}>Reply</Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </Card>
              );
            })}
          </div>

          <div className="space-y-4">
            <Card className="card-pad">
              <SectionHeader title="House rules" subtitle="Keep the community kind" />
              <div className="space-y-2.5">
                {[
                  'Be respectful. Disagreements are fine, rudeness is not.',
                  'Use the marketplace only for genuine personal listings.',
                  'Verify items before paying anyone you do not know.',
                  'Do not share personal phone numbers in public comments.',
                  'Report suspicious activity to security immediately.',
                ].map((rule) => (
                  <div key={rule} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" />
                    <p className="text-[10.5px] leading-relaxed text-slate-500">{rule}</p>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="card-pad">
              <SectionHeader title="Popular boards" />
              <div className="space-y-1.5">
                {categories.filter((c) => c.id !== 'all').map((c) => {
                  const meta = categoryMeta[c.id];
                  const count = posts.filter((p) => p.category === c.id).length;
                  return (
                    <button
                      key={c.id}
                      onClick={() => { setCategory(c.id); setTab('feed'); }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition',
                        category === c.id ? 'bg-brand-50 text-brand-900' : 'hover:bg-slate-50'
                      )}
                    >
                      <span className="flex items-center gap-2 text-[11.5px] font-semibold"><span>{meta.emoji}</span> {meta.label}</span>
                      <span className="text-[10px] font-bold text-slate-400">{count}</span>
                    </button>
                  );
                })}
              </div>
            </Card>

            <Card className="card-pad">
              <SectionHeader title="Next up" subtitle="Society events" />
              {events.length === 0 ? (
                <p className="text-[10.5px] text-slate-400">No upcoming events yet.</p>
              ) : events.slice(0, 3).map((event) => (
                <div key={event.id} className="flex items-center gap-2.5 border-b border-slate-50 py-2 last:border-0">
                  <div className="flex h-9 w-9 flex-col items-center justify-center rounded-lg bg-brand-50 text-brand-800">
                    <span className="text-[8px] font-bold uppercase leading-none">{new Date(event.event_date).toLocaleDateString('en-IN', { month: 'short' })}</span>
                    <span className="text-[13px] font-extrabold leading-none">{new Date(event.event_date).getDate()}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[10.5px] font-bold text-slate-700">{event.title}</p>
                    <p className="text-[8.5px] text-slate-400">{event.start_time} · {event.venue}</p>
                  </div>
                  <button onClick={() => setTab('events')} className="text-[9px] font-bold text-brand-700 hover:underline">View</button>
                </div>
              ))}
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {events.length === 0 ? (
            <Card className="md:col-span-2 xl:col-span-3">
              <EmptyState icon={CalendarDays} title="No events scheduled" message="The committee has not announced any upcoming events yet." />
            </Card>
          ) : events.map((event) => {
            const isPast = new Date(event.event_date) < new Date(new Date().toDateString());
            return (
              <Card key={event.id} className="overflow-hidden" hover>
                <div className="relative h-24 bg-gradient-to-br from-violet-500 via-purple-600 to-fuchsia-700 p-4 text-white">
                  <div className="pointer-events-none absolute -right-4 -top-5 opacity-20"><CalendarDays className="h-24 w-24" /></div>
                  <div className="relative flex items-start justify-between">
                    <div className="flex h-11 w-11 flex-col items-center justify-center rounded-xl bg-white/15 backdrop-blur">
                      <span className="text-[8px] font-bold uppercase leading-none">{new Date(event.event_date).toLocaleDateString('en-IN', { month: 'short' })}</span>
                      <span className="text-base font-extrabold leading-tight">{new Date(event.event_date).getDate()}</span>
                    </div>
                    <Badge className="border-white/20 bg-white/15 text-white">{event.rsvp_count || 0} going</Badge>
                  </div>
                  <p className="relative mt-2 text-[14px] font-extrabold">{event.title}</p>
                </div>
                <div className="p-4">
                  <p className="line-clamp-2 min-h-[30px] text-[10.5px] leading-relaxed text-slate-500">{event.description || 'Join your neighbours for this community event.'}</p>
                  <div className="mt-2.5 space-y-1 text-[9.5px] text-slate-500">
                    <p className="flex items-center gap-1.5"><CalendarDays className="h-3 w-3 text-slate-400" /> {dateFmt(event.event_date, 'long')} · {timeFmt(`2000-01-01T${event.start_time}`)}–{timeFmt(`2000-01-01T${event.end_time}`)}</p>
                    <p className="flex items-center gap-1.5"><MapPin className="h-3 w-3 text-slate-400" /> {event.venue}</p>
                    <p className="flex items-center gap-1.5"><Users className="h-3 w-3 text-slate-400" /> Hosted by {event.created_by_name || 'Society committee'}</p>
                  </div>
                  <Button
                    className="mt-3 w-full"
                    size="sm"
                    variant={event.my_rsvp ? 'secondary' : 'primary'}
                    icon={event.my_rsvp ? CheckCircle2 : CalendarDays}
                    loading={busy === `e-${event.id}`}
                    disabled={isPast}
                    onClick={() => toggleRsvp(event)}
                  >
                    {isPast ? 'Event ended' : event.my_rsvp ? "You're going · Cancel RSVP" : 'RSVP for this event'}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create post */}
      <Modal
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        title="Create a community post"
        description="Only verified residents of your society can see this post."
        icon={MessageSquare}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setComposeOpen(false)}>Cancel</Button>
            <Button loading={savingPost} onClick={createPost} icon={Send}>Publish post</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Title" required maxLength={120} placeholder="e.g. Badminton partner wanted on weekends" value={postForm.title} onChange={(e) => setPostForm((f) => ({ ...f, title: e.target.value }))} />
          <Textarea label="What would you like to share?" required rows={5} maxLength={2000} placeholder="Add the details your neighbours need to know..." value={postForm.content} onChange={(e) => setPostForm((f) => ({ ...f, content: e.target.value }))} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Board" value={postForm.category} onChange={(e) => setPostForm((f) => ({ ...f, category: e.target.value }))}>
              {categories.filter((c) => c.id !== 'all').map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>
            {isManager ? (
              <Field label="Promotion">
                <label className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3.5">
                  <input type="checkbox" checked={postForm.is_pinned} onChange={(e) => setPostForm((f) => ({ ...f, is_pinned: e.target.checked }))} className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                  <span className="text-[11.5px] font-semibold text-slate-700">Pin to top</span>
                </label>
              </Field>
            ) : null}
          </div>

          {postForm.category === 'marketplace' ? (
            <div className="grid gap-4 rounded-xl border border-violet-100 bg-violet-50/40 p-3 sm:grid-cols-2">
              <Input label="Price (₹)" type="number" min="0" placeholder="0" value={postForm.price} onChange={(e) => setPostForm((f) => ({ ...f, price: e.target.value }))} />
              <Input label="Item type" placeholder="e.g. Furniture, cycle, books" value={postForm.item_type} onChange={(e) => setPostForm((f) => ({ ...f, item_type: e.target.value }))} />
            </div>
          ) : null}

          <div>
            <p className="label">Photo (optional)</p>
            {postForm.image ? (
              <div className="relative w-fit overflow-hidden rounded-xl border border-slate-200">
                <img src={safeImageSrc(postForm.image)} alt="Post attachment" className="h-36 w-56 object-cover" />
                <button type="button" onClick={() => setPostForm((f) => ({ ...f, image: '' }))} className="absolute right-1.5 top-1.5 rounded-full bg-white/90 p-1 text-slate-600 shadow hover:text-rose-600">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-4 py-4 text-[11px] font-semibold text-slate-500 transition hover:border-brand-300 hover:bg-brand-50/30">
                {imageBusy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                {imageBusy ? 'Processing image...' : 'Attach a photo'}
                <input type="file" accept="image/*" className="hidden" onChange={addImage} disabled={imageBusy} />
              </label>
            )}
          </div>

          <InfoBanner tone="success" title="Verified community">
            Everyone here is a verified resident, tenant or committee member of {user?.society_name || 'your society'}. Be kind and keep personal contact details out of public posts.
          </InfoBanner>
        </div>
      </Modal>

      {/* Create event */}
      <Modal
        open={eventOpen}
        onClose={() => setEventOpen(false)}
        title="Host a community event"
        description="All residents receive an in-app notification and can RSVP instantly."
        icon={CalendarDays}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEventOpen(false)}>Cancel</Button>
            <Button loading={savingEvent} onClick={createEvent}>Publish event</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Event title" required placeholder="e.g. Sunday community yoga" value={eventForm.title} onChange={(e) => setEventForm((f) => ({ ...f, title: e.target.value }))} />
          <Textarea label="Description" rows={3} placeholder="What should residents expect?" value={eventForm.description} onChange={(e) => setEventForm((f) => ({ ...f, description: e.target.value }))} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Event date" required>
              <input type="date" className="input" min={new Date().toISOString().slice(0, 10)} value={eventForm.event_date} onChange={(e) => setEventForm((f) => ({ ...f, event_date: e.target.value }))} />
            </Field>
            <Input label="Venue" placeholder="Clubhouse" value={eventForm.venue} onChange={(e) => setEventForm((f) => ({ ...f, venue: e.target.value }))} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start time"><input type="time" className="input" value={eventForm.start_time} onChange={(e) => setEventForm((f) => ({ ...f, start_time: e.target.value }))} /></Field>
            <Field label="End time"><input type="time" className="input" value={eventForm.end_time} onChange={(e) => setEventForm((f) => ({ ...f, end_time: e.target.value }))} /></Field>
          </div>
        </div>
      </Modal>

      {/* Delete post */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete this post?"
        description={deleteTarget?.title}
        icon={Trash2}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>Keep post</Button>
            <Button variant="danger" loading={deleting} onClick={removePost}>Delete post</Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-slate-600">The post and all its comments will disappear from the community feed. This action is logged in the audit trail.</p>
      </Modal>
    </div>
  );
}
