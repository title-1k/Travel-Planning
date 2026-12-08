import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  Calendar,
  CopyPlus,
  Edit3,
  FolderOpen,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { ShareTripModal } from './components/ShareTripModal';
import { StopModal } from './components/StopModal';
import { TimetableView } from './components/TimetableView';
import { TripMapPanel, type MapStopItem } from './components/TripMapPanel';
import { TripModal } from './components/TripModal';
import { auth, normalizeEmail, signInWithGoogle, signOutAccount } from './lib/firebase';
import {
  addTripStop,
  cloneSharedTripToUser,
  createTrip,
  deleteTrip,
  deleteTripStop,
  fetchSharedTripSnapshot,
  publishOrSyncShareLink,
  subscribeOwnedTrips,
  subscribeSharedTrips,
  subscribeTripStops,
  syncUserProfile,
  updateTripCollaborators,
  updateTripDetails,
  updateTripStop,
  type CreateTripInput,
  type UpsertStopInput,
} from './services/tripService';
import {
  COVER_IMAGES,
  type SharedTrip,
  type SharedTripStop,
  type Trip,
  type TripStop,
} from './types/trip';

const GOOGLE_MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string) || '';

function formatDateRange(start: string, end: string): string {
  const s = new Date(`${start}T00:00:00`);
  const e = new Date(`${end}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${start} – ${end}`;
  }
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return `${fmt.format(s)} – ${fmt.format(e)}`;
}

function WorkspaceApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const [ownedTrips, setOwnedTrips] = useState<Trip[]>([]);
  const [sharedTrips, setSharedTrips] = useState<Trip[]>([]);
  const [tripsLoaded, setTripsLoaded] = useState(false);
  const [activeCollectionTab, setActiveCollectionTab] = useState<'mine' | 'shared'>('mine');
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);

  const [stops, setStops] = useState<TripStop[]>([]);
  const [selectedDay, setSelectedDay] = useState<number | 'all'>('all');
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [timetableViewMode, setTimetableViewMode] = useState<'cards' | 'matrix'>('cards');
  const [mobileFocusPane, setMobileFocusPane] = useState<'timetable' | 'map'>('timetable');

  // Shared link view (?share=...)
  const [incomingShareId, setIncomingShareId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share');
  });
  const [sharedSnapshot, setSharedSnapshot] = useState<{
    trip: SharedTrip;
    stops: SharedTripStop[];
  } | null>(null);
  const [shareLoadError, setShareLoadError] = useState<string | null>(null);
  const [isCloningShare, setIsCloningShare] = useState(false);

  // Modals
  const [tripModalOpen, setTripModalOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null);
  const [stopModalOpen, setStopModalOpen] = useState(false);
  const [stopModalDefaultDay, setStopModalDefaultDay] = useState(1);
  const [editingStop, setEditingStop] = useState<TripStop | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [confirmDeleteTrip, setConfirmDeleteTrip] = useState(false);

  // Listen for Google Maps Demo Key quota exceeded events
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        void syncUserProfile(currentUser);
      } else {
        setOwnedTrips([]);
        setSharedTrips([]);
        setStops([]);
        setSelectedTripId(null);
        setTripsLoaded(false);
      }
    });
    return unsubscribe;
  }, []);

  // Load owned & shared trips when signed in
  const userUid = user?.uid ?? null;
  const userEmail = user?.email ? normalizeEmail(user.email) : null;

  useEffect(() => {
    if (!authReady || !userUid || !userEmail) return;

    let ownedReady = false;
    let sharedReady = false;

    const unsubOwned = subscribeOwnedTrips(
      userUid,
      (list) => {
        setOwnedTrips(list);
        ownedReady = true;
        if (ownedReady && sharedReady) setTripsLoaded(true);
      },
      (err) => {
        console.error(err);
        setTripsLoaded(true);
      }
    );

    const unsubShared = subscribeSharedTrips(
      userEmail,
      (list) => {
        setSharedTrips(list);
        sharedReady = true;
        if (ownedReady && sharedReady) setTripsLoaded(true);
      },
      (err) => {
        console.error(err);
        setTripsLoaded(true);
      }
    );

    return () => {
      unsubOwned();
      unsubShared();
    };
  }, [authReady, userUid, userEmail]);

  // Load ?share= snapshot when signed in
  useEffect(() => {
    if (!authReady || !userUid || !incomingShareId) {
      setSharedSnapshot(null);
      return;
    }

    let cancelled = false;
    setShareLoadError(null);
    fetchSharedTripSnapshot(incomingShareId)
      .then((res) => {
        if (cancelled) return;
        if (!res.trip) {
          setShareLoadError('This shared trip link is inactive or no longer exists.');
          setSharedSnapshot(null);
        } else {
          setSharedSnapshot({ trip: res.trip, stops: res.stops });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setShareLoadError(
          err instanceof Error ? err.message : 'Unable to open shared trip.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, userUid, incomingShareId]);

  const allUserTrips = useMemo(() => {
    return activeCollectionTab === 'mine' ? ownedTrips : sharedTrips;
  }, [activeCollectionTab, ownedTrips, sharedTrips]);

  // Auto-select a trip when trips load
  useEffect(() => {
    if (incomingShareId) return;
    if (selectedTripId) {
      const existsInAll =
        ownedTrips.some((t) => t.id === selectedTripId) ||
        sharedTrips.some((t) => t.id === selectedTripId);
      if (existsInAll) return;
    }
    if (allUserTrips.length > 0) {
      setSelectedTripId(allUserTrips[0].id);
    } else if (ownedTrips.length > 0) {
      setSelectedTripId(ownedTrips[0].id);
    } else if (sharedTrips.length > 0) {
      setSelectedTripId(sharedTrips[0].id);
    } else {
      setSelectedTripId(null);
    }
  }, [incomingShareId, selectedTripId, allUserTrips, ownedTrips, sharedTrips]);

  const activeTrip: Trip | null = useMemo(() => {
    if (!selectedTripId) return null;
    return (
      ownedTrips.find((t) => t.id === selectedTripId) ??
      sharedTrips.find((t) => t.id === selectedTripId) ??
      null
    );
  }, [selectedTripId, ownedTrips, sharedTrips]);

  // Subscribe to stops for activeTrip
  const activeTripId = activeTrip?.id ?? null;
  useEffect(() => {
    if (!authReady || !userUid || !activeTripId || incomingShareId) {
      setStops([]);
      return;
    }
    const unsub = subscribeTripStops(
      activeTripId,
      (nextStops) => setStops(nextStops),
      (err) => console.error(err)
    );
    return unsub;
  }, [authReady, userUid, activeTripId, incomingShareId]);

  // Reset day & stop selection when switching trips
  useEffect(() => {
    setSelectedDay('all');
    setSelectedStopId(null);
    setConfirmDeleteTrip(false);
  }, [activeTripId, incomingShareId]);

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In did not complete.'
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutAccount();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveTrip = async (input: CreateTripInput) => {
    if (!user) return;
    if (editingTrip) {
      await updateTripDetails(editingTrip.id, input);
    } else {
      const newId = await createTrip(user, input);
      setActiveCollectionTab('mine');
      setSelectedTripId(newId);
    }
  };

  const handleDeleteTrip = async () => {
    if (!activeTrip) return;
    await deleteTrip(activeTrip.id, stops, activeTrip.shareId);
    setConfirmDeleteTrip(false);
    setSelectedTripId(null);
  };

  const handleSaveStop = async (input: UpsertStopInput) => {
    if (!user || !activeTrip) return;
    if (editingStop) {
      await updateTripStop(activeTrip.id, editingStop.id, input);
    } else {
      const stopId = await addTripStop(activeTrip.id, user.uid, input);
      setSelectedDay(input.dayNumber);
      setSelectedStopId(stopId);
    }
  };

  const handleDeleteStop = async (stop: MapStopItem) => {
    if (!activeTrip) return;
    await deleteTripStop(activeTrip.id, stop.id);
    if (selectedStopId === stop.id) {
      setSelectedStopId(null);
    }
  };

  const handleCloneSharedTrip = async () => {
    if (!user || !sharedSnapshot) return;
    setIsCloningShare(true);
    try {
      const newTripId = await cloneSharedTripToUser(
        user,
        sharedSnapshot.trip,
        sharedSnapshot.stops
      );
      window.history.replaceState({}, '', window.location.pathname);
      setIncomingShareId(null);
      setSharedSnapshot(null);
      setActiveCollectionTab('mine');
      setSelectedTripId(newTripId);
    } finally {
      setIsCloningShare(false);
    }
  };

  const exitSharedLinkView = () => {
    window.history.replaceState({}, '', window.location.pathname);
    setIncomingShareId(null);
    setSharedSnapshot(null);
    setShareLoadError(null);
  };

  // Active role calculation
  const isOwner = Boolean(activeTrip && user && activeTrip.ownerUid === user.uid);
  const isEditor = Boolean(
    activeTrip &&
      userEmail &&
      (isOwner || activeTrip.editorEmails.includes(userEmail))
  );

  // Map stops source (either live activeTrip stops or shared link snapshot stops)
  const displayedStops: MapStopItem[] = useMemo(() => {
    const source = incomingShareId && sharedSnapshot ? sharedSnapshot.stops : stops;
    if (selectedDay === 'all') return source;
    return source.filter((s) => s.dayNumber === selectedDay);
  }, [incomingShareId, sharedSnapshot, stops, selectedDay]);

  const allSourceStops: MapStopItem[] = useMemo(() => {
    return incomingShareId && sharedSnapshot ? sharedSnapshot.stops : stops;
  }, [incomingShareId, sharedSnapshot, stops]);

  const activeDayLabel =
    selectedDay === 'all' ? 'All Days' : `Day ${selectedDay}`;

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900 flex flex-col">
      {/* Mandatory Demo Key Quota Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Strict 3-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href={window.location.pathname}
            onClick={(e) => {
              e.preventDefault();
              exitSharedLinkView();
            }}
            className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Meridian
          </a>

          {/* Zone 2: 4 Concise Nav Links */}
          {user ? (
            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
              <button
                type="button"
                onClick={() => {
                  exitSharedLinkView();
                  setActiveCollectionTab('mine');
                }}
                className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
                  !incomingShareId && activeCollectionTab === 'mine'
                    ? 'text-slate-900 border-blue-700'
                    : 'border-transparent'
                }`}
              >
                My Trips ({ownedTrips.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  exitSharedLinkView();
                  setActiveCollectionTab('shared');
                }}
                className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
                  !incomingShareId && activeCollectionTab === 'shared'
                    ? 'text-slate-900 border-blue-700'
                    : 'border-transparent'
                }`}
              >
                Shared With Me ({sharedTrips.length})
              </button>
              <button
                type="button"
                onClick={() => setMobileFocusPane('timetable')}
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent"
              >
                Timetable
              </button>
              <button
                type="button"
                onClick={() => setMobileFocusPane('map')}
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent"
              >
                Place Map
              </button>
            </nav>
          ) : (
            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
              <a
                href="#places-feature"
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Places &amp; Photos
              </a>
              <a
                href="#timetable-feature"
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Timetable
              </a>
              <a
                href="#sharing-feature"
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Google Sharing
              </a>
              <a
                href="#presets-gallery"
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Destinations
              </a>
            </nav>
          )}

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setEditingTrip(null);
                  setTripModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>New Trip</span>
              </button>
            ) : (
              <GoogleSignInButton
                onClick={() => void handleSignIn()}
                disabled={authBusy}
                compact
              />
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      {!authReady ? (
        <main className="flex-1 flex items-center justify-center p-8">
          <div className="text-sm text-slate-500">Loading workspace…</div>
        </main>
      ) : !user ? (
        /* Signed-Out Editorial Landing Page */
        <main className="flex-1">
          <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <div className="text-xs font-medium text-blue-700 mb-3">
                  Google-Synced Trip Workspace
                </div>
                <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] text-balance">
                  Plan every stop with real photos, map pins, and a clear timetable.
                </h1>
                <p className="mt-5 text-base text-slate-600 leading-relaxed max-w-xl">
                  Search destinations on Google Maps, attach place photography and exact coordinates to each time slot, save everything to your Google account, and collaborate across accounts.
                </p>

                {incomingShareId && (
                  <div className="mt-5 p-4 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900">
                    Sign in with your Google account below to view and save the shared trip link.
                  </div>
                )}

                {authError && (
                  <div className="mt-4 p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                    {authError}
                  </div>
                )}

                <div className="mt-7 flex flex-wrap items-center gap-4">
                  <GoogleSignInButton
                    onClick={() => void handleSignIn()}
                    disabled={authBusy}
                    label={authBusy ? 'Connecting…' : 'Sign in with Google'}
                  />
                  <span className="text-xs text-slate-500">
                    Open your saved trips on any device or share with collaborators.
                  </span>
                </div>
              </div>

              <div id="presets-gallery" className="lg:col-span-6">
                <div className="h-full min-h-[340px] rounded-xl overflow-hidden border border-slate-200 bg-white grid grid-cols-2 gap-1 p-1">
                  <div className="relative overflow-hidden rounded-lg">
                    <img
                      src={COVER_IMAGES.kyoto.src}
                      alt={COVER_IMAGES.kyoto.alt}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="relative overflow-hidden rounded-lg">
                    <img
                      src={COVER_IMAGES.coast.src}
                      alt={COVER_IMAGES.coast.alt}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="relative overflow-hidden rounded-lg">
                    <img
                      src={COVER_IMAGES.alpine.src}
                      alt={COVER_IMAGES.alpine.alt}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="relative overflow-hidden rounded-lg">
                    <img
                      src={COVER_IMAGES.city.src}
                      alt={COVER_IMAGES.city.alt}
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 3 Core Workflow Pillars */}
            <div
              id="places-feature"
              className="mt-14 pt-10 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-8"
            >
              <div id="timetable-feature">
                <div className="font-mono text-xs font-semibold text-blue-700 mb-2">
                  01. Timetable &amp; Schedule
                </div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Day-by-day chronological planning
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Organize multi-day itineraries with exact start/end times, duration calculations, category tags, and a compact full-trip timetable grid.
                </p>
              </div>
              <div>
                <div className="font-mono text-xs font-semibold text-blue-700 mb-2">
                  02. Place Photos &amp; Coordinates
                </div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Live Google Maps pins &amp; galleries
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Autocomplete any landmark or restaurant to pull real place photos, street addresses, map markers, and driving routes between stops.
                </p>
              </div>
              <div id="sharing-feature">
                <div className="font-mono text-xs font-semibold text-blue-700 mb-2">
                  03. Google Account Sync &amp; Sharing
                </div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Open and co-edit across accounts
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Trips save directly to your Google account. Invite other Google emails as Editors or Viewers, or generate a shareable link to clone into another account.
                </p>
              </div>
            </div>
          </section>
        </main>
      ) : (
        /* Signed-In Workspace */
        <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row gap-6">
          {/* Left Sidebar (Account & Trip Switcher) */}
          <aside className="w-full lg:w-[270px] shrink-0 space-y-5">
            {/* Google Account Box */}
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="flex items-center gap-3">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Account avatar'}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full border border-slate-200 shrink-0 object-cover"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-blue-700 text-white flex items-center justify-center text-sm font-semibold shrink-0">
                    {(user.displayName || user.email || 'T')[0].toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {user.displayName || 'Google User'}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{user.email}</div>
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  disabled={authBusy}
                  className="inline-flex items-center gap-1.5 text-blue-700 hover:text-blue-800 font-medium whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Switch Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={authBusy}
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 font-medium whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>

            {/* Mobile Collection Switcher */}
            <div className="flex md:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  exitSharedLinkView();
                  setActiveCollectionTab('mine');
                }}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  !incomingShareId && activeCollectionTab === 'mine'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                My Trips ({ownedTrips.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  exitSharedLinkView();
                  setActiveCollectionTab('shared');
                }}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                  !incomingShareId && activeCollectionTab === 'shared'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Shared ({sharedTrips.length})
              </button>
            </div>

            {/* Trips List */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-800">
                  {activeCollectionTab === 'mine' ? 'Saved Trips' : 'Shared With Me'}
                </h2>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {allUserTrips.length}
                </span>
              </div>

              {!tripsLoaded ? (
                <div className="p-4 space-y-2.5">
                  <div className="h-12 rounded-lg bg-slate-100 animate-pulse" />
                  <div className="h-12 rounded-lg bg-slate-100 animate-pulse" />
                </div>
              ) : allUserTrips.length === 0 ? (
                <div className="p-5 text-center">
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {activeCollectionTab === 'mine'
                      ? 'Create a trip to save timetables and places to your Google account.'
                      : 'Trips shared with your Google email address will appear here.'}
                  </p>
                  {activeCollectionTab === 'mine' && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTrip(null);
                        setTripModalOpen(true);
                      }}
                      className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Trip</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                  {allUserTrips.map((trip) => {
                    const isSelected = !incomingShareId && selectedTripId === trip.id;
                    const roleText =
                      trip.ownerUid === user.uid
                        ? 'Owner'
                        : userEmail && trip.editorEmails.includes(userEmail)
                          ? 'Editor'
                          : 'Viewer';
                    return (
                      <button
                        key={trip.id}
                        type="button"
                        onClick={() => {
                          exitSharedLinkView();
                          setSelectedTripId(trip.id);
                        }}
                        className={`w-full text-left px-4 py-3 transition-colors ${
                          isSelected
                            ? 'bg-blue-50/70'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-sm font-semibold truncate ${
                              isSelected ? 'text-blue-900' : 'text-slate-900'
                            }`}
                          >
                            {trip.title}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-500 truncate">
                          {trip.destination}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums flex items-center gap-1.5">
                          <span>{trip.dayCount}d</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans">{roleText}</span>
                          {trip.sharedEmails.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-sans">
                                {trip.sharedEmails.length} shared
                              </span>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>

          {/* Main Workspace Area */}
          <main className="flex-1 min-w-0 space-y-5">
            {incomingShareId ? (
              /* Shared Link Viewer */
              shareLoadError ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
                  <h2 className="text-base font-semibold text-slate-900">
                    Shared Trip Unavailable
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-600">{shareLoadError}</p>
                  <button
                    type="button"
                    onClick={exitSharedLinkView}
                    className="mt-4 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                  >
                    Back to My Trips
                  </button>
                </div>
              ) : !sharedSnapshot ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                  Loading shared trip…
                </div>
              ) : (
                <>
                  {/* Shared Trip Header */}
                  <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900 text-white">
                    <img
                      src={COVER_IMAGES[sharedSnapshot.trip.coverPreset]?.src || COVER_IMAGES.kyoto.src}
                      alt={sharedSnapshot.trip.destination}
                      className="w-full h-44 sm:h-52 object-cover opacity-65"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent p-5 sm:p-6 flex flex-col justify-end">
                      <div className="flex flex-wrap items-end justify-between gap-4">
                        <div>
                          <div className="text-xs text-slate-200 flex items-center gap-2">
                            <span>Shared by {sharedSnapshot.trip.ownerDisplayName}</span>
                            <span aria-hidden="true">·</span>
                            <span>{sharedSnapshot.trip.destination}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDateRange(
                                sharedSnapshot.trip.startDate,
                                sharedSnapshot.trip.endDate
                              )}
                            </span>
                          </div>
                          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight">
                            {sharedSnapshot.trip.title}
                          </h1>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={exitSharedLinkView}
                            className="px-3.5 py-2 text-xs font-medium text-white bg-white/15 hover:bg-white/25 backdrop-blur-xs rounded-lg transition-colors whitespace-nowrap"
                          >
                            Close Preview
                          </button>
                          <button
                            type="button"
                            disabled={isCloningShare}
                            onClick={() => void handleCloneSharedTrip()}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                          >
                            <CopyPlus className="w-4 h-4" />
                            <span>
                              {isCloningShare ? 'Saving Copy…' : 'Save Copy to My Account'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Mobile Pane Switcher */}
                  <div className="flex xl:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setMobileFocusPane('timetable')}
                      className={`flex-1 py-2 text-xs font-medium rounded-md ${
                        mobileFocusPane === 'timetable'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Timetable ({allSourceStops.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileFocusPane('map')}
                      className={`flex-1 py-2 text-xs font-medium rounded-md ${
                        mobileFocusPane === 'map'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Place Map
                    </button>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                    <div
                      className={`xl:col-span-7 ${
                        mobileFocusPane === 'timetable' ? 'block' : 'hidden xl:block'
                      }`}
                    >
                      <TimetableView
                        stops={allSourceStops}
                        dayCount={sharedSnapshot.trip.dayCount}
                        startDate={sharedSnapshot.trip.startDate}
                        selectedDay={selectedDay}
                        onSelectDay={setSelectedDay}
                        selectedStopId={selectedStopId}
                        onSelectStop={setSelectedStopId}
                        viewMode={timetableViewMode}
                        onChangeViewMode={setTimetableViewMode}
                        canEdit={false}
                        onAddStop={() => {}}
                      />
                    </div>
                    <div
                      className={`xl:col-span-5 ${
                        mobileFocusPane === 'map' ? 'block' : 'hidden xl:block'
                      }`}
                    >
                      <div className="xl:sticky xl:top-22 xl:h-[calc(100vh-7rem)]">
                        <TripMapPanel
                          stops={displayedStops}
                          selectedStopId={selectedStopId}
                          onSelectStop={setSelectedStopId}
                          activeDayLabel={activeDayLabel}
                        />
                      </div>
                    </div>
                  </div>
                </>
              )
            ) : !activeTrip ? (
              /* Empty Account State */
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
                  <div className="md:col-span-7 p-8 flex flex-col justify-center">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center mb-4">
                      <FolderOpen className="w-5 h-5" />
                    </div>
                    <h2 className="text-xl font-bold text-slate-900">
                      {activeCollectionTab === 'mine'
                        ? 'Create your first trip'
                        : 'No shared trips yet'}
                    </h2>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed max-w-md">
                      {activeCollectionTab === 'mine'
                        ? 'Build a day-by-day timetable with real Google Maps locations and place photography, automatically saved to your Google account.'
                        : 'When another Google account shares a trip with your email address, it appears right here.'}
                    </p>
                    <div className="mt-6">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTrip(null);
                          setTripModalOpen(true);
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Create New Trip</span>
                      </button>
                    </div>
                  </div>
                  <div className="md:col-span-5 min-h-[240px]">
                    <img
                      src={COVER_IMAGES.kyoto.src}
                      alt={COVER_IMAGES.kyoto.alt}
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>
              </div>
            ) : (
              /* Active Trip Workspace */
              <>
                {/* Trip Cover Banner */}
                <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900 text-white">
                  <img
                    src={COVER_IMAGES[activeTrip.coverPreset]?.src || COVER_IMAGES.kyoto.src}
                    alt={activeTrip.destination}
                    className="w-full h-44 sm:h-52 object-cover opacity-65"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent p-5 sm:p-6 flex flex-col justify-end">
                    <div className="flex flex-wrap items-end justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-xs text-slate-200 flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5" />
                            <span>{activeTrip.destination}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Calendar className="w-3.5 h-3.5" />
                            <span>
                              {formatDateRange(activeTrip.startDate, activeTrip.endDate)}
                            </span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {activeTrip.dayCount} {activeTrip.dayCount === 1 ? 'day' : 'days'}
                          </span>
                          {!isOwner && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                Shared by {activeTrip.ownerName} ({isEditor ? 'Editor' : 'Viewer'})
                              </span>
                            </>
                          )}
                        </div>
                        <h1 className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight truncate">
                          {activeTrip.title}
                        </h1>
                        {activeTrip.notes && (
                          <p className="mt-1 text-xs text-slate-200/90 line-clamp-1 max-w-2xl">
                            {activeTrip.notes}
                          </p>
                        )}
                      </div>

                      {/* Trip Actions */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {isOwner && (
                          <>
                            <button
                              type="button"
                              onClick={() => setShareModalOpen(true)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>
                                Share
                                {activeTrip.sharedEmails.length > 0
                                  ? ` (${activeTrip.sharedEmails.length})`
                                  : ''}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTrip(activeTrip);
                                setTripModalOpen(true);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-white/15 hover:bg-white/25 backdrop-blur-xs rounded-lg transition-colors whitespace-nowrap"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            {!confirmDeleteTrip ? (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTrip(true)}
                                className="p-2 text-white/80 hover:text-white bg-white/15 hover:bg-red-600/80 backdrop-blur-xs rounded-lg transition-colors"
                                aria-label="Delete trip"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <div className="flex items-center gap-1.5 bg-red-950/90 px-2.5 py-1.5 rounded-lg border border-red-500/40">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteTrip()}
                                  className="text-xs font-semibold text-red-200 hover:text-white whitespace-nowrap"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTrip(false)}
                                  className="text-xs text-slate-300 hover:text-white ml-1"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                          </>
                        )}
                        {!isOwner && (
                          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-white/90 bg-white/15 backdrop-blur-xs rounded-lg">
                            <Users className="w-3.5 h-3.5" />
                            <span>{isEditor ? 'Collaborator (Can Edit)' : 'View Only'}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Mobile Split Switcher */}
                <div className="flex xl:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setMobileFocusPane('timetable')}
                    className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors ${
                      mobileFocusPane === 'timetable'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Timetable ({allSourceStops.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileFocusPane('map')}
                    className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors ${
                      mobileFocusPane === 'map'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Place Map
                  </button>
                </div>

                {/* Split Workspace: Timetable + Place Map */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                  <div
                    className={`xl:col-span-7 ${
                      mobileFocusPane === 'timetable' ? 'block' : 'hidden xl:block'
                    }`}
                  >
                    <TimetableView
                      stops={allSourceStops}
                      dayCount={activeTrip.dayCount}
                      startDate={activeTrip.startDate}
                      selectedDay={selectedDay}
                      onSelectDay={setSelectedDay}
                      selectedStopId={selectedStopId}
                      onSelectStop={setSelectedStopId}
                      viewMode={timetableViewMode}
                      onChangeViewMode={setTimetableViewMode}
                      canEdit={isEditor}
                      onAddStop={(day) => {
                        setEditingStop(null);
                        setStopModalDefaultDay(day);
                        setStopModalOpen(true);
                      }}
                      onEditStop={(stop) => {
                        const found = stops.find((s) => s.id === stop.id) ?? null;
                        setEditingStop(found);
                        setStopModalDefaultDay(stop.dayNumber);
                        setStopModalOpen(true);
                      }}
                      onDeleteStop={(stop) => void handleDeleteStop(stop)}
                    />
                  </div>

                  <div
                    className={`xl:col-span-5 ${
                      mobileFocusPane === 'map' ? 'block' : 'hidden xl:block'
                    }`}
                  >
                    <div className="xl:sticky xl:top-22 xl:h-[calc(100vh-7rem)]">
                      <TripMapPanel
                        stops={displayedStops}
                        selectedStopId={selectedStopId}
                        onSelectStop={setSelectedStopId}
                        activeDayLabel={activeDayLabel}
                      />
                    </div>
                  </div>
                </div>
              </>
            )}
          </main>
        </div>
      )}

      {/* Modals */}
      <TripModal
        isOpen={tripModalOpen}
        initialTrip={editingTrip}
        onClose={() => {
          setTripModalOpen(false);
          setEditingTrip(null);
        }}
        onSave={handleSaveTrip}
      />

      {activeTrip && (
        <>
          <StopModal
            isOpen={stopModalOpen}
            dayCount={activeTrip.dayCount}
            defaultDay={stopModalDefaultDay}
            initialStop={editingStop}
            onClose={() => {
              setStopModalOpen(false);
              setEditingStop(null);
            }}
            onSave={handleSaveStop}
          />

          <ShareTripModal
            isOpen={shareModalOpen}
            trip={activeTrip}
            stops={stops}
            onClose={() => setShareModalOpen(false)}
            onUpdateCollaborators={async (sharedEmails, editorEmails, shareId) => {
              await updateTripCollaborators(
                activeTrip.id,
                sharedEmails,
                editorEmails,
                shareId
              );
            }}
            onPublishShareLink={async (isActive) => {
              return publishOrSyncShareLink(activeTrip, stops, isActive);
            }}
          />
        </>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <APIProvider
        apiKey={GOOGLE_MAPS_API_KEY}
        libraries={['places', 'marker', 'routes']}
        language="en"
      >
        <WorkspaceApp />
      </APIProvider>
    </ErrorBoundary>
  );
}
