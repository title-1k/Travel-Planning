import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowLeft,
  BedDouble,
  Bookmark,
  Calendar,
  Check,
  CheckSquare,
  ChevronRight,
  CopyPlus,
  Edit3,
  FolderOpen,
  Home,
  LogOut,
  MapPin,
  Menu,
  Plane,
  Plus,
  RefreshCw,
  Settings,
  Share2,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { ErrorBoundary, TabErrorBoundary } from './ErrorBoundary';
import { GoogleSignInButton } from './GoogleSignInButton';
import { OfflineIndicator, PWAInstallButton } from './PWAInstallButton';
import { TimetableView } from './TimetableView';
import type { StopExpenseDraft, StopPairedStayDraft, StopSlotPreset } from './StopModal';
import type { TravelPairSelection } from './TravelModal';
import type { TripMemberUpdatePayload } from './TripModal';
import { collectTripMemberNames } from '../lib/expenseSplit';

const BudgetView = lazy(() =>
  import('./BudgetView').then((m) => ({ default: m.BudgetView }))
);
const HotelView = lazy(() =>
  import('./HotelView').then((m) => ({ default: m.HotelView }))
);
const TransportView = lazy(() =>
  import('./TransportView').then((m) => ({ default: m.TransportView }))
);
const WishlistView = lazy(() =>
  import('./WishlistView').then((m) => ({ default: m.WishlistView }))
);
const ChecklistView = lazy(() =>
  import('./ChecklistView').then((m) => ({ default: m.ChecklistView }))
);
const SettingsModal = lazy(() =>
  import('./SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const ShareTripModal = lazy(() =>
  import('./ShareTripModal').then((m) => ({ default: m.ShareTripModal }))
);
const StopModal = lazy(() =>
  import('./StopModal').then((m) => ({ default: m.StopModal }))
);
const TravelModal = lazy(() =>
  import('./TravelModal').then((m) => ({ default: m.TravelModal }))
);
const TripPdfSheet = lazy(() =>
  import('./TripPdfSheet').then((m) => ({ default: m.TripPdfSheet }))
);
const TripModal = lazy(() =>
  import('./TripModal').then((m) => ({ default: m.TripModal }))
);
import { auth, normalizeEmail, signInWithGoogle, signOutAccount } from '../lib/firebase';
import { formatThaiDateRange as formatDateRange } from '../lib/dateTime';
import {
  buildGoogleMapsDirectionsUrl,
  computeLiveTravelRoute,
  GMP_QUOTA_EXCEEDED_EVENT,
  hasRoutableLocation,
} from '../lib/googleMaps';
import {
  addTravelBetweenStops,
  addTripStop,
  buildOptimisticMovedToEmptyDayStops,
  buildOptimisticReorderedStops,
  cloneSharedTripToUser,
  createTrip,
  deleteTrip,
  deleteTripStop,
  deleteUserSavedLocation,
  ensureTripStartAndEndMilestones,
  fetchSharedTripSnapshot,
  fetchTripChecklistSummary,
  fetchTripPhotos,
  fetchTripWishlistCount,
  moveStopToEmptyDay,
  publishOrSyncShareLink,
  reorderTimetableStops,
  saveTripBudgetSettings,
  saveTripDayHeader,
  saveTripMembersAndRenameExpenses,
  saveUserLocation,
  stageBudgetSettingsWriteInBatch,
  stageExpenseCreateInBatch,
  stageExpenseDeleteInBatch,
  stageExpenseUpdateInBatch,
  stageWishlistDeleteInBatch,
  subscribeOwnedTrips,
  subscribeSharedTrips,
  subscribeTripBudgetSettings,
  subscribeTripChecklist,
  subscribeTripDayHeaders,
  subscribeTripExpenses,
  subscribeTripFlights,
  subscribeTripPhotos,
  subscribeTripStops,
  subscribeTripWishlist,
  subscribeUserSavedLocations,
  switchSlotPrimaryStop,
  syncUserProfile,
  updateTripCollaborators,
  updateTripDetails,
  updateTripStop,
  type AddTripStopOptions,
  type CreateTripInput,
  type ReorderStopOptions,
  type RouteDurationResolver,
  type TravelStopShiftUpdate,
  type UpsertStopInput,
} from '../services/tripService';
import {
  COVER_IMAGES,
  type MapStopItem,
  type SavedLocation,
  type SharedTrip,
  type SharedTripStop,
  type StopPhoto,
  type Trip,
  type TripBudgetSettings,
  type TripChecklistItem,
  type TripExpense,
  type TripFlight,
  type TripStop,
  type TripWishlistItem,
} from '../types/trip';



const AUTO_MAPS_TRAVEL_STORAGE_KEY = 'tripplanner_auto_maps_travel';

function WorkspaceApp({ initialUser }: { initialUser: User }) {
  const [authReady, setAuthReady] = useState(true);
  const [user, setUser] = useState<User | null>(initialUser);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [suspendTripListeners, setSuspendTripListeners] = useState(false);
  const [deletingTripId, setDeletingTripId] = useState<string | null>(null);
  const lastUidRef = useRef<string | null>(initialUser.uid);

  const [ownedTrips, setOwnedTrips] = useState<Trip[]>([]);
  const [sharedTrips, setSharedTrips] = useState<Trip[]>([]);
  const [tripsLoaded, setTripsLoaded] = useState(false);
  const [activeCollectionTab, setActiveCollectionTab] = useState<'mine' | 'shared'>('mine');
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);

  const [stops, setStops] = useState<TripStop[]>([]);
  const [stopsLoadedTripId, setStopsLoadedTripId] = useState<string | null>(null);
  const [photosByStopId, setPhotosByStopId] = useState<Record<string, string>>({});
  const [photosLoadedTripId, setPhotosLoadedTripId] = useState<string | null>(null);
  const [expenses, setExpenses] = useState<TripExpense[]>([]);
  const [budgetSettings, setBudgetSettings] = useState<TripBudgetSettings | null>(null);
  const [flights, setFlights] = useState<TripFlight[]>([]);
  const [dayHeaders, setDayHeaders] = useState<Record<number, string>>({});
  const [wishlistItems, setWishlistItems] = useState<TripWishlistItem[]>([]);
  const [wishlistLoadedTripId, setWishlistLoadedTripId] = useState<string | null>(null);
  const [wishlistCount, setWishlistCount] = useState<number | null>(null);
  const [checklistItems, setChecklistItems] = useState<TripChecklistItem[]>([]);
  const [checklistLoadedTripId, setChecklistLoadedTripId] = useState<string | null>(null);
  const [checklistSummary, setChecklistSummary] = useState<{
    total: number;
    checked: number;
  } | null>(null);
  const [savedLocations, setSavedLocations] = useState<SavedLocation[]>([]);
  const [workspaceTab, setWorkspaceTab] = useState<
    'timetable' | 'transport' | 'hotel' | 'budget' | 'wishlist' | 'checklist'
  >('timetable');
  const [planViewMode, setPlanViewMode] = useState<'list' | 'map'>('list');
  const [planEditMode, setPlanEditMode] = useState(false);
  const [planInsertMode, setPlanInsertMode] = useState(false);
  const [dockFabOpen, setDockFabOpen] = useState(false);
  const [transportAddSignal, setTransportAddSignal] = useState(0);
  const [budgetAddSignal, setBudgetAddSignal] = useState(0);
  const [wishlistAddSignal, setWishlistAddSignal] = useState(0);
  const [checklistAddSignal, setChecklistAddSignal] = useState(0);
  const [pendingWishlistMoveId, setPendingWishlistMoveId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2200);
  }, []);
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
  const [stopModalPreset, setStopModalPreset] = useState<StopSlotPreset | null>(null);
  const [editingStop, setEditingStop] = useState<TripStop | null>(null);
  const [travelModalOpen, setTravelModalOpen] = useState(false);
  const [travelModalDefaultDay, setTravelModalDefaultDay] = useState(1);
  const [travelPairSelection, setTravelPairSelection] = useState<TravelPairSelection | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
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

  useEffect(() => {
    if (!confirmDeleteTrip) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmDeleteTrip(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('keydown', handleEsc);
    };
  }, [confirmDeleteTrip]);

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
        setPhotosLoadedTripId(null);
        setExpenses([]);
        setBudgetSettings(null);
        setFlights([]);
        setDayHeaders({});
        setWishlistItems([]);
        setChecklistItems([]);
        setPendingWishlistMoveId(null);
        setSavedLocations([]);
        setWorkspaceTab('timetable');
        setPlanEditMode(false);
        setPlanInsertMode(false);
        setDockFabOpen(false);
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
        setStopModalPreset(null);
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

  // Load personal saved locations (home, workplace, etc.) when signed in
  useEffect(() => {
    if (!authReady || !userUid || suspendTripListeners) {
      setSavedLocations([]);
      return;
    }
    const unsubSaved = subscribeUserSavedLocations(
      userUid,
      (list) => setSavedLocations(list),
      (err) => {
        console.error(err);
      }
    );
    return () => {
      unsubSaved();
    };
  }, [authReady, userUid, suspendTripListeners]);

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

  // Clear selectedTripId only if the selected trip no longer exists after loading
  useEffect(() => {
    if (incomingShareId || !tripsLoaded || !selectedTripId) return;
    const existsInAll =
      visibleOwnedTrips.some((t) => t.id === selectedTripId) ||
      visibleSharedTrips.some((t) => t.id === selectedTripId);
    if (!existsInAll) {
      setSelectedTripId(null);
    }
  }, [incomingShareId, tripsLoaded, selectedTripId, visibleOwnedTrips, visibleSharedTrips]);

  const activeTrip: Trip | null = useMemo(() => {
    if (!selectedTripId) return null;
    return (
      visibleOwnedTrips.find((t) => t.id === selectedTripId) ??
      visibleSharedTrips.find((t) => t.id === selectedTripId) ??
      null
    );
  }, [selectedTripId, visibleOwnedTrips, visibleSharedTrips]);

  const currentUserName = useMemo(
    () => user?.displayName || (user?.email ? user.email.split('@')[0] : '') || '',
    [user?.displayName, user?.email]
  );

  const defaultNewTripMembers = useMemo(
    () => (currentUserName ? [currentUserName] : ['คนที่ 1']),
    [currentUserName]
  );

  const tripMembers = useMemo(
    () =>
      collectTripMemberNames(
        activeTrip,
        currentUserName,
        expenses,
        budgetSettings?.memberNames
      ),
    [activeTrip, currentUserName, expenses, budgetSettings?.memberNames]
  );

  useEffect(() => {
    if (!activeTrip) return;
    if (typeof selectedDay === 'number' && selectedDay > activeTrip.dayCount) {
      setSelectedDay(activeTrip.dayCount);
    }
  }, [activeTrip, selectedDay]);

  const expensesByStopId = useMemo(() => {
    const map: Record<string, TripExpense> = {};
    for (const exp of expenses) {
      if (exp.stopId) {
        map[exp.stopId] = exp;
      }
    }
    return map;
  }, [expenses]);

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
      setPhotosLoadedTripId(null);
      setExpenses([]);
      setBudgetSettings(null);
      setFlights([]);
      setDayHeaders({});
      setWishlistItems([]);
      setChecklistItems([]);
      return;
    }
    setStopsLoadedTripId(null);
    setPhotosByStopId({});
    setPhotosLoadedTripId(null);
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
    const unsubExpenses = subscribeTripExpenses(
      activeTripId,
      (nextExpenses) => setExpenses(nextExpenses),
      () => {
        setExpenses([]);
      }
    );
    const unsubBudget = subscribeTripBudgetSettings(
      activeTripId,
      (nextSettings) => setBudgetSettings(nextSettings),
      () => {
        setBudgetSettings(null);
      }
    );
    const unsubDayHeaders = subscribeTripDayHeaders(
      activeTripId,
      (nextHeaders) => setDayHeaders(nextHeaders),
      () => {
        setDayHeaders({});
      }
    );
    return () => {
      unsubStops();
      unsubExpenses();
      unsubBudget();
      unsubDayHeaders();
    };
  }, [authReady, userUid, activeTripId, canAccessActiveTrip, incomingShareId, suspendTripListeners]);

  // Lazy-attach photos listener only when Hotel tab, Share modal, or editing a stop with an uploaded photo
  const editingStopHasPhoto = Boolean(editingStop?.hasUploadedPhoto);
  useEffect(() => {
    const shouldListen =
      authReady &&
      Boolean(userUid) &&
      !incomingShareId &&
      Boolean(activeTripId) &&
      canAccessActiveTrip &&
      !suspendTripListeners &&
      (workspaceTab === 'hotel' ||
        shareModalOpen ||
        (stopModalOpen && editingStopHasPhoto));
    if (!shouldListen || !activeTripId) return;
    const unsubPhotos = subscribeTripPhotos(
      activeTripId,
      (nextPhotos) => {
        setPhotosByStopId(nextPhotos);
        setPhotosLoadedTripId(activeTripId);
      },
      () => {
        setPhotosByStopId({});
        setPhotosLoadedTripId(null);
      }
    );
    return () => unsubPhotos();
  }, [
    authReady,
    userUid,
    activeTripId,
    canAccessActiveTrip,
    incomingShareId,
    suspendTripListeners,
    workspaceTab,
    shareModalOpen,
    stopModalOpen,
    editingStopHasPhoto,
  ]);

  // Lazy-attach flights listener only when Transport tab or PDF export is open
  useEffect(() => {
    const shouldListen =
      authReady &&
      Boolean(userUid) &&
      !incomingShareId &&
      Boolean(activeTripId) &&
      canAccessActiveTrip &&
      !suspendTripListeners &&
      (workspaceTab === 'transport' || pdfModalOpen);
    if (!shouldListen || !activeTripId) return;
    const unsubFlights = subscribeTripFlights(
      activeTripId,
      (nextFlights) => setFlights(nextFlights),
      () => setFlights([])
    );
    return () => unsubFlights();
  }, [
    authReady,
    userUid,
    activeTripId,
    canAccessActiveTrip,
    incomingShareId,
    suspendTripListeners,
    workspaceTab,
    pdfModalOpen,
  ]);

  // Fetch lightweight counts on trip open so badges render before opening lazy tabs
  useEffect(() => {
    const canFetch =
      authReady &&
      Boolean(userUid) &&
      !incomingShareId &&
      Boolean(activeTripId) &&
      canAccessActiveTrip &&
      !suspendTripListeners;
    if (!canFetch || !activeTripId) return;
    let cancelled = false;
    Promise.all([
      fetchTripWishlistCount(activeTripId),
      fetchTripChecklistSummary(activeTripId),
    ])
      .then(([wCount, cSummary]) => {
        if (cancelled) return;
        setWishlistCount((prev) => (prev === null ? wCount : prev));
        setChecklistSummary((prev) => (prev === null ? cSummary : prev));
      })
      .catch((err) => {
        console.warn('Could not load wishlist/checklist counts:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    userUid,
    activeTripId,
    canAccessActiveTrip,
    incomingShareId,
    suspendTripListeners,
  ]);

  // Lazy-attach wishlist listener when Wishlist tab or add-place modal is open
  useEffect(() => {
    const shouldListen =
      authReady &&
      Boolean(userUid) &&
      !incomingShareId &&
      Boolean(activeTripId) &&
      canAccessActiveTrip &&
      !suspendTripListeners &&
      (workspaceTab === 'wishlist' || (stopModalOpen && !editingStop));
    if (!shouldListen || !activeTripId) return;
    const unsubWishlist = subscribeTripWishlist(
      activeTripId,
      (nextItems) => {
        setWishlistItems(nextItems);
        setWishlistLoadedTripId(activeTripId);
        setWishlistCount(nextItems.length);
      },
      () => setWishlistItems([])
    );
    return () => unsubWishlist();
  }, [
    authReady,
    userUid,
    activeTripId,
    canAccessActiveTrip,
    incomingShareId,
    suspendTripListeners,
    workspaceTab,
    stopModalOpen,
    editingStop,
  ]);

  // Lazy-attach checklist listener only when Checklist tab is active
  useEffect(() => {
    const shouldListen =
      authReady &&
      Boolean(userUid) &&
      !incomingShareId &&
      Boolean(activeTripId) &&
      canAccessActiveTrip &&
      !suspendTripListeners &&
      workspaceTab === 'checklist';
    if (!shouldListen || !activeTripId) return;
    const unsubChecklist = subscribeTripChecklist(
      activeTripId,
      (nextItems) => {
        setChecklistItems(nextItems);
        setChecklistLoadedTripId(activeTripId);
        setChecklistSummary({
          total: nextItems.length,
          checked: nextItems.filter((i) => i.isChecked).length,
        });
      },
      () => setChecklistItems([])
    );
    return () => unsubChecklist();
  }, [
    authReady,
    userUid,
    activeTripId,
    canAccessActiveTrip,
    incomingShareId,
    suspendTripListeners,
    workspaceTab,
  ]);

  // Reset day & stop selection when switching trips
  useEffect(() => {
    setSelectedDay('all');
    setSelectedStopId(null);
    setConfirmDeleteTrip(false);
    setPendingWishlistMoveId(null);
    setWorkspaceTab('timetable');
    setPlanEditMode(false);
    setPlanInsertMode(false);
    setDockFabOpen(false);
    setFlights([]);
    setWishlistItems([]);
    setWishlistLoadedTripId(null);
    setWishlistCount(null);
    setChecklistItems([]);
    setChecklistLoadedTripId(null);
    setChecklistSummary(null);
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
    setSavedLocations([]);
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

  const handleSaveTrip = async (
    input: CreateTripInput,
    memberData?: TripMemberUpdatePayload
  ) => {
    if (!user) return;
    if (editingTrip) {
      const isCurrentTrip = activeTrip?.id === editingTrip.id;
      const moveRes = await updateTripDetails(
        editingTrip.id,
        input,
        isCurrentTrip ? stops : [],
        user.uid,
        isCurrentTrip ? expenses : []
      );
      if (memberData && memberData.members.length > 0) {
        const updatedCount = await saveTripMembersAndRenameExpenses(
          editingTrip.id,
          isCurrentTrip ? budgetSettings?.targetAmount || 0 : 0,
          isCurrentTrip ? budgetSettings?.currency || 'THB' : 'THB',
          memberData.members,
          memberData.renameMap,
          isCurrentTrip ? expenses : [],
          isCurrentTrip ? budgetSettings?.settledKeys : undefined
        );
        if (updatedCount > 0) {
          showToast(`อัปเดตสมาชิกใน ${updatedCount} รายการค่าใช้จ่ายแล้ว`);
        } else if (moveRes.movedStopCount > 0 || moveRes.movedExpenseCount > 0) {
          showToast(`ย้ายรายการที่เกินวันไปยังวันที่ ${input.dayCount} แล้ว`);
        }
      } else if (moveRes.movedStopCount > 0 || moveRes.movedExpenseCount > 0) {
        showToast(`ย้ายรายการที่เกินวันไปยังวันที่ ${input.dayCount} แล้ว`);
      }
    } else {
      const newId = await createTrip(user, input);
      ensuredMilestonesRef.current.add(newId);
      if (memberData && memberData.members.length > 0) {
        await saveTripBudgetSettings(newId, 0, 'THB', memberData.members);
      }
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
    await new Promise((resolve) => setTimeout(resolve, 60));
    try {
      await deleteTrip(targetTrip.id, targetStops, targetTrip.shareId);
    } finally {
      setDeletingTripId(null);
    }
  };

  const handleSaveStop = async (
    input: UpsertStopInput,
    shifts: TravelStopShiftUpdate[] = [],
    options?: AddTripStopOptions & {
      expenseDraft?: StopExpenseDraft;
      pairedStayDraft?: StopPairedStayDraft;
    }
  ) => {
    if (!user || !activeTrip) return;
    const isCreating = !editingStop;
    const wishlistMoveId = isCreating ? pendingWishlistMoveId : null;
    const draft = options?.expenseDraft;

    const mergedMembersToPersist = (() => {
      if (!draft || draft.expense === null || !draft.newMembers || draft.newMembers.length === 0) {
        return null;
      }
      const persistedBase =
        budgetSettings?.memberNames && budgetSettings.memberNames.length > 0
          ? budgetSettings.memberNames
          : tripMembers;
      const existingSavedLower = new Set(
        (budgetSettings?.memberNames || []).map((m) => m.trim().toLowerCase()).filter(Boolean)
      );
      const mergedSeen = new Set<string>();
      const mergedMembers: string[] = [];
      for (const raw of [...persistedBase, ...draft.newMembers]) {
        const clean = raw.trim().slice(0, 80);
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (mergedSeen.has(key)) continue;
        mergedSeen.add(key);
        mergedMembers.push(clean);
        if (mergedMembers.length >= 12) break;
      }
      const shouldPersistMembers =
        existingSavedLower.size === 0 ||
        mergedMembers.some((m) => !existingSavedLower.has(m.toLowerCase()));
      return shouldPersistMembers && mergedMembers.length > 0 ? mergedMembers : null;
    })();

    const stageCompanionWrites: AddTripStopOptions['beforeCommitBatch'] = (
      batch,
      committedStopId
    ) => {
      if (wishlistMoveId) {
        stageWishlistDeleteInBatch(batch, activeTrip.id, wishlistMoveId);
      }
      if (mergedMembersToPersist) {
        stageBudgetSettingsWriteInBatch(
          batch,
          activeTrip.id,
          budgetSettings?.targetAmount || 0,
          budgetSettings?.currency || 'THB',
          mergedMembersToPersist
        );
      }
      if (draft && committedStopId) {
        if (draft.expense === null && draft.existingExpenseId) {
          stageExpenseDeleteInBatch(batch, activeTrip.id, draft.existingExpenseId);
        } else if (draft.expense !== null && draft.existingExpenseId) {
          stageExpenseUpdateInBatch(batch, activeTrip.id, draft.existingExpenseId, {
            ...draft.expense,
            stopId: committedStopId,
          });
        } else if (draft.expense !== null && !draft.existingExpenseId) {
          stageExpenseCreateInBatch(batch, activeTrip.id, user.uid, {
            ...draft.expense,
            stopId: committedStopId,
          });
        }
      }
      options?.beforeCommitBatch?.(batch, committedStopId);
    };

    let savedStopId = '';
    if (editingStop) {
      savedStopId = editingStop.id;
      await updateTripStop(
        activeTrip.id,
        editingStop.id,
        input,
        shifts,
        stops,
        user.uid,
        activeRouteResolver,
        { beforeCommitBatch: stageCompanionWrites }
      );
    } else {
      savedStopId = await addTripStop(
        activeTrip.id,
        user.uid,
        input,
        stops,
        activeRouteResolver,
        {
          insertBetween: options?.insertBetween,
          beforeCommitBatch: stageCompanionWrites,
        }
      );
      setSelectedDay(input.dayNumber);
      setSelectedStopId(savedStopId);
      if (wishlistMoveId) {
        setPendingWishlistMoveId(null);
        showToast(`เพิ่มลงวันที่ ${input.dayNumber} และนำออกจากกล่องอยากไปแล้ว`);
      }
    }

    const pairedDraft = options?.pairedStayDraft;
    if (pairedDraft) {
      const updatedStopsSnapshot = stops.map((s) =>
        s.id === savedStopId
          ? {
              ...s,
              dayNumber: input.dayNumber,
              startTime: input.startTime,
              endTime: input.endTime,
              placeName: input.placeName,
              formattedAddress: input.formattedAddress,
              hasCoords: input.hasCoords,
              lat: input.lat,
              lng: input.lng,
              mapsUrl: input.mapsUrl,
              category: input.category,
              notes: input.notes,
              isBackup: input.isBackup,
            }
          : s
      );
      try {
        if (pairedDraft.existingStopId) {
          await updateTripStop(
            activeTrip.id,
            pairedDraft.existingStopId,
            pairedDraft.input,
            [],
            updatedStopsSnapshot,
            user.uid,
            activeRouteResolver
          );
        } else {
          await addTripStop(
            activeTrip.id,
            user.uid,
            pairedDraft.input,
            updatedStopsSnapshot,
            activeRouteResolver
          );
        }
      } catch (err) {
        console.error('Primary stop saved, but paired stay update failed:', err);
        showToast('บันทึกสถานที่หลักแล้ว แต่บันทึกวันเช็คอิน/เช็คเอาท์คู่กันไม่สำเร็จ กรุณาลองแก้ไขอีกครั้ง');
      }
    }
  };

  const handleDeleteStop = async (stop: MapStopItem) => {
    if (!activeTrip) return;
    const linkedExpense = expensesByStopId[stop.id];
    await deleteTripStop(
      activeTrip.id,
      stop.id,
      stops,
      user?.uid ?? '',
      activeRouteResolver,
      linkedExpense
        ? {
            beforeCommitBatch: (batch) => {
              stageExpenseDeleteInBatch(batch, activeTrip.id, linkedExpense.id);
            },
          }
        : undefined
    );
    if (selectedStopId === stop.id) {
      setSelectedStopId(null);
    }
  };

  const handleSwapStopTimes = async (
    stopA: MapStopItem,
    stopB: MapStopItem,
    options?: ReorderStopOptions
  ) => {
    if (!activeTrip) return;
    const prevStops = stops;
    const fullA = prevStops.find((s) => s.id === stopA.id);
    const fullB = prevStops.find((s) => s.id === stopB.id);
    if (!fullA || !fullB) return;

    const optimistic = buildOptimisticReorderedStops(
      activeTrip.id,
      prevStops,
      fullA,
      fullB,
      user?.uid ?? '',
      options
    );
    if (optimistic) {
      setStops(optimistic);
    }
    setSelectedStopId(stopA.id);

    try {
      await reorderTimetableStops(
        activeTrip.id,
        prevStops,
        fullA,
        fullB,
        user?.uid ?? '',
        activeRouteResolver,
        options
      );
    } catch (err) {
      if (optimistic) {
        setStops(prevStops);
      }
      throw err;
    }
  };

  const handleMoveStopToEmptyDay = async (
    stopA: MapStopItem,
    targetDay: number
  ) => {
    if (!activeTrip) return;
    const prevStops = stops;
    const fullA = prevStops.find((s) => s.id === stopA.id);
    if (!fullA) return;

    const optimistic = buildOptimisticMovedToEmptyDayStops(
      activeTrip.id,
      prevStops,
      fullA,
      targetDay,
      user?.uid ?? ''
    );
    if (optimistic) {
      setStops(optimistic);
    }
    setSelectedStopId(stopA.id);

    try {
      await moveStopToEmptyDay(
        activeTrip.id,
        prevStops,
        fullA,
        targetDay,
        user?.uid ?? '',
        activeRouteResolver
      );
    } catch (err) {
      if (optimistic) {
        setStops(prevStops);
      }
      throw err;
    }
  };

  const handleSwitchBackupToMain = async (backupStop: MapStopItem) => {
    if (!activeTrip) return;
    const fullBackup = stops.find((s) => s.id === backupStop.id);
    if (!fullBackup) return;
    try {
      await switchSlotPrimaryStop(
        activeTrip.id,
        stops,
        fullBackup,
        user?.uid ?? '',
        activeRouteResolver
      );
      setSelectedStopId(backupStop.id);
    } catch (err) {
      showToast('ไม่สามารถสลับสถานที่ได้ กรุณาลองใหม่อีกครั้ง');
      throw err;
    }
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

  const hotelPhotosByStopId = useMemo<Record<string, StopPhoto>>(() => {
    if (!activeTripId) return {};
    const out: Record<string, StopPhoto> = {};
    for (const [stopId, dataUrl] of Object.entries(photosByStopId)) {
      out[stopId] = { id: stopId, tripId: activeTripId, stopId, dataUrl };
    }
    return out;
  }, [activeTripId, photosByStopId]);

  return (
    <div className="min-h-screen bg-[#F9F6F2] text-[#1A1D46] flex flex-col">
      {/* Top Bar */}
      <header className="bg-white/85 backdrop-blur-md border-b border-[#E3DCD4] sticky top-0 z-40">
        <div className="max-w-[1440px] mx-auto pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] sm:px-6 h-13 sm:h-15 flex items-center justify-between gap-3 sm:gap-8">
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
              className="p-2 -ml-1 text-[#3B3B5E] hover:text-[#1A1D46] hover:bg-[#EDE7DF] rounded-xl transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <a
              href={window.location.pathname}
              onClick={(e) => {
                e.preventDefault();
                exitSharedLinkView();
                setSelectedTripId(null);
              }}
              className="text-[15px] sm:text-lg font-bold tracking-tight text-[#1A1D46] whitespace-nowrap shrink-0 truncate"
            >
              TripPlanner by Title.1k
            </a>
          </div>

          {/* Zone 2: Minimal Spacer */}
          <div className="flex-1" />

          {/* Zone 3: Install App Action */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </header>
      <OfflineIndicator />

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
            className={`fixed inset-0 bg-[#1A1D46]/35 backdrop-blur-xs transition-opacity duration-250 ${
              mobileSidebarOpen ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <aside
            className={`relative z-10 w-72 max-w-[85vw] h-full bg-white border-r border-[#E3DCD4] shadow-xl flex flex-col transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
              mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            <div className="px-4 py-3 border-b border-[#E3DCD4] flex items-center justify-between gap-2 shrink-0">
              <span className="text-sm font-bold tracking-tight text-[#1A1D46] truncate">
                TripPlanner by Title.1k
              </span>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 -mr-1 text-[#6E6C80] hover:text-[#1A1D46] hover:bg-[#EDE7DF] rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex-1 flex flex-col justify-end space-y-2.5">
              <div className="text-xs font-semibold text-[#1A1D46]">
                บัญชีผู้ใช้
              </div>
              {authError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-[11px] text-red-700">
                  {authError}
                </div>
              )}
              <GoogleSignInButton
                onClick={() => void handleSignIn()}
                disabled={authBusy}
                label={authBusy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบด้วย Google'}
              />
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      {!authReady ? (
        <main className="flex-1 flex items-center justify-center p-8">
          <div className="text-sm text-[#6E6C80]">กำลังเปิดแผนทริปของคุณ…</div>
        </main>
      ) : !user ? (
        /* Signed-Out Landing Page */
        <main className="flex-1 flex flex-col">
          <section className="flex-1 max-w-[1160px] w-full mx-auto pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] sm:px-8 lg:px-10 py-10 sm:py-14 lg:py-16 flex items-center">
            <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              <div className="lg:col-span-6 flex flex-col justify-center max-w-[480px]">
                <p className="text-[13px] font-medium text-[#8C6D6D] tracking-wide mb-3">
                  สมุดจดทริปส่วนตัว
                </p>

                <h1 className="text-[2rem] sm:text-[2.65rem] font-bold tracking-[-0.02em] text-[#1A1D46] leading-[1.22] text-balance">
                  จดแผนทริปไว้ที่เดียว
                  <span className="block text-[#3B3B5E]">จะได้ไม่ต้องไล่หาในแชท</span>
                </h1>

                <p className="mt-5 text-[15px] sm:text-base text-[#5C5A6E] leading-[1.75]">
                  ทำไว้ใช้เองกับเพื่อนเวลาไปเที่ยว เก็บแพลนแต่ละวัน ที่พัก ตั๋วบิน
                  ปักหมุดร้านที่อยากแวะ แล้วช่วยกันหารค่าทริปง่ายๆ
                </p>

                <p className="mt-4 text-xs sm:text-[13px] text-[#7A7789] tracking-wide">
                  ตารางเวลา · แผนที่ · ที่พักและเที่ยวบิน · หารค่าใช้จ่าย
                </p>

                {incomingShareId && (
                  <div className="mt-6 px-4 py-3.5 bg-[#F1E3E3]/80 border border-[#E2CECE] rounded-2xl text-[13px] text-[#1A1D46] leading-relaxed">
                    มีลิงก์ทริปแชร์มาให้คุณ กดเข้าสู่ระบบด้านล่างเพื่อเปิดดูได้เลย
                  </div>
                )}

                {authError && (
                  <div className="mt-5 px-4 py-3 bg-red-50 border border-red-200 rounded-2xl text-[13px] text-red-700 leading-relaxed">
                    {authError}
                  </div>
                )}

                <div className="mt-8 flex flex-col items-start gap-2.5">
                  <GoogleSignInButton
                    onClick={() => void handleSignIn()}
                    disabled={authBusy}
                    label={authBusy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบด้วย Google'}
                  />
                  <span className="text-xs text-[#8A8798]">
                    ล็อกอินไว้เพื่อให้เปิดดูทริปต่อได้จากทุกเครื่อง และแชร์ให้เพื่อนดูผ่านลิงก์ได้
                  </span>
                </div>
              </div>

              <div id="presets-gallery" className="lg:col-span-6 w-full">
                <div className="grid grid-cols-2 gap-3.5 sm:gap-5 items-start">
                  <div className="space-y-3.5 sm:space-y-5">
                    <figure className="bg-white p-1.5 sm:p-2 rounded-2xl border border-[#E6DFD7] shadow-[0_8px_28px_rgba(26,29,70,0.05)]">
                      <div className="aspect-[4/5] overflow-hidden rounded-xl bg-[#EDE7DF]">
                        <img
                          src={COVER_IMAGES.kyoto.src}
                          alt={COVER_IMAGES.kyoto.alt}
                          fetchPriority="high"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <figcaption className="px-1 pt-2 pb-1 text-[11px] sm:text-xs text-[#6E6C80]">
                        {COVER_IMAGES.kyoto.label}
                      </figcaption>
                    </figure>

                    <figure className="bg-white p-1.5 sm:p-2 rounded-2xl border border-[#E6DFD7] shadow-[0_8px_28px_rgba(26,29,70,0.05)]">
                      <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[#EDE7DF]">
                        <img
                          src={COVER_IMAGES.alpine.src}
                          alt={COVER_IMAGES.alpine.alt}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <figcaption className="px-1 pt-2 pb-1 text-[11px] sm:text-xs text-[#6E6C80]">
                        {COVER_IMAGES.alpine.label}
                      </figcaption>
                    </figure>
                  </div>

                  <div className="space-y-3.5 sm:space-y-5 pt-6 sm:pt-10">
                    <figure className="bg-white p-1.5 sm:p-2 rounded-2xl border border-[#E6DFD7] shadow-[0_8px_28px_rgba(26,29,70,0.05)]">
                      <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[#EDE7DF]">
                        <img
                          src={COVER_IMAGES.coast.src}
                          alt={COVER_IMAGES.coast.alt}
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <figcaption className="px-1 pt-2 pb-1 text-[11px] sm:text-xs text-[#6E6C80]">
                        {COVER_IMAGES.coast.label}
                      </figcaption>
                    </figure>

                    <figure className="bg-white p-1.5 sm:p-2 rounded-2xl border border-[#E6DFD7] shadow-[0_8px_28px_rgba(26,29,70,0.05)]">
                      <div className="aspect-[4/5] overflow-hidden rounded-xl bg-[#EDE7DF]">
                        <img
                          src={COVER_IMAGES.city.src}
                          alt={COVER_IMAGES.city.alt}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <figcaption className="px-1 pt-2 pb-1 text-[11px] sm:text-xs text-[#6E6C80]">
                        {COVER_IMAGES.city.label}
                      </figcaption>
                    </figure>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <footer className="max-w-[1160px] w-full mx-auto pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] sm:px-8 lg:px-10 py-6 border-t border-[#E8E1D9] flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs text-[#8A8798]">
            <span>ทำไว้ใช้วางแผนทริปกับเพื่อน · แวะเข้ามาใช้ด้วยกันได้เลย</span>
            <span className="font-medium text-[#6E6C80]">TripPlanner by Title.1k</span>
          </footer>
        </main>
      ) : (
        /* Signed-In Workspace */
        (() => {
          const renderSidebarNav = (isDrawer: boolean) => (
            <div
              className={`bg-white flex flex-col ${
                isDrawer
                  ? 'h-full'
                  : 'border border-[#E3DCD4] rounded-3xl overflow-hidden shadow-[0_4px_20px_rgba(40,48,88,0.04)]'
              }`}
            >
              {isDrawer && (
                <div className="px-4 py-3.5 border-b border-[#E6DFD7] flex items-center justify-between gap-2 shrink-0">
                  <span className="text-sm font-bold tracking-tight text-[#1A1D46] truncate">
                    TripPlanner by Title.1k
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileSidebarOpen(false)}
                    aria-label="Close navigation menu"
                    className="p-2 -mr-1 text-[#6E6C80] hover:text-[#1A1D46] hover:bg-[#EDE7DF] rounded-xl transition-colors cursor-pointer"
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
                    setSelectedTripId(null);
                    if (isDrawer) setMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs sm:text-sm rounded-2xl transition-colors whitespace-nowrap cursor-pointer ${
                    !incomingShareId && !selectedTripId
                      ? 'bg-[#E5F6EE] text-[#17553B] font-semibold'
                      : 'text-[#3B3B5E] hover:bg-[#F9F6F2] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Home className="w-4 h-4 shrink-0" />
                    <span>หน้าหลัก</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    {visibleOwnedTrips.length + visibleSharedTrips.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    exitSharedLinkView();
                    setActiveCollectionTab('mine');
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs sm:text-sm rounded-2xl transition-colors whitespace-nowrap cursor-pointer ${
                    !incomingShareId && activeCollectionTab === 'mine'
                      ? 'bg-[#F1E3E3] text-[#3B3B5E] font-semibold'
                      : 'text-[#3B3B5E] hover:bg-[#F9F6F2] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <FolderOpen className="w-4 h-4 shrink-0" />
                    <span>ทริปของฉัน</span>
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
                  className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs sm:text-sm rounded-2xl transition-colors whitespace-nowrap cursor-pointer ${
                    !incomingShareId && activeCollectionTab === 'shared'
                      ? 'bg-[#F1ECFF] text-[#4C328E] font-semibold'
                      : 'text-[#3B3B5E] hover:bg-[#F9F6F2] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Users className="w-4 h-4 shrink-0" />
                    <span>ที่แชร์มา</span>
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
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-[#1A1D46] hover:bg-[#F1E3E3] rounded-2xl transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>สร้างทริปใหม่</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSettingsModalOpen(true);
                    if (isDrawer) setMobileSidebarOpen(false);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs text-[#3B3B5E] hover:bg-[#F9F6F2] font-medium rounded-lg transition-colors whitespace-nowrap"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Settings className="w-4 h-4 shrink-0" />
                    <span>ตั้งค่า</span>
                  </span>
                  <span className="font-mono text-[10px] text-[#6E6C80]">
                    {autoMapsTravel ? 'อัตโนมัติ' : 'กำหนดเอง'}
                  </span>
                </button>
              </nav>

              {/* Trips List */}
              <div className="border-t border-[#E3DCD4] flex-1 min-h-0 flex flex-col">
                <div className="px-4 py-2.5 border-b border-[#EDE7DF] flex items-center justify-between shrink-0">
                  <h2 className="text-xs font-semibold text-[#3B3B5E]">
                    {activeCollectionTab === 'mine' ? 'ทริปของคุณ' : 'ทริปที่แชร์มา'}
                  </h2>
                  <span className="font-mono text-[11px] text-[#6E6C80] tabular-nums">
                    {allUserTrips.length}
                  </span>
                </div>

                {!tripsLoaded ? (
                  <div className="p-4 space-y-2.5">
                    <div className="h-12 rounded-lg bg-[#EDE7DF] animate-pulse" />
                    <div className="h-12 rounded-lg bg-[#EDE7DF] animate-pulse" />
                  </div>
                ) : allUserTrips.length === 0 ? (
                  <div className="p-5 text-center">
                    <p className="text-xs text-[#6E6C80]">
                      {activeCollectionTab === 'mine' ? 'ยังไม่มีทริป' : 'ยังไม่มีทริปที่แชร์มา'}
                    </p>
                    {activeCollectionTab === 'mine' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTrip(null);
                          setTripModalOpen(true);
                          if (isDrawer) setMobileSidebarOpen(false);
                        }}
                        className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1A1D46] bg-[#F1E3E3] hover:bg-[#E4CACA] rounded-lg transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>ทริปใหม่</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    className={`divide-y divide-[#EDE7DF] overflow-y-auto ${
                      isDrawer ? 'flex-1' : 'max-h-[460px]'
                    }`}
                  >
                    {allUserTrips.map((trip) => {
                      const isSelected = !incomingShareId && selectedTripId === trip.id;
                      const roleText =
                        trip.ownerUid === user.uid
                          ? 'เจ้าของ'
                          : userEmail && trip.editorEmails.includes(userEmail)
                            ? 'แก้ไขได้'
                            : 'ดูอย่างเดียว';
                      return (
                        <button
                          key={trip.id}
                          type="button"
                          onClick={() => {
                            exitSharedLinkView();
                            setSelectedTripId(trip.id);
                            if (isDrawer) setMobileSidebarOpen(false);
                          }}
                          className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                            isSelected ? 'bg-[#F1E3E3]/85' : 'hover:bg-[#F9F6F2]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-sm font-semibold leading-[1.5] py-0.5 truncate ${
                                isSelected ? 'text-[#3B3B5E]' : 'text-[#1A1D46]'
                              }`}
                            >
                              {trip.title}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-[#6E6C80] leading-[1.6] py-0.5 truncate">
                            {trip.destination}
                          </div>
                          <div className="mt-1 text-[11px] text-[#9A94A3] font-mono tabular-nums flex items-center gap-1.5">
                            <span>{trip.dayCount} วัน</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans">{roleText}</span>
                            {trip.sharedEmails.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-sans">
                                  แชร์ {trip.sharedEmails.length}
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
              <div className="border-t border-[#E6DFD7] p-3.5 bg-[#F8F5F1] space-y-2.5 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full border border-[#E2E5F2] overflow-hidden flex items-center justify-center bg-[#1A1D46] text-white text-xs font-semibold shrink-0">
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName || 'บัญชีผู้ใช้'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span>{(user.displayName || user.email || 'T')[0].toUpperCase()}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#1A1D46] truncate">
                      {user.displayName || 'ผู้ใช้ Google'}
                    </div>
                    <div className="text-[11px] text-[#6E6C80] truncate">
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
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#1A1D46] bg-white hover:bg-[#F1E3E3] border border-[#E3DCD4] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <RefreshCw className="w-3 h-3 shrink-0" />
                    <span>สลับบัญชี</span>
                  </button>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => {
                      if (isDrawer) setMobileSidebarOpen(false);
                      void handleSignOut();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[#3B3B5E] bg-white hover:bg-red-50 hover:text-red-700 border border-[#E3DCD4] rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <LogOut className="w-3 h-3 shrink-0" />
                    <span>ออกจากระบบ</span>
                  </button>
                </div>
              </div>
            </div>
          );

          return (
            <div className="flex-1 max-w-[1440px] w-full mx-auto pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] sm:px-6 py-3 sm:py-6 flex flex-col lg:flex-row gap-3 sm:gap-6 lg:gap-0">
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
                  className={`fixed inset-0 bg-[#1A1D46]/35 backdrop-blur-xs transition-opacity duration-250 ${
                    mobileSidebarOpen ? 'opacity-100' : 'opacity-0'
                  }`}
                />
                <aside
                  className={`relative z-10 w-72 max-w-[85vw] h-full bg-white border-r border-[#E3DCD4] shadow-xl transition-transform duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] ${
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
          <main className="flex-1 min-w-0 space-y-3 sm:space-y-4 pb-28">
            {incomingShareId ? (
              /* Shared Link Viewer */
              shareLoadError ? (
                <div className="bg-white border border-[#E3DCD4] rounded-xl p-8 text-center">
                  <h2 className="text-base font-semibold text-[#1A1D46]">
                    ไม่พบทริปที่แชร์มา
                  </h2>
                  <p className="mt-1.5 text-sm text-[#6E6C80]">{shareLoadError}</p>
                  <button
                    type="button"
                    onClick={exitSharedLinkView}
                    className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#1A1D46] hover:bg-[#2B2E59] rounded-lg"
                  >
                    กลับไปหน้าทริปของฉัน
                  </button>
                </div>
              ) : !sharedSnapshot ? (
                <div className="bg-white border border-[#E3DCD4] rounded-xl p-10 text-center text-sm text-[#6E6C80]">
                  กำลังโหลดทริปที่แชร์มา…
                </div>
              ) : (
                <>
                  {/* Shared Trip Header */}
                  <div className="relative rounded-xl overflow-hidden border border-[#E3DCD4] bg-[#1A1D46] text-white">
                    <img
                      src={COVER_IMAGES[sharedSnapshot.trip.coverPreset]?.src || COVER_IMAGES.kyoto.src}
                      alt={sharedSnapshot.trip.destination}
                      fetchPriority="high"
                      decoding="async"
                      className="w-full h-28 sm:h-48 object-cover opacity-65"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#1A1D46]/90 via-[#1A1D46]/45 to-transparent p-3 sm:p-6 flex flex-col justify-end">
                      <div className="flex flex-wrap items-end justify-between gap-2 sm:gap-4">
                        <div className="min-w-0">
                          <div className="text-[11px] sm:text-xs text-[#F9F6F2] flex items-center gap-1.5 leading-[1.5] truncate">
                            <span>แชร์โดย {sharedSnapshot.trip.ownerDisplayName}</span>
                            <span aria-hidden="true">·</span>
                            <span>{sharedSnapshot.trip.destination}</span>
                          </div>
                          <div className="text-[10px] sm:text-xs text-[#F9F6F2]/90 font-mono tabular-nums flex items-center gap-1 mt-0.5">
                            <Calendar className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span>
                              {formatDateRange(
                                sharedSnapshot.trip.startDate,
                                sharedSnapshot.trip.endDate
                              )}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{sharedSnapshot.trip.dayCount} วัน</span>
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
                            ปิด
                          </button>
                          <button
                            type="button"
                            disabled={isCloningShare}
                            onClick={() => void handleCloneSharedTrip()}
                            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-white bg-[#1A1D46] hover:bg-[#1A1D46] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                          >
                            <CopyPlus className="w-3.5 h-3.5" />
                            <span>
                              {isCloningShare ? 'กำลังบันทึก…' : 'คัดลอกเก็บไว้'}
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
              /* Main App Home Page — All Trip Banners */
              !tripsLoaded ? (
                <div className="space-y-4">
                  <div className="h-8 w-40 rounded-xl bg-[#E6DFD7] animate-pulse" />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="h-44 rounded-3xl bg-[#E6DFD7] animate-pulse" />
                    <div className="h-44 rounded-3xl bg-[#E6DFD7] animate-pulse" />
                  </div>
                </div>
              ) : visibleOwnedTrips.length === 0 && visibleSharedTrips.length === 0 ? (
                <div className="bg-white border border-[#E3DCD4] rounded-3xl overflow-hidden shadow-[0_4px_20px_rgba(40,48,88,0.04)]">
                  <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
                    <div className="md:col-span-7 p-8 flex flex-col justify-center">
                      <div className="w-12 h-12 rounded-2xl bg-[#F1E3E3] text-[#3B3B5E] flex items-center justify-center mb-4">
                        <FolderOpen className="w-6 h-6" />
                      </div>
                      <h2 className="text-2xl font-bold text-[#1A1D46]">ยังไม่มีทริป</h2>
                      <div className="mt-6">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTrip(null);
                            setTripModalOpen(true);
                          }}
                          className="inline-flex items-center gap-2 min-h-[46px] px-5 text-sm font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] rounded-2xl shadow-sm transition-colors cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>สร้างทริปใหม่</span>
                        </button>
                      </div>
                    </div>
                    <div className="md:col-span-5 min-h-[240px]">
                      <img
                        src={COVER_IMAGES.kyoto.src}
                        alt={COVER_IMAGES.kyoto.alt}
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1A1D46]">
                        ทริปทั้งหมด
                      </h1>
                      <p className="text-sm text-[#6E6C80] tabular-nums">
                        {visibleOwnedTrips.length + visibleSharedTrips.length} ทริป
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTrip(null);
                        setTripModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-4 text-sm font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] rounded-2xl shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>สร้างทริปใหม่</span>
                    </button>
                  </div>

                  {(() => {
                    const renderTripBanner = (trip: Trip, shared: boolean) => {
                      const canEditThisTrip =
                        !shared ||
                        Boolean(userEmail && trip.editorEmails.includes(userEmail));
                      return (
                        <button
                          key={trip.id}
                          type="button"
                          onClick={() => {
                            setActiveCollectionTab(shared ? 'shared' : 'mine');
                            setSelectedTripId(trip.id);
                          }}
                          className="group relative w-full h-44 sm:h-52 rounded-3xl overflow-hidden border border-[#E3DCD4] bg-[#1A1D46] text-white text-left shadow-[0_6px_24px_rgba(40,48,88,0.08)] hover:shadow-[0_12px_30px_rgba(40,48,88,0.14)] active:scale-[0.99] transition-all cursor-pointer"
                        >
                          <img
                            src={COVER_IMAGES[trip.coverPreset]?.src || COVER_IMAGES.kyoto.src}
                            alt={trip.destination}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover opacity-80 transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#1A1D46]/90 via-[#1A1D46]/38 to-[#1A1D46]/12 p-4 sm:p-5 flex flex-col justify-between">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {shared ? (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F1ECFF]/92 text-[#4C328E] text-[11px] font-semibold backdrop-blur-xs truncate max-w-[190px]">
                                    <Users className="w-3 h-3 shrink-0" />
                                    <span className="truncate">
                                      {trip.ownerName} · {canEditThisTrip ? 'แก้ไขได้' : 'ดูอย่างเดียว'}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-white/20 text-white text-[11px] font-semibold backdrop-blur-xs tabular-nums">
                                    {trip.dayCount} วัน
                                  </span>
                                )}
                                {!shared && trip.sharedEmails.length > 0 && (
                                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#F1E3E3]/90 text-[#3B3B5E] text-[11px] font-semibold backdrop-blur-xs tabular-nums">
                                    <Users className="w-3 h-3" />
                                    {trip.sharedEmails.length}
                                  </span>
                                )}
                              </div>
                              <span className="w-9 h-9 rounded-full bg-white/20 group-hover:bg-white/30 backdrop-blur-xs flex items-center justify-center shrink-0 transition-colors">
                                <ChevronRight className="w-5 h-5 text-white" />
                              </span>
                            </div>

                            <div className="min-w-0">
                              <div className="text-xs text-[#F9F6F2] flex items-center gap-1.5 truncate">
                                <MapPin className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{trip.destination}</span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-[#F9F6F2]/90 flex items-center gap-1.5 leading-none">
                                <Calendar className="w-3 h-3 shrink-0 block" />
                                <span className="tabular-nums leading-tight truncate">
                                  {formatDateRange(trip.startDate, trip.endDate)}
                                  {shared ? ` · ${trip.dayCount} วัน` : ''}
                                </span>
                              </div>
                              <h2 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight leading-tight line-clamp-1">
                                {trip.title}
                              </h2>
                            </div>
                          </div>
                        </button>
                      );
                    };

                    return (
                      <div className="space-y-6">
                        {visibleOwnedTrips.length > 0 && (
                          <section className="space-y-3">
                            <div className="flex items-center gap-2">
                              <FolderOpen className="w-4 h-4 text-[#1A1D46]" />
                              <h2 className="text-sm font-bold text-[#1A1D46]">ทริปของฉัน</h2>
                              <span className="px-2 py-0.5 rounded-full bg-[#F1E3E3] text-[#3B3B5E] text-[11px] font-bold tabular-nums">
                                {visibleOwnedTrips.length}
                              </span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {visibleOwnedTrips.map((trip) => renderTripBanner(trip, false))}
                            </div>
                          </section>
                        )}

                        {visibleSharedTrips.length > 0 && (
                          <section className="space-y-3">
                            <div className="flex items-center gap-2">
                              <Users className="w-4 h-4 text-[#6C52BD]" />
                              <h2 className="text-sm font-bold text-[#1A1D46]">ที่แชร์มา</h2>
                              <span className="px-2 py-0.5 rounded-full bg-[#F1ECFF] text-[#4C328E] text-[11px] font-bold tabular-nums">
                                {visibleSharedTrips.length}
                              </span>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {visibleSharedTrips.map((trip) => renderTripBanner(trip, true))}
                            </div>
                          </section>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )
            ) : (
              /* Active Trip Workspace */
              <>
                {/* Trip Cover Banner */}
                {(() => {
                  const renderTripActions = (mobileBar: boolean) => (
                    <div
                      className={
                        mobileBar
                          ? 'flex sm:hidden items-center gap-2 mt-2.5'
                          : 'hidden sm:flex items-center gap-2 shrink-0'
                      }
                    >
                      <button
                        type="button"
                        onClick={() => setShareModalOpen(true)}
                        className={
                          mobileBar
                            ? 'flex-1 inline-flex items-center justify-center gap-1.5 h-[38px] px-3 text-xs font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] rounded-2xl transition-colors whitespace-nowrap cursor-pointer shadow-2xs'
                            : 'inline-flex items-center gap-1.5 min-h-[38px] px-4 text-xs font-semibold text-white bg-[#1A1D46] hover:bg-[#2B2E59] rounded-2xl transition-colors whitespace-nowrap cursor-pointer'
                        }
                      >
                        <Share2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          แชร์
                          {isOwner && activeTrip.sharedEmails.length > 0
                            ? ` (${activeTrip.sharedEmails.length})`
                            : ''}
                        </span>
                      </button>
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTrip(activeTrip);
                              setTripModalOpen(true);
                            }}
                            className={
                              mobileBar
                                ? 'flex-1 inline-flex items-center justify-center gap-1.5 h-[38px] px-3 text-xs font-semibold text-[#1A1D46] bg-white hover:bg-[#F1E3E3] border border-[#E3DCD4] rounded-2xl transition-colors whitespace-nowrap cursor-pointer shadow-2xs'
                                : 'inline-flex items-center gap-1 min-h-[38px] px-3.5 text-xs font-medium text-white bg-white/18 hover:bg-white/28 backdrop-blur-xs rounded-2xl transition-colors whitespace-nowrap cursor-pointer'
                            }
                            aria-label="แก้ไขทริป"
                          >
                            <Edit3 className="w-3.5 h-3.5 shrink-0" />
                            <span>แก้ไข</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTrip(true)}
                            className={
                              mobileBar
                                ? 'h-[38px] w-[38px] shrink-0 inline-flex items-center justify-center text-[#8F243E] bg-[#FDECEF] hover:bg-[#FBDCE3] border border-[#F5CBD4] rounded-2xl transition-colors cursor-pointer'
                                : 'min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-white/85 hover:text-white bg-white/18 hover:bg-[#C94B69]/90 backdrop-blur-xs rounded-2xl transition-colors cursor-pointer'
                            }
                            aria-label="ลบทริป"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      {!isOwner && (
                        <div
                          className={
                            mobileBar
                              ? 'inline-flex items-center justify-center gap-1.5 h-[38px] px-3 text-xs font-medium text-[#3B3B5E] bg-white border border-[#E3DCD4] rounded-2xl whitespace-nowrap'
                              : 'inline-flex items-center gap-1 px-2.5 py-1 text-xs text-white/90 bg-white/15 backdrop-blur-xs rounded-lg whitespace-nowrap'
                          }
                        >
                          <Users className="w-3.5 h-3.5 shrink-0" />
                          <span>{isEditor ? 'แก้ไขได้' : 'ดูอย่างเดียว'}</span>
                        </div>
                      )}
                    </div>
                  );

                  return (
                    <div>
                      <div className="relative rounded-3xl overflow-hidden border border-[#E3DCD4] bg-[#1A1D46] text-white shadow-[0_6px_24px_rgba(40,48,88,0.08)]">
                        <img
                          src={COVER_IMAGES[activeTrip.coverPreset]?.src || COVER_IMAGES.kyoto.src}
                          alt={activeTrip.destination}
                          fetchPriority="high"
                          decoding="async"
                          className="absolute inset-0 w-full h-full object-cover opacity-72"
                        />
                        <div className="relative z-10 min-h-[156px] sm:min-h-[188px] bg-gradient-to-t from-[#1A1D46]/88 via-[#1A1D46]/35 to-[#1A1D46]/20 p-3.5 sm:p-5 flex flex-col justify-between gap-4">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedTripId(null)}
                              className="inline-flex items-center gap-1 min-h-[34px] px-3 rounded-full bg-white/20 hover:bg-white/30 backdrop-blur-xs text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                              <span>ทริปทั้งหมด</span>
                            </button>
                          </div>
                          <div className="flex items-end justify-between gap-3 sm:gap-4">
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] sm:text-xs text-[#F9F6F2] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-[1.45]">
                                <span className="inline-flex items-center gap-1 min-w-0">
                                  <MapPin className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                                  <span className="break-words">{activeTrip.destination}</span>
                                </span>
                                {!isOwner && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="break-words">
                                      {activeTrip.ownerName}
                                    </span>
                                  </>
                                )}
                              </div>
                              <div className="mt-1 text-[11px] sm:text-xs text-[#F9F6F2]/92 flex items-start sm:items-center gap-1.5 leading-snug">
                                <Calendar className="w-3.5 h-3.5 shrink-0 mt-0.5 sm:mt-0 block" />
                                <span className="tabular-nums leading-snug">
                                  {formatDateRange(activeTrip.startDate, activeTrip.endDate)} ·{' '}
                                  {activeTrip.dayCount} วัน
                                </span>
                              </div>
                              <h1 className="mt-1 text-xl sm:text-3xl font-bold tracking-tight leading-[1.35] break-words sm:line-clamp-2">
                                {activeTrip.title}
                              </h1>
                              {activeTrip.notes && (
                                <p className="mt-1 text-xs text-[#F9F6F2]/90 line-clamp-1 max-w-2xl hidden sm:block">
                                  {activeTrip.notes}
                                </p>
                              )}
                            </div>

                            {/* Desktop Trip Actions */}
                            {renderTripActions(false)}
                          </div>
                        </div>
                      </div>

                      {/* Mobile Trip Actions Below Banner */}
                      {renderTripActions(true)}

                      {/* Quick Access Strip: Wishlist & Checklist */}
                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPlanInsertMode(false);
                            setPlanEditMode(false);
                            setWorkspaceTab((prev) =>
                              prev === 'wishlist' ? 'timetable' : 'wishlist'
                            );
                          }}
                          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-[38px] px-3.5 rounded-2xl text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                            workspaceTab === 'wishlist'
                              ? 'bg-[#FFF3DC] text-[#7B4B0D] border-[#E7C98A]'
                              : 'bg-white text-[#3B3B5E] border-[#E3DCD4] hover:bg-[#F9F6F2]'
                          }`}
                        >
                          <Bookmark className="w-3.5 h-3.5 shrink-0" />
                          <span>อยากไป</span>
                          {(() => {
                            const count =
                              wishlistLoadedTripId === activeTripId
                                ? wishlistItems.length
                                : (wishlistCount ?? 0);
                            return count > 0 ? (
                              <span className="tabular-nums opacity-80">({count})</span>
                            ) : null;
                          })()}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPlanInsertMode(false);
                            setPlanEditMode(false);
                            setWorkspaceTab((prev) =>
                              prev === 'checklist' ? 'timetable' : 'checklist'
                            );
                          }}
                          className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-[38px] px-3.5 rounded-2xl text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                            workspaceTab === 'checklist'
                              ? 'bg-[#E5F6EE] text-[#17553B] border-[#B8E0CE]'
                              : 'bg-white text-[#3B3B5E] border-[#E3DCD4] hover:bg-[#F9F6F2]'
                          }`}
                        >
                          <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                          <span>เช็กลิสต์</span>
                          {(() => {
                            const total =
                              checklistLoadedTripId === activeTripId
                                ? checklistItems.length
                                : (checklistSummary?.total ?? 0);
                            const checked =
                              checklistLoadedTripId === activeTripId
                                ? checklistItems.filter((i) => i.isChecked).length
                                : (checklistSummary?.checked ?? 0);
                            return total > 0 ? (
                              <span className="tabular-nums opacity-80">
                                ({checked}/{total})
                              </span>
                            ) : null;
                          })()}
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {workspaceTab === 'wishlist' ? (
                  <TabErrorBoundary resetKey={`${activeTrip.id}-wishlist`}>
                    <Suspense
                      fallback={
                        <div className="rounded-2xl bg-white border border-[#E3DCD4] p-8 flex items-center justify-center text-xs text-[#6E6C80]">
                          กำลังโหลด...
                        </div>
                      }
                    >
                      <WishlistView
                        trip={activeTrip}
                        items={wishlistItems}
                        currentUserUid={user?.uid || ''}
                        canEdit={isEditor}
                        addSignal={wishlistAddSignal}
                        onNotify={showToast}
                        onScheduleItem={(item) => {
                          const targetDay = selectedDay === 'all' ? 1 : selectedDay;
                          setEditingStop(null);
                          setStopModalDefaultDay(targetDay);
                          setPendingWishlistMoveId(item.id);
                          setStopModalPreset({
                            dayNumber: targetDay,
                            startTime: '10:00',
                            endTime: '11:30',
                            isBackup: false,
                            category: item.category,
                            prefillPlace: {
                              placeName: item.placeName,
                              formattedAddress: item.formattedAddress,
                              hasCoords: item.hasCoords,
                              lat: item.lat,
                              lng: item.lng,
                              mapsUrl: item.mapsUrl,
                              notes: item.notes,
                            },
                          });
                          setStopModalOpen(true);
                        }}
                      />
                    </Suspense>
                  </TabErrorBoundary>
                ) : workspaceTab === 'checklist' ? (
                  <TabErrorBoundary resetKey={`${activeTrip.id}-checklist`}>
                    <Suspense
                      fallback={
                        <div className="rounded-2xl bg-white border border-[#E3DCD4] p-8 flex items-center justify-center text-xs text-[#6E6C80]">
                          กำลังโหลด...
                        </div>
                      }
                    >
                      <ChecklistView
                        trip={activeTrip}
                        items={checklistItems}
                        tripMembers={tripMembers}
                        currentUserUid={user?.uid || ''}
                        canEdit={isEditor}
                        addSignal={checklistAddSignal}
                        onNotify={showToast}
                      />
                    </Suspense>
                  </TabErrorBoundary>
                ) : workspaceTab === 'transport' ? (
                  <TabErrorBoundary resetKey={`${activeTrip.id}-transport`}>
                    <Suspense
                      fallback={
                        <div className="rounded-2xl bg-white border border-[#E3DCD4] p-8 flex items-center justify-center text-xs text-[#6E6C80]">
                          กำลังโหลด...
                        </div>
                      }
                    >
                      <TransportView
                        trip={activeTrip}
                        flights={flights}
                        expenses={expenses}
                        budgetSettings={budgetSettings}
                        tripMembers={tripMembers}
                        currentUserUid={user?.uid || ''}
                        currentUserName={currentUserName}
                        canEdit={isEditor}
                        addFlightSignal={transportAddSignal}
                        onNotify={showToast}
                      />
                    </Suspense>
                  </TabErrorBoundary>
                ) : workspaceTab === 'hotel' ? (
                  <TabErrorBoundary resetKey={`${activeTrip.id}-hotel`}>
                    <Suspense
                      fallback={
                        <div className="rounded-2xl bg-white border border-[#E3DCD4] p-8 flex items-center justify-center text-xs text-[#6E6C80]">
                          กำลังโหลด...
                        </div>
                      }
                    >
                      <HotelView
                        trip={activeTrip}
                        stops={stops}
                        photosByStopId={hotelPhotosByStopId}
                        canEdit={isEditor}
                        onEditStop={(stop) => {
                          setEditingStop(stop);
                          setStopModalPreset(null);
                          setStopModalDefaultDay(stop.dayNumber);
                          setStopModalOpen(true);
                        }}
                        onAddStay={(preset, prefill) => {
                          const targetDay =
                            prefill?.suggestedDay || (selectedDay === 'all' ? 1 : selectedDay);
                          setEditingStop(null);
                          setStopModalDefaultDay(targetDay);
                          setStopModalPreset({
                            dayNumber: targetDay,
                            startTime: preset === 'checkout' ? '11:00' : '15:00',
                            endTime: preset === 'checkout' ? '11:30' : '16:00',
                            isBackup: false,
                            category: 'lodging',
                            highlightPreset: preset === 'lodging' ? undefined : preset,
                            prefillPlace: prefill
                              ? {
                                  placeName: prefill.placeName,
                                  formattedAddress: prefill.formattedAddress,
                                  hasCoords: prefill.hasCoords,
                                  lat: prefill.lat,
                                  lng: prefill.lng,
                                  mapsUrl: prefill.mapsUrl,
                                }
                              : undefined,
                          });
                          setStopModalOpen(true);
                        }}
                        onOpenDay={(dayNumber) => {
                          setSelectedDay(dayNumber);
                          setWorkspaceTab('timetable');
                        }}
                      />
                    </Suspense>
                  </TabErrorBoundary>
                ) : workspaceTab === 'budget' ? (
                  <TabErrorBoundary resetKey={`${activeTrip.id}-budget`}>
                    <Suspense
                      fallback={
                        <div className="rounded-2xl bg-white border border-[#E3DCD4] p-8 flex items-center justify-center text-xs text-[#6E6C80]">
                          กำลังโหลด...
                        </div>
                      }
                    >
                      <BudgetView
                        trip={activeTrip}
                        expenses={expenses}
                        budgetSettings={budgetSettings}
                        currentUserUid={user?.uid || ''}
                        currentUserName={currentUserName}
                        canEdit={isEditor}
                        addExpenseSignal={budgetAddSignal}
                        onNotify={showToast}
                      />
                    </Suspense>
                  </TabErrorBoundary>
                ) : (
                  /* Full-Width Timetable & Day Map Workspace */
                  <TimetableView
                    tripTitle={activeTrip.title}
                    onNotify={showToast}
                    stops={allSourceStops}
                    expensesByStopId={expensesByStopId}
                    dayHeaders={dayHeaders}
                    onSaveDayHeader={
                      isEditor
                        ? async (dayNumber, title) => {
                            await saveTripDayHeader(activeTrip.id, dayNumber, title);
                          }
                        : undefined
                    }
                    dayCount={activeTrip.dayCount}
                    startDate={activeTrip.startDate}
                    selectedDay={selectedDay}
                    onSelectDay={setSelectedDay}
                    selectedStopId={selectedStopId}
                    onSelectStop={setSelectedStopId}
                    canEdit={isEditor}
                    viewMode={planViewMode}
                    onViewModeChange={setPlanViewMode}
                    editMode={planEditMode}
                    onEditModeChange={setPlanEditMode}
                    insertMode={planInsertMode}
                    onInsertModeChange={setPlanInsertMode}
                    hideFab
                    onAddStop={(day, preset) => {
                      setEditingStop(null);
                      setStopModalDefaultDay(day);
                      if (preset) {
                        setStopModalPreset({
                          dayNumber: day,
                          startTime: preset.startTime,
                          endTime: preset.endTime,
                          isBackup: false,
                          insertBetween: preset.insertBetween,
                        });
                      } else {
                        setStopModalPreset(null);
                      }
                      setStopModalOpen(true);
                    }}
                    onAddBackupStop={(anchorStop) => {
                      setEditingStop(null);
                      setStopModalDefaultDay(anchorStop.dayNumber);
                      setStopModalPreset({
                        dayNumber: anchorStop.dayNumber,
                        startTime: anchorStop.startTime,
                        endTime: anchorStop.endTime,
                        isBackup: true,
                      });
                      setStopModalOpen(true);
                    }}
                    onSwitchBackupToMain={handleSwitchBackupToMain}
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
                            if (dayStops[i].category !== 'transit' && !dayStops[i].isBackup) {
                              prevPlace = dayStops[i];
                              break;
                            }
                          }
                          for (let i = idx + 1; i < dayStops.length; i += 1) {
                            if (dayStops[i].category !== 'transit' && !dayStops[i].isBackup) {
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
                      setStopModalPreset(null);
                      setStopModalDefaultDay(stop.dayNumber);
                      setStopModalOpen(true);
                    }}
                    onDeleteStop={(stop) => void handleDeleteStop(stop)}
                    onSwapStopTimes={handleSwapStopTimes}
                    onMoveStopToEmptyDay={handleMoveStopToEmptyDay}
                  />
                )}

                {/* Unified Enlarged Floating Bottom Dock with Center Edit Tab */}
                {dockFabOpen && (
                  <div
                    className="fixed inset-0 z-30"
                    aria-hidden="true"
                    onClick={() => setDockFabOpen(false)}
                  />
                )}
                <div className="fixed bottom-[max(0.9rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-1rem)] max-w-[440px] sm:max-w-[560px]">
                  <nav
                    aria-label="หมวดหมู่ทริป"
                    className="relative flex items-center justify-between gap-1 sm:gap-1.5 px-2 py-2 sm:px-2.5 sm:py-2 rounded-full bg-white/92 backdrop-blur-xl border border-[#E3DCD4] shadow-[0_14px_40px_rgba(38,46,84,0.16)]"
                  >
                    {(
                      [
                        { id: 'timetable', label: 'แผน', Icon: Calendar, activeBg: 'bg-[#F1E3E3] text-[#3B3B5E]' },
                        { id: 'transport', label: 'เดินทาง', Icon: Plane, activeBg: 'bg-[#E7F6F9] text-[#155A6B]' },
                      ] as const
                    ).map(({ id, label, Icon, activeBg }) => {
                      const active = workspaceTab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setDockFabOpen(false);
                            setPlanInsertMode(false);
                            setPlanEditMode(false);
                            setWorkspaceTab(id);
                          }}
                          className={`flex-1 min-w-0 min-h-[54px] sm:min-h-[56px] px-1.5 sm:px-3.5 rounded-full flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-[11px] sm:text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                            active
                              ? activeBg
                              : 'text-[#6E6C80] hover:text-[#1A1D46] hover:bg-[#F9F6F2]'
                          }`}
                        >
                          <Icon className="w-[19px] h-[19px] shrink-0" />
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}

                    {isEditor && (
                      <div className="relative shrink-0 mx-0.5 sm:mx-1">
                        <button
                          type="button"
                          onClick={() => {
                            setDockFabOpen(false);
                            if (workspaceTab === 'timetable') {
                              if (planViewMode === 'map') {
                                setEditingStop(null);
                                setStopModalPreset(null);
                                setStopModalDefaultDay(selectedDay === 'all' ? 1 : selectedDay);
                                setStopModalOpen(true);
                                return;
                              }
                              if (planInsertMode) {
                                setPlanInsertMode(false);
                                return;
                              }
                              setPlanEditMode(false);
                              const dayStops =
                                selectedDay === 'all'
                                  ? allSourceStops
                                  : allSourceStops.filter((s) => s.dayNumber === selectedDay);
                              if (dayStops.length === 0) {
                                setEditingStop(null);
                                setStopModalPreset(null);
                                setStopModalDefaultDay(selectedDay === 'all' ? 1 : selectedDay);
                                setStopModalOpen(true);
                              } else {
                                setPlanInsertMode(true);
                              }
                              return;
                            }
                            if (workspaceTab === 'transport') {
                              setTransportAddSignal((n) => n + 1);
                              return;
                            }
                            if (workspaceTab === 'hotel') {
                              const targetDay = selectedDay === 'all' ? 1 : selectedDay;
                              setEditingStop(null);
                              setStopModalDefaultDay(targetDay);
                              setStopModalPreset({
                                dayNumber: targetDay,
                                startTime: '15:00',
                                endTime: '16:00',
                                isBackup: false,
                                category: 'lodging',
                                highlightPreset: 'checkin',
                              });
                              setStopModalOpen(true);
                              return;
                            }
                            if (workspaceTab === 'budget') {
                              setBudgetAddSignal((n) => n + 1);
                              return;
                            }
                            if (workspaceTab === 'wishlist') {
                              setWishlistAddSignal((n) => n + 1);
                              return;
                            }
                            if (workspaceTab === 'checklist') {
                              setChecklistAddSignal((n) => n + 1);
                            }
                          }}
                          aria-label={
                            workspaceTab === 'timetable' && planInsertMode
                              ? 'ยกเลิกการแทรก'
                              : workspaceTab === 'transport'
                                ? 'เพิ่มเที่ยวบิน'
                                : workspaceTab === 'budget'
                                  ? 'เพิ่มค่าใช้จ่าย'
                                  : workspaceTab === 'hotel'
                                    ? 'เพิ่มที่พัก'
                                    : workspaceTab === 'wishlist'
                                      ? 'เพิ่มสถานที่ที่อยากไป'
                                      : workspaceTab === 'checklist'
                                        ? 'เพิ่มรายการเช็กลิสต์'
                                        : 'เพิ่มสถานที่'
                          }
                          className={`min-h-[66px] sm:min-h-[62px] min-w-[84px] sm:min-w-[120px] px-3 sm:px-5 -my-2 rounded-full shadow-[0_10px_28px_rgba(26,29,70,0.28)] flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-[11px] sm:text-sm font-bold transition-all active:scale-95 whitespace-nowrap cursor-pointer ${
                            workspaceTab === 'timetable' && planInsertMode
                              ? 'bg-[#464E6B] hover:bg-[#3A415A] text-white'
                              : 'bg-[#1A1D46] hover:bg-[#2B2E59] text-white'
                          }`}
                        >
                          {workspaceTab === 'timetable' && planInsertMode ? (
                            <>
                              <X className="w-[22px] h-[22px] shrink-0" />
                              <span>ยกเลิก</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-[22px] h-[22px] shrink-0" />
                              <span>เพิ่ม</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {(
                      [
                        { id: 'hotel', label: 'ที่พัก', Icon: BedDouble, activeBg: 'bg-[#F1ECFF] text-[#4C328E]' },
                        { id: 'budget', label: 'งบ', Icon: Wallet, activeBg: 'bg-[#E5F6EE] text-[#17553B]' },
                      ] as const
                    ).map(({ id, label, Icon, activeBg }) => {
                      const active = workspaceTab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setDockFabOpen(false);
                            setPlanInsertMode(false);
                            setPlanEditMode(false);
                            setWorkspaceTab(id);
                          }}
                          className={`flex-1 min-w-0 min-h-[54px] sm:min-h-[56px] px-1.5 sm:px-3.5 rounded-full flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-[11px] sm:text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                            active
                              ? activeBg
                              : 'text-[#6E6C80] hover:text-[#1A1D46] hover:bg-[#F9F6F2]'
                          }`}
                        >
                          <Icon className="w-[19px] h-[19px] shrink-0" />
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}
                  </nav>
                </div>

                {toastMsg && (
                  <div className="fixed bottom-[max(6.2rem,calc(env(safe-area-inset-bottom)+5.5rem))] left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#1A1D46]/92 backdrop-blur-md text-white text-xs sm:text-sm font-semibold shadow-lg whitespace-nowrap animate-dock-menu pointer-events-none">
                    {toastMsg}
                  </div>
                )}
              </>
            )}
          </main>
        </div>
          );
        })()
      )}

      {/* Modals (lazy-loaded on demand) */}
      <Suspense fallback={null}>
        {tripModalOpen && (
          <TripModal
            isOpen={tripModalOpen}
            initialTrip={editingTrip}
            initialMembers={
              editingTrip && editingTrip.id === activeTrip?.id
                ? budgetSettings?.memberNames?.length
                  ? budgetSettings.memberNames
                  : tripMembers
                : undefined
            }
            defaultNewMembers={defaultNewTripMembers}
            onClose={() => {
              setTripModalOpen(false);
              setEditingTrip(null);
            }}
            onSave={handleSaveTrip}
          />
        )}

        {activeTrip && stopModalOpen && (
          <StopModal
            isOpen={stopModalOpen}
            dayCount={activeTrip.dayCount}
            tripStartDate={activeTrip.startDate}
            defaultDay={stopModalDefaultDay}
            existingStops={stops}
            initialStop={editingStop}
            initialSlotPreset={stopModalPreset}
            initialUploadedPhoto={editingStop ? photosByStopId[editingStop.id] : ''}
            initialExpense={editingStop ? expensesByStopId[editingStop.id] ?? null : null}
            defaultCurrency={budgetSettings?.currency || 'THB'}
            tripMembers={tripMembers}
            currentUserName={currentUserName}
            savedLocations={savedLocations}
            wishlistItems={wishlistItems}
            onSelectWishlistItem={(itemId) => setPendingWishlistMoveId(itemId)}
            onSaveLocation={
              user
                ? async (input, existingId) => {
                    await saveUserLocation(user.uid, input, existingId);
                  }
                : undefined
            }
            onDeleteSavedLocation={
              user
                ? async (locationId) => {
                    await deleteUserSavedLocation(user.uid, locationId);
                  }
                : undefined
            }
            onClose={() => {
              setStopModalOpen(false);
              setEditingStop(null);
              setStopModalPreset(null);
              setPendingWishlistMoveId(null);
            }}
            onSave={handleSaveStop}
            onDeleteStop={(stop) => void handleDeleteStop(stop)}
            onAddBackupFromEdit={(stop) => {
              setEditingStop(null);
              setStopModalDefaultDay(stop.dayNumber);
              setStopModalPreset({
                dayNumber: stop.dayNumber,
                startTime: stop.startTime,
                endTime: stop.endTime,
                isBackup: true,
              });
              setStopModalOpen(true);
            }}
          />
        )}

        {activeTrip && travelModalOpen && (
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
        )}

        {activeTrip && shareModalOpen && (
          <ShareTripModal
            isOpen={shareModalOpen}
            trip={activeTrip}
            stops={stops}
            isOwner={isOwner}
            onClose={() => setShareModalOpen(false)}
            onSavePdf={() => {
              setShareModalOpen(false);
              setPdfModalOpen(true);
            }}
            onUpdateCollaborators={async (sharedEmails, editorEmails, shareId) => {
              await updateTripCollaborators(
                activeTrip.id,
                sharedEmails,
                editorEmails,
                shareId
              );
            }}
            onPublishShareLink={async (isActive) => {
              const latestPhotos =
                photosLoadedTripId === activeTrip.id
                  ? photosByStopId
                  : await fetchTripPhotos(activeTrip.id);
              if (photosLoadedTripId !== activeTrip.id) {
                setPhotosByStopId(latestPhotos);
                setPhotosLoadedTripId(activeTrip.id);
              }
              return publishOrSyncShareLink(activeTrip, stops, latestPhotos, isActive);
            }}
          />
        )}

        {activeTrip && pdfModalOpen && (
          <TripPdfSheet
            isOpen={pdfModalOpen}
            trip={activeTrip}
            stops={stops}
            flights={flights}
            expenses={expenses}
            budgetSettings={budgetSettings}
            dayHeaders={dayHeaders}
            currentUserName={user?.displayName || user?.email?.split('@')[0] || ''}
            onClose={() => setPdfModalOpen(false)}
          />
        )}

        {settingsModalOpen && (
          <SettingsModal
            isOpen={settingsModalOpen}
            autoMapsTravel={autoMapsTravel}
            onChangeAutoMapsTravel={setAutoMapsTravel}
            savedLocations={savedLocations}
            onSaveLocation={
              user
                ? async (input, existingId) => {
                    await saveUserLocation(user.uid, input, existingId);
                  }
                : undefined
            }
            onDeleteSavedLocation={
              user
                ? async (locationId) => {
                    await deleteUserSavedLocation(user.uid, locationId);
                  }
                : undefined
            }
            onClose={() => setSettingsModalOpen(false)}
          />
        )}
      </Suspense>

      {confirmDeleteTrip &&
        activeTrip &&
        createPortal(
          <div
            className="fixed inset-0 z-[70] bg-[#1A1D46]/40 backdrop-blur-[3px] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-trip-modal-title"
            onClick={() => setConfirmDeleteTrip(false)}
          >
            <div
              className="animate-sheet-up bg-white border border-[#E3DCD4] rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-6 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-[#FDECEF] text-[#8F243E] mx-auto flex items-center justify-center">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <h2
                    id="delete-trip-modal-title"
                    className="text-base font-bold text-[#1A1D46]"
                  >
                    ยืนยันการลบทริป
                  </h2>
                  <p className="text-[13px] text-[#6E6C80] leading-relaxed">
                    คุณต้องการลบทริป{' '}
                    <span className="font-semibold text-[#1A1D46]">
                      “{activeTrip.title}”
                    </span>{' '}
                    ใช่หรือไม่? แผนการเดินทาง เที่ยวบิน ที่พัก และงบประมาณในทริปนี้จะถูกลบถาวร
                  </p>
                </div>
              </div>
              <div className="px-5 py-3.5 border-t border-[#E6DFD7] bg-[#F9F6F2] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteTrip(false)}
                  className="flex-1 h-[40px] px-4 text-[13px] font-semibold text-[#3B3B5E] bg-[#EDE7DF] hover:bg-[#E3DCD4] rounded-xl transition-colors cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteTrip()}
                  className="flex-1 h-[40px] px-4 text-[13px] font-semibold text-white bg-[#B3264B] hover:bg-[#961F3E] rounded-xl transition-colors cursor-pointer"
                >
                  ลบทริป
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '';
const MAPS_LIBRARIES = ['places', 'routes', 'marker'];

export default function AuthenticatedApp({ initialUser }: { initialUser: User }) {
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
      <WorkspaceApp initialUser={initialUser} />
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
