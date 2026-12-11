import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Calendar,
  CopyPlus,
  Edit3,
  FolderOpen,
  Images,
  LogOut,
  MapPin,
  Menu,
  Plus,
  RefreshCw,
  Settings,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { SettingsModal } from './components/SettingsModal';
import { ShareTripModal } from './components/ShareTripModal';
import { StopModal } from './components/StopModal';
import { TimetableView } from './components/TimetableView';
import { TravelModal, type TravelPairSelection } from './components/TravelModal';
import { TripAlbumView } from './components/TripAlbumView';
import { TripModal } from './components/TripModal';
import { auth, normalizeEmail, signInWithGoogle, signOutAccount } from './lib/firebase';
import {
  buildGoogleMapsDirectionsUrl,
  computeLiveTravelRoute,
  GMP_QUOTA_EXCEEDED_EVENT,
  hasRoutableLocation,
} from './lib/googleMaps';
import {
  addTravelBetweenStops,
  addTripStop,
  cloneSharedTripToUser,
  createTrip,
  deleteTrip,
  deleteTripAlbumPhoto,
  deleteTripStop,
  ensureTripStartAndEndMilestones,
  fetchSharedTripSnapshot,
  publishOrSyncShareLink,
  reorderTimetableStops,
  subscribeOwnedTrips,
  subscribeSharedTrips,
  subscribeTripAlbum,
  subscribeTripPhotos,
  subscribeTripStops,
  syncUserProfile,
  updateTripAlbumPhotoMeta,
  updateTripCollaborators,
  updateTripDetails,
  updateTripStop,
  uploadTripAlbumPhoto,
  type CreateTripInput,
  type RouteDurationResolver,
  type TravelStopShiftUpdate,
  type UpsertStopInput,
} from './services/tripService';
import {
  COVER_IMAGES,
  type MapStopItem,
  type SharedTrip,
  type SharedTripStop,
  type Trip,
  type TripAlbumPhoto,
  type TripStop,
} from './types/trip';

function formatDateRange(start: string, end: string): string {
  const s = new Date(`${start}T00:00:00`);
  const e = new Date(`${end}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) {
    return `${start} – ${end}`;
  }
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  return `${fmt.format(s)} – ${fmt.format(e)}`;
}

const AUTO_MAPS_TRAVEL_STORAGE_KEY = 'tripplanner_auto_maps_travel';

function WorkspaceApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [suspendTripListeners, setSuspendTripListeners] = useState(false);
  const [deletingTripId, setDeletingTripId] = useState<string | null>(null);
  const lastUidRef = useRef<string | null>(null);

  const [ownedTrips, setOwnedTrips] = useState<Trip[]>([]);
  const [sharedTrips, setSharedTrips] = useState<Trip[]>([]);
  const [tripsLoaded, setTripsLoaded] = useState(false);
  const [activeCollectionTab, setActiveCollectionTab] = useState<'mine' | 'shared'>('mine');
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);

  const [stops, setStops] = useState<TripStop[]>([]);
  const [stopsLoadedTripId, setStopsLoadedTripId] = useState<string | null>(null);
  const [photosByStopId, setPhotosByStopId] = useState<Record<string, string>>({});
  const [albumPhotos, setAlbumPhotos] = useState<TripAlbumPhoto[]>([]);
  const [workspaceTab, setWorkspaceTab] = useState<'timetable' | 'album'>('timetable');
  const ensuredMilestonesRef = useRef<Set<string>>(new Set());
  const [selectedDay, setSelectedDay] = useState<number | 'all'>('all');
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);

  // Shared link view (?share=...)
  const [incomingShareId, setIncomingShareId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share');
  });
  const [sharedSnapshot, setSharedSnapshot] = useState<{
    trip: SharedTrip;
    stops: SharedTripStop[];
    photos: Record<string, string>;
  } | null>(null);
  const [shareLoadError, setShareLoadError] = useState<string | null>(null);
  const [isCloningShare, setIsCloningShare] = useState(false);

  // Modals
  const [tripModalOpen, setTripModalOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null);
  const [stopModalOpen, setStopModalOpen] = useState(false);
  const [stopModalDefaultDay, setStopModalDefaultDay] = useState(1);
  const [editingStop, setEditingStop] = useState<TripStop | null>(null);
  const [travelModalOpen, setTravelModalOpen] = useState(false);
  const [travelModalDefaultDay, setTravelModalDefaultDay] = useState(1);
  const [travelPairSelection, setTravelPairSelection] = useState<TravelPairSelection | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [confirmDeleteTrip, setConfirmDeleteTrip] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [autoMapsTravel, setAutoMapsTravel] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem(AUTO_MAPS_TRAVEL_STORAGE_KEY);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(AUTO_MAPS_TRAVEL_STORAGE_KEY, String(autoMapsTravel));
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, [autoMapsTravel]);

  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSidebarOpen(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('keydown', handleEsc);
    };
  }, [mobileSidebarOpen]);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      const nextUid = currentUser?.uid ?? null;
      if (lastUidRef.current !== nextUid) {
        lastUidRef.current = nextUid;
        setOwnedTrips([]);
        setSharedTrips([]);
        setStops([]);
        setStopsLoadedTripId(null);
        setPhotosByStopId({});
        setAlbumPhotos([]);
        setWorkspaceTab('timetable');
        ensuredMilestonesRef.current.clear();
        setSelectedTripId(null);
        setSharedSnapshot(null);
        setTripsLoaded(false);
        setTripModalOpen(false);
        setStopModalOpen(false);
        setTravelModalOpen(false);
        setShareModalOpen(false);
        setMobileSidebarOpen(false);
        setEditingTrip(null);
        setEditingStop(null);
      }
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        void syncUserProfile(currentUser);
      }
    });
    return unsubscribe;
  }, []);

  // Load owned & shared trips when signed in
  const userUid = user?.uid ?? null;
  const userEmail = user?.email ? normalizeEmail(user.email) : null;

  useEffect(() => {
    if (!authReady || !userUid || !userEmail || suspendTripListeners) return;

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
  }, [authReady, userUid, userEmail, suspendTripListeners]);

  // Load ?share= snapshot when signed in
  useEffect(() => {
    if (!authReady || !userUid || !incomingShareId || suspendTripListeners) {
      setSharedSnapshot(null);
      return;
    }

    let cancelled = false;
    setShareLoadError(null);
    fetchSharedTripSnapshot(incomingShareId)
      .then((res) => {
        if (cancelled) return;
        if (!res.trip) {
          setShareLoadError('This shared trip link is turned off or no longer exists.');
          setSharedSnapshot(null);
        } else {
          setSharedSnapshot({ trip: res.trip, stops: res.stops, photos: res.photos });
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
  }, [authReady, userUid, incomingShareId, suspendTripListeners]);

  const visibleOwnedTrips = useMemo(
    () => ownedTrips.filter((t) => t.id !== deletingTripId),
    [ownedTrips, deletingTripId]
  );

  const visibleSharedTrips = useMemo(
    () => sharedTrips.filter((t) => t.id !== deletingTripId),
    [sharedTrips, deletingTripId]
  );

  const allUserTrips = useMemo(() => {
    return activeCollectionTab === 'mine' ? visibleOwnedTrips : visibleSharedTrips;
  }, [activeCollectionTab, visibleOwnedTrips, visibleSharedTrips]);

  // Auto-select a trip when trips load
  useEffect(() => {
    if (incomingShareId) return;
    if (selectedTripId) {
      const existsInAll =
        visibleOwnedTrips.some((t) => t.id === selectedTripId) ||
        visibleSharedTrips.some((t) => t.id === selectedTripId);
      if (existsInAll) return;
    }
    if (allUserTrips.length > 0) {
      setSelectedTripId(allUserTrips[0].id);
    } else if (visibleOwnedTrips.length > 0) {
      setSelectedTripId(visibleOwnedTrips[0].id);
    } else if (visibleSharedTrips.length > 0) {
      setSelectedTripId(visibleSharedTrips[0].id);
    } else {
      setSelectedTripId(null);
    }
  }, [incomingShareId, selectedTripId, allUserTrips, visibleOwnedTrips, visibleSharedTrips]);

  const activeTrip: Trip | null = useMemo(() => {
    if (!selectedTripId) return null;
    return (
      visibleOwnedTrips.find((t) => t.id === selectedTripId) ??
      visibleSharedTrips.find((t) => t.id === selectedTripId) ??
      null
    );
  }, [selectedTripId, visibleOwnedTrips, visibleSharedTrips]);

  const routesLib = useMapsLibrary('routes');
  const resolveRouteDuration = useCallback<RouteDurationResolver>(
    async (fromStop, toStop, travelMode, dayNum) => {
      if (!routesLib) return null;
      if (!hasRoutableLocation(fromStop) || !hasRoutableLocation(toStop)) {
        return null;
      }
      try {
        const res = await computeLiveTravelRoute({
          routesLib,
          fromStop,
          toStop,
          mode: travelMode,
          tripStartDate: activeTrip?.startDate,
          dayNumber: dayNum,
          departureTime: fromStop.endTime,
        });
        const mapsUrl = buildGoogleMapsDirectionsUrl(fromStop, toStop, travelMode) ?? '';
        return {
          durationMins: res.durationMins,
          mapsUrl,
          transitLegs: res.transitLegs,
        };
      } catch {
        return null;
      }
    },
    [routesLib, activeTrip?.startDate]
  );

  const activeRouteResolver = autoMapsTravel ? resolveRouteDuration : undefined;

  const canAccessActiveTrip = Boolean(
    activeTrip &&
      userUid &&
      activeTrip.id !== deletingTripId &&
      (activeTrip.ownerUid === userUid ||
        (userEmail && activeTrip.sharedEmails.includes(userEmail)))
  );

  // Subscribe to stops & uploaded photos for activeTrip
  const activeTripId = activeTrip?.id ?? null;
  useEffect(() => {
    if (
      !authReady ||
      !userUid ||
      !activeTripId ||
      !canAccessActiveTrip ||
      incomingShareId ||
      suspendTripListeners
    ) {
      setStops([]);
      setStopsLoadedTripId(null);
      setPhotosByStopId({});
      setAlbumPhotos([]);
      return;
    }
    setStopsLoadedTripId(null);
    const unsubStops = subscribeTripStops(
      activeTripId,
      (nextStops) => {
        setStops(nextStops);
        setStopsLoadedTripId(activeTripId);
      },
      () => {
        setStops([]);
        setStopsLoadedTripId(null);
      }
    );
    const unsubPhotos = subscribeTripPhotos(
      activeTripId,
      (nextPhotos) => setPhotosByStopId(nextPhotos),
      () => {
        setPhotosByStopId({});
      }
    );
    const unsubAlbum = subscribeTripAlbum(
      activeTripId,
      (nextAlbum) => setAlbumPhotos(nextAlbum),
      () => {
        setAlbumPhotos([]);
      }
    );
    return () => {
      unsubStops();
      unsubPhotos();
      unsubAlbum();
    };
  }, [authReady, userUid, activeTripId, canAccessActiveTrip, incomingShareId, suspendTripListeners]);

  // Reset day & stop selection when switching trips
  useEffect(() => {
    setSelectedDay('all');
    setSelectedStopId(null);
    setConfirmDeleteTrip(false);
    setWorkspaceTab('timetable');
  }, [activeTripId, incomingShareId]);

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    const switching = Boolean(auth.currentUser);
    if (switching) {
      setSuspendTripListeners(true);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In did not complete.'
      );
    } finally {
      setSuspendTripListeners(false);
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setSuspendTripListeners(true);
    setOwnedTrips([]);
    setSharedTrips([]);
    setStops([]);
    setPhotosByStopId({});
    setAlbumPhotos([]);
    setSelectedTripId(null);
    setSharedSnapshot(null);
    await new Promise((resolve) => setTimeout(resolve, 60));
    try {
      await signOutAccount();
    } finally {
      setSuspendTripListeners(false);
      setAuthBusy(false);
    }
  };

  const handleSaveTrip = async (input: CreateTripInput) => {
    if (!user) return;
    if (editingTrip) {
      await updateTripDetails(editingTrip.id, input, stops, user.uid);
    } else {
      const newId = await createTrip(user, input);
      ensuredMilestonesRef.current.add(newId);
      setActiveCollectionTab('mine');
      setSelectedTripId(newId);
    }
  };

  const handleDeleteTrip = async () => {
    if (!activeTrip) return;
    const targetTrip = activeTrip;
    const targetStops = stops;
    setDeletingTripId(targetTrip.id);
    setConfirmDeleteTrip(false);
    setSelectedTripId(null);
    setStops([]);
    setPhotosByStopId({});
    setAlbumPhotos([]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    try {
      await deleteTrip(targetTrip.id, targetStops, targetTrip.shareId);
    } finally {
      setDeletingTripId(null);
    }
  };

  const handleSaveStop = async (
    input: UpsertStopInput,
    shifts: TravelStopShiftUpdate[] = []
  ) => {
    if (!user || !activeTrip) return;
    if (editingStop) {
      await updateTripStop(
        activeTrip.id,
        editingStop.id,
        input,
        shifts,
        stops,
        user.uid,
        activeRouteResolver
      );
    } else {
      const stopId = await addTripStop(
        activeTrip.id,
        user.uid,
        input,
        stops,
        activeRouteResolver
      );
      setSelectedDay(input.dayNumber);
      setSelectedStopId(stopId);
    }
  };

  const handleDeleteStop = async (stop: MapStopItem) => {
    if (!activeTrip) return;
    await deleteTripStop(
      activeTrip.id,
      stop.id,
      stops,
      user?.uid ?? '',
      activeRouteResolver
    );
    if (selectedStopId === stop.id) {
      setSelectedStopId(null);
    }
  };

  const handleSwapStopTimes = async (stopA: MapStopItem, stopB: MapStopItem) => {
    if (!activeTrip) return;
    const fullA = stops.find((s) => s.id === stopA.id);
    const fullB = stops.find((s) => s.id === stopB.id);
    if (!fullA || !fullB) return;
    await reorderTimetableStops(
      activeTrip.id,
      stops,
      fullA,
      fullB,
      user?.uid ?? '',
      activeRouteResolver
    );
    setSelectedStopId(stopA.id);
  };

  const handleCloneSharedTrip = async () => {
    if (!user || !sharedSnapshot) return;
    setIsCloningShare(true);
    try {
      const newTripId = await cloneSharedTripToUser(
        user,
        sharedSnapshot.trip,
        sharedSnapshot.stops,
        sharedSnapshot.photos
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

  // Ensure Start Trip and End Trip milestones exist at top and bottom for editable trips
  useEffect(() => {
    if (
      !user ||
      !activeTrip ||
      !isEditor ||
      incomingShareId ||
      suspendTripListeners ||
      stopsLoadedTripId !== activeTrip.id ||
      ensuredMilestonesRef.current.has(activeTrip.id)
    ) {
      return;
    }
    ensuredMilestonesRef.current.add(activeTrip.id);
    void ensureTripStartAndEndMilestones(
      activeTrip.id,
      activeTrip.dayCount,
      stops,
      user.uid
    );
  }, [
    user,
    activeTrip,
    isEditor,
    incomingShareId,
    suspendTripListeners,
    stopsLoadedTripId,
    stops,
  ]);

  const allSourceStops: MapStopItem[] = useMemo(() => {
    return incomingShareId && sharedSnapshot ? sharedSnapshot.stops : stops;
  }, [incomingShareId, sharedSnapshot, stops]);

  const activePhotosMap: Record<string, string> = useMemo(() => {
    return incomingShareId && sharedSnapshot ? sharedSnapshot.photos : photosByStopId;
  }, [incomingShareId, sharedSnapshot, photosByStopId]);

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-12 sm:h-15 flex items-center justify-between gap-3 sm:gap-8">
          {/* Zone 1: Left Hamburger + Single-line Brand Wordmark */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (!user || window.innerWidth < 1024) {
                  setMobileSidebarOpen((prev) => !prev);
                } else {
                  setDesktopSidebarOpen((prev) => !prev);
                }
              }}
              aria-label="Toggle navigation menu"
              aria-expanded={user ? mobileSidebarOpen || desktopSidebarOpen : mobileSidebarOpen}
              className="p-1.5 sm:p-2 -ml-1 text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <a
              href={window.location.pathname}
              onClick={(e) => {
                e.preventDefault();
                exitSharedLinkView();
              }}
              className="text-sm sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 truncate"
            >
              TripPlanner by Title.1k
            </a>
          </div>

          {/* Zone 2: Concise Nav Links (Landing Only when signed out) */}
          {!user && (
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
                Account Sync
              </a>
              <a
                href="#presets-gallery"
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Gallery
              </a>
            </nav>
          )}

          {/* Zone 3: Primary Action */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {user && (
              <button
                type="button"
                onClick={() => {
                  setEditingTrip(null);
                  setTripModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New Trip</span>
                <span className="sm:hidden">Trip</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Signed-Out Slide-Out Hamburger Drawer (Login + Landing Links) */}
      {!user && authReady && (
        <div
          className={`fixed inset-0 z-50 flex transition-[opacity,visibility] duration-250 ease-out ${
            mobileSidebarOpen
              ? 'opacity-100 visible pointer-events-auto'
              : 'opacity-0 invisible pointer-events-none'
          }`}
          role="dialog"
          aria-modal={mobileSidebarOpen}
          aria-hidden={!mobileSidebarOpen}
          aria-label="Navigation menu"
        >
          <div
            onClick={() => setMobileSidebarOpen(false)}
            className={`fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity duration-250 ${
              mobileSidebarOpen ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <aside
            className={`relative z-10 w-72 max-w-[85vw] h-full bg-white border-r border-slate-200 shadow-xl flex flex-col transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <span className="text-sm font-bold tracking-tight text-slate-900 truncate">
                TripPlanner by Title.1k
              </span>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 -mr-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav aria-label="Page sections" className="p-3 space-y-1 flex-1 overflow-y-auto">
              <a
                href="#places-feature"
                onClick={() => setMobileSidebarOpen(false)}
                className="block px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Places &amp; Photos
              </a>
              <a
                href="#timetable-feature"
                onClick={() => setMobileSidebarOpen(false)}
                className="block px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Timetable
              </a>
              <a
                href="#sharing-feature"
                onClick={() => setMobileSidebarOpen(false)}
                className="block px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Account Sync
              </a>
              <a
                href="#presets-gallery"
                onClick={() => setMobileSidebarOpen(false)}
                className="block px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Gallery
              </a>
            </nav>

            <div className="border-t border-slate-200 p-4 bg-slate-50/70 space-y-2.5 shrink-0">
              <div className="text-xs font-semibold text-slate-900">
                Account
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Sign in with your Google account to view, save, and share your trips.
              </p>
              {authError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-700">
                  {authError}
                </div>
              )}
              <GoogleSignInButton
                onClick={() => void handleSignIn()}
                disabled={authBusy}
                label={authBusy ? 'Signing in…' : 'Sign in with Google'}
              />
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      {!authReady ? (
        <main className="flex-1 flex items-center justify-center p-8">
          <div className="text-sm text-slate-500">Opening your trip board…</div>
        </main>
      ) : !user ? (
        /* Signed-Out Casual Personal Landing Page */
        <main className="flex-1">
          <section className="max-w-[1440px] mx-auto px-4 sm:px-6 py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <div className="text-xs font-medium text-blue-700 mb-3">
                  Personal Trip &amp; Timetable Board
                </div>
                <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] text-balance">
                  Keep your places, photos, and trip timetable in one relaxed spot.
                </h1>
                <p className="mt-5 text-base text-slate-600 leading-relaxed max-w-xl">
                  Save spots with your own photos, notes, and a simple day-by-day 24-hour timetable. Everything stays synced to your Google account so you can open it anywhere or share it with friends.
                </p>

                {incomingShareId && (
                  <div className="mt-5 p-4 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900">
                    Sign in with Google below to open this shared trip and save a copy if you want.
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
                    label={authBusy ? 'Signing in…' : 'Sign in with Google'}
                  />
                  <span className="text-xs text-slate-500">
                    Switch between your own Google accounts anytime.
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

            {/* 3 Casual Highlights */}
            <div
              id="places-feature"
              className="mt-14 pt-10 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-8"
            >
              <div id="timetable-feature">
                <div className="font-mono text-xs font-semibold text-blue-700 mb-2">
                  01. Easy Timetable
                </div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Day-by-day plans without clutter
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Jot down 24-hour times, spots, and reminders for each day, and hold and drag places to swap their times.
                </p>
              </div>
              <div>
                <div className="font-mono text-xs font-semibold text-blue-700 mb-2">
                  02. Place Details &amp; Photos
                </div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Keep addresses, notes &amp; pictures
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Attach your own pictures or image links and save helpful notes for any stop in your trip.
                </p>
              </div>
              <div id="sharing-feature">
                <div className="font-mono text-xs font-semibold text-blue-700 mb-2">
                  03. Google Account Sync
                </div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Open on another account or share
                </h2>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Your trips stay saved to your Google account. Add another Gmail to co-edit, or send a link to copy into another account.
                </p>
              </div>
            </div>
          </section>
        </main>
      ) : (
        /* Signed-In Workspace */
        (() => {
          const renderSidebarNav = (isDrawer: boolean) => (
            <div
              className={`bg-white flex flex-col ${
                isDrawer
                  ? 'h-full'
                  : 'border border-slate-200 rounded-xl overflow-hidden'
              }`}
            >
              {isDrawer && (
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                  <span className="text-sm font-bold tracking-tight text-slate-900 truncate">
                    TripPlanner by Title.1k
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileSidebarOpen(false)}
                    aria-label="Close navigation menu"
                    className="p-2 -mr-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Primary Navigation Menu */}
              <nav aria-label="Trip navigation" className="p-2.5 space-y-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    exitSharedLinkView();
                    setActiveCollectionTab('mine');
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs rounded-lg transition-colors whitespace-nowrap ${
                    !incomingShareId && activeCollectionTab === 'mine'
                      ? 'bg-blue-50 text-blue-800 font-semibold'
                      : 'text-slate-700 hover:bg-slate-50 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <FolderOpen className="w-4 h-4 shrink-0" />
                    <span>My Trips</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    {visibleOwnedTrips.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exitSharedLinkView();
                    setActiveCollectionTab('shared');
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs rounded-lg transition-colors whitespace-nowrap ${
                    !incomingShareId && activeCollectionTab === 'shared'
                      ? 'bg-blue-50 text-blue-800 font-semibold'
                      : 'text-slate-700 hover:bg-slate-50 font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Users className="w-4 h-4 shrink-0" />
                    <span>Shared With Me</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    {visibleSharedTrips.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditingTrip(null);
                    setTripModalOpen(true);
                    if (isDrawer) setMobileSidebarOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>New Trip</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSettingsModalOpen(true);
                    if (isDrawer) setMobileSidebarOpen(false);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 font-medium rounded-lg transition-colors whitespace-nowrap"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Settings className="w-4 h-4 shrink-0" />
                    <span>Settings</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    {autoMapsTravel ? 'Auto' : 'Manual'}
                  </span>
                </button>
              </nav>

              {/* Trips List */}
              <div className="border-t border-slate-200 flex-1 min-h-0 flex flex-col">
                <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between shrink-0">
                  <h2 className="text-xs font-semibold text-slate-700">
                    {activeCollectionTab === 'mine' ? 'Your Trips' : 'Shared Trips'}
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
                        ? 'Start a trip to save your places and timetable to your Google account.'
                        : 'Trips shared with your Gmail will show up right here.'}
                    </p>
                    {activeCollectionTab === 'mine' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTrip(null);
                          setTripModalOpen(true);
                          if (isDrawer) setMobileSidebarOpen(false);
                        }}
                        className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>New Trip</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    className={`divide-y divide-slate-100 overflow-y-auto ${
                      isDrawer ? 'flex-1' : 'max-h-[460px]'
                    }`}
                  >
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
                            if (isDrawer) setMobileSidebarOpen(false);
                          }}
                          className={`w-full text-left px-4 py-3 transition-colors ${
                            isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-sm font-semibold leading-[1.6] py-0.5 truncate ${
                                isSelected ? 'text-blue-900' : 'text-slate-900'
                              }`}
                            >
                              {trip.title}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 leading-[1.6] py-0.5 truncate">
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

              {/* Account Login / Switch / Logout Controls */}
              <div className="border-t border-slate-200 p-3 bg-slate-50/70 space-y-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full border border-slate-200 overflow-hidden flex items-center justify-center bg-blue-700 text-white text-xs font-semibold shrink-0">
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName || 'Account'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{(user.displayName || user.email || 'T')[0].toUpperCase()}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {user.displayName || 'Google User'}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {user.email}
                    </div>
                  </div>
                </div>

                {authError && (
                  <div className="p-2 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-700">
                    {authError}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => {
                      void handleSignIn().then(() => {
                        if (isDrawer) setMobileSidebarOpen(false);
                      });
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-blue-700 bg-white hover:bg-blue-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <RefreshCw className="w-3 h-3 shrink-0" />
                    <span>Switch Account</span>
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => {
                      if (isDrawer) setMobileSidebarOpen(false);
                      void handleSignOut();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white hover:bg-red-50 hover:text-red-700 border border-slate-200 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <LogOut className="w-3 h-3 shrink-0" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            </div>
          );

          return (
            <div className="flex-1 max-w-[1440px] w-full mx-auto px-2.5 sm:px-6 py-2.5 sm:py-6 flex flex-col lg:flex-row gap-2.5 sm:gap-6 lg:gap-0">
              {/* Mobile & Tablet Animated Slide-Out Left Sidebar Drawer */}
              <div
                className={`fixed inset-0 z-50 lg:hidden flex transition-[opacity,visibility] duration-250 ease-out ${
                  mobileSidebarOpen
                    ? 'opacity-100 visible pointer-events-auto'
                    : 'opacity-0 invisible pointer-events-none'
                }`}
                role="dialog"
                aria-modal={mobileSidebarOpen}
                aria-hidden={!mobileSidebarOpen}
                aria-label="Navigation sidebar"
              >
                <div
                  onClick={() => setMobileSidebarOpen(false)}
                  className={`fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity duration-250 ${
                    mobileSidebarOpen ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                <aside
                  className={`relative z-10 w-72 max-w-[85vw] h-full bg-white border-r border-slate-200 shadow-xl transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
                  }`}
                >
                  {renderSidebarNav(true)}
                </aside>
              </div>

              {/* Desktop Animated Collapsible Left Sidebar */}
              <aside
                aria-hidden={!desktopSidebarOpen}
                className={`hidden lg:block shrink-0 overflow-hidden transition-[width,margin,opacity,transform] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  desktopSidebarOpen
                    ? 'w-[270px] mr-6 opacity-100 translate-x-0'
                    : 'w-0 mr-0 opacity-0 -translate-x-4 pointer-events-none'
                }`}
              >
                <div className="w-[270px]">{renderSidebarNav(false)}</div>
              </aside>

          {/* Main Workspace Area */}
          <main className="flex-1 min-w-0 space-y-2.5 sm:space-y-5">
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
                      className="w-full h-28 sm:h-48 object-cover opacity-65"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent p-3 sm:p-6 flex flex-col justify-end">
                      <div className="flex flex-wrap items-end justify-between gap-2 sm:gap-4">
                        <div className="min-w-0">
                          <div className="text-[11px] sm:text-xs text-slate-200 flex items-center gap-1.5 leading-[1.5] truncate">
                            <span>Shared by {sharedSnapshot.trip.ownerDisplayName}</span>
                            <span aria-hidden="true">·</span>
                            <span>{sharedSnapshot.trip.destination}</span>
                          </div>
                          <div className="text-[10px] sm:text-xs text-slate-200/90 font-mono tabular-nums flex items-center gap-1 mt-0.5">
                            <Calendar className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span>
                              {formatDateRange(
                                sharedSnapshot.trip.startDate,
                                sharedSnapshot.trip.endDate
                              )}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{sharedSnapshot.trip.dayCount}d</span>
                          </div>
                          <h1 className="mt-0.5 sm:mt-1 text-lg sm:text-3xl font-bold tracking-tight leading-[1.4] pt-0.5 line-clamp-1">
                            {sharedSnapshot.trip.title}
                          </h1>
                        </div>
                        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={exitSharedLinkView}
                            className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-medium text-white bg-white/15 hover:bg-white/25 backdrop-blur-xs rounded-lg transition-colors whitespace-nowrap"
                          >
                            Close
                          </button>
                          <button
                            type="button"
                            disabled={isCloningShare}
                            onClick={() => void handleCloneSharedTrip()}
                            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                          >
                            <CopyPlus className="w-3.5 h-3.5" />
                            <span>
                              {isCloningShare ? 'Saving…' : 'Save Copy'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <TimetableView
                    stops={allSourceStops}
                    dayCount={sharedSnapshot.trip.dayCount}
                    startDate={sharedSnapshot.trip.startDate}
                    selectedDay={selectedDay}
                    onSelectDay={setSelectedDay}
                    selectedStopId={selectedStopId}
                    onSelectStop={setSelectedStopId}
                    canEdit={false}
                    onAddStop={() => {}}
                  />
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
                        ? 'Plan your first trip'
                        : 'No shared trips yet'}
                    </h2>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed max-w-md">
                      {activeCollectionTab === 'mine'
                        ? 'Build a casual day-by-day timetable with your own photos and optional map pins, saved right to your Google account.'
                        : 'Whenever another Google account shares a trip with your email, it shows up here.'}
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
                        <span>New Trip</span>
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
                {/* Trip Cover Banner (compact on iPhone so timetable fits in single screen) */}
                <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900 text-white">
                  <img
                    src={COVER_IMAGES[activeTrip.coverPreset]?.src || COVER_IMAGES.kyoto.src}
                    alt={activeTrip.destination}
                    className="w-full h-28 sm:h-48 object-cover opacity-65"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent p-3 sm:p-6 flex flex-col justify-end">
                    <div className="flex items-end justify-between gap-2 sm:gap-4">
                      <div className="min-w-0">
                        <div className="text-[11px] sm:text-xs text-slate-200 flex items-center gap-1.5 sm:gap-2 leading-[1.5] truncate">
                          <span className="inline-flex items-center gap-1 truncate">
                            <MapPin className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span className="truncate">{activeTrip.destination}</span>
                          </span>
                          {!isOwner && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">
                                {activeTrip.ownerName}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="text-[10px] sm:text-xs text-slate-200/90 font-mono tabular-nums flex items-center gap-1 mt-0.5">
                          <Calendar className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          <span>
                            {formatDateRange(activeTrip.startDate, activeTrip.endDate)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{activeTrip.dayCount}d</span>
                        </div>
                        <h1 className="mt-0.5 sm:mt-1 text-lg sm:text-3xl font-bold tracking-tight leading-[1.4] pt-0.5 line-clamp-1">
                          {activeTrip.title}
                        </h1>
                        {activeTrip.notes && (
                          <p className="mt-1 text-xs text-slate-200/90 line-clamp-1 max-w-2xl hidden sm:block">
                            {activeTrip.notes}
                          </p>
                        )}
                      </div>

                      {/* Trip Actions */}
                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        {isOwner && (
                          <>
                            <button
                              type="button"
                              onClick={() => setShareModalOpen(true)}
                              className="inline-flex items-center gap-1 px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">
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
                              className="inline-flex items-center gap-1 px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-medium text-white bg-white/15 hover:bg-white/25 backdrop-blur-xs rounded-lg transition-colors whitespace-nowrap"
                              aria-label="Edit trip"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Edit</span>
                            </button>
                            {!confirmDeleteTrip ? (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTrip(true)}
                                className="p-1.5 sm:p-2 text-white/80 hover:text-white bg-white/15 hover:bg-red-600/80 backdrop-blur-xs rounded-lg transition-colors"
                                aria-label="Delete trip"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <div className="flex items-center gap-1.5 bg-red-950/90 px-2 py-1 rounded-lg border border-red-500/40">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteTrip()}
                                  className="text-[11px] sm:text-xs font-semibold text-red-200 hover:text-white whitespace-nowrap"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteTrip(false)}
                                  className="text-[11px] sm:text-xs text-slate-300 hover:text-white"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                          </>
                        )}
                        {!isOwner && (
                          <div className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] sm:text-xs text-white/90 bg-white/15 backdrop-blur-xs rounded-lg whitespace-nowrap">
                            <Users className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                            <span>{isEditor ? 'Can Edit' : 'View Only'}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Workspace Mode Switcher: Timetable | Trip Album */}
                <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1 w-fit">
                  <button
                    type="button"
                    onClick={() => setWorkspaceTab('timetable')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      workspaceTab === 'timetable'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Timetable</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceTab('album')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      workspaceTab === 'album'
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <Images className="w-3.5 h-3.5" />
                    <span>
                      Album{albumPhotos.length > 0 ? ` (${albumPhotos.length})` : ''}
                    </span>
                  </button>
                </div>

                {workspaceTab === 'album' ? (
                  <TripAlbumView
                    photos={albumPhotos}
                    dayCount={activeTrip.dayCount}
                    canEdit={isEditor}
                    onUploadPhoto={async (input) => {
                      if (!user) throw new Error('Sign in required.');
                      return uploadTripAlbumPhoto(activeTrip.id, user.uid, input);
                    }}
                    onUpdatePhotoMeta={async (photoId, input) => {
                      await updateTripAlbumPhotoMeta(activeTrip.id, photoId, input);
                    }}
                    onDeletePhoto={async (photoId) => {
                      await deleteTripAlbumPhoto(activeTrip.id, photoId);
                    }}
                  />
                ) : (
                  /* Full-Width Timetable & Day Map Workspace */
                  <TimetableView
                    stops={allSourceStops}
                    dayCount={activeTrip.dayCount}
                    startDate={activeTrip.startDate}
                    selectedDay={selectedDay}
                    onSelectDay={setSelectedDay}
                    selectedStopId={selectedStopId}
                    onSelectStop={setSelectedStopId}
                    canEdit={isEditor}
                    onAddStop={(day) => {
                      setEditingStop(null);
                      setStopModalDefaultDay(day);
                      setStopModalOpen(true);
                    }}
                    onOpenTravelPair={(pair) => {
                      setTravelPairSelection(pair);
                      setTravelModalDefaultDay(pair.dayNumber);
                      setTravelModalOpen(true);
                    }}
                    onEditStop={(stop) => {
                      if (stop.category === 'transit') {
                        const dayStops = stops.filter((s) => s.dayNumber === stop.dayNumber);
                        const idx = dayStops.findIndex((s) => s.id === stop.id);
                        let prevPlace: TripStop | null = null;
                        let nextPlace: TripStop | null = null;
                        if (idx >= 0) {
                          for (let i = idx - 1; i >= 0; i -= 1) {
                            if (dayStops[i].category !== 'transit') {
                              prevPlace = dayStops[i];
                              break;
                            }
                          }
                          for (let i = idx + 1; i < dayStops.length; i += 1) {
                            if (dayStops[i].category !== 'transit') {
                              nextPlace = dayStops[i];
                              break;
                            }
                          }
                        }
                        if (prevPlace && nextPlace) {
                          setTravelPairSelection({
                            dayNumber: stop.dayNumber,
                            fromStopId: prevPlace.id,
                            toStopId: nextPlace.id,
                            existingTravelStopId: stop.id,
                          });
                          setTravelModalDefaultDay(stop.dayNumber);
                          setTravelModalOpen(true);
                          return;
                        }
                      }
                      const found = stops.find((s) => s.id === stop.id) ?? null;
                      setEditingStop(found);
                      setStopModalDefaultDay(stop.dayNumber);
                      setStopModalOpen(true);
                    }}
                    onDeleteStop={(stop) => void handleDeleteStop(stop)}
                    onSwapStopTimes={handleSwapStopTimes}
                  />
                )}
              </>
            )}
          </main>
        </div>
          );
        })()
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
            existingStops={stops}
            initialStop={editingStop}
            initialUploadedPhoto={editingStop ? photosByStopId[editingStop.id] : ''}
            onClose={() => {
              setStopModalOpen(false);
              setEditingStop(null);
            }}
            onSave={handleSaveStop}
          />

          <TravelModal
            isOpen={travelModalOpen}
            dayCount={activeTrip.dayCount}
            defaultDay={travelModalDefaultDay}
            tripStartDate={activeTrip.startDate}
            existingStops={stops}
            initialPair={travelPairSelection}
            autoCalculateEnabled={autoMapsTravel}
            onClose={() => {
              setTravelModalOpen(false);
              setTravelPairSelection(null);
            }}
            onSave={async (input, shifts, existingTravelStopId) => {
              if (!user) return;
              const stopId = await addTravelBetweenStops(
                activeTrip.id,
                user.uid,
                input,
                shifts,
                existingTravelStopId
              );
              setSelectedDay(input.dayNumber);
              setSelectedStopId(stopId);
            }}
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
              return publishOrSyncShareLink(activeTrip, stops, photosByStopId, isActive);
            }}
          />
        </>
      )}

      <SettingsModal
        isOpen={settingsModalOpen}
        autoMapsTravel={autoMapsTravel}
        onChangeAutoMapsTravel={setAutoMapsTravel}
        onClose={() => setSettingsModalOpen(false)}
      />
    </div>
  );
}

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '';
const MAPS_LIBRARIES = ['places', 'routes', 'marker'];

export default function App() {
  const [gmpIssue, setGmpIssue] = useState<{ kind: 'quota' | 'auth'; code?: string } | null>(
    () =>
      (window as unknown as { __gmpBannerIssue?: { kind: 'quota' | 'auth'; code?: string } })
        .__gmpBannerIssue ?? null
  );
  const [bannerDismissed, setBannerDismissed] = useState(false);

  useEffect(() => {
    const handleQuotaExceeded = (ev: Event) => {
      const detail = (ev as CustomEvent<{ kind?: 'quota' | 'auth'; code?: string }>).detail;
      setGmpIssue({
        kind: detail?.kind === 'auth' ? 'auth' : 'quota',
        code: detail?.code,
      });
    };
    window.addEventListener(GMP_QUOTA_EXCEEDED_EVENT, handleQuotaExceeded);
    return () => {
      window.removeEventListener(GMP_QUOTA_EXCEEDED_EVENT, handleQuotaExceeded);
    };
  }, []);

  const content = (
    <>
      {gmpIssue && !bannerDismissed && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm sticky top-0 z-50 shadow-sm flex items-center justify-center gap-3">
          <div className="text-center flex-1">
            {gmpIssue.kind === 'auth' ? (
              <span>
                {gmpIssue.code === 'RefererNotAllowedMapError'
                  ? 'Google Maps is not authorized for this URL (RefererNotAllowedMapError). Check your API key referrer restrictions.'
                  : `Google Maps API key check failed (${gmpIssue.code || 'AuthError'}). Check your API key and enabled Maps APIs.`}
              </span>
            ) : (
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
            )}
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dismiss notice"
            className="shrink-0 p-1 rounded hover:bg-amber-100 text-amber-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      <WorkspaceApp />
    </>
  );

  return (
    <ErrorBoundary>
      {GOOGLE_MAPS_API_KEY ? (
        <APIProvider apiKey={GOOGLE_MAPS_API_KEY} libraries={MAPS_LIBRARIES}>
          {content}
        </APIProvider>
      ) : (
        content
      )}
    </ErrorBoundary>
  );
}
