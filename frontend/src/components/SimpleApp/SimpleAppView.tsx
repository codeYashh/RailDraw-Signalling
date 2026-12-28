import React, { useState, useEffect, useRef, useCallback } from 'react';
import { DrawingProject, DrawingVariant, PlacedSymbol, SymbolItem } from '../../types/drawing';
import { DimensionProposal } from '../../services/promptParser';
import {
  extractSpecFromText,
  validateDiagramSpec,
  buildProjectFromSpec,
  createHelpExampleSpec,
} from '../../services/diagramPipeline';
import { DiagramSpec, InputSourceType } from '../../types/spec';
import { InteractiveSymbolDef } from '../Canvas/InteractiveSymbols';
import { buildPdfFromSvg, exportSvgToPdf } from '../../services/pdfExport';
import { renderSvgToDataUrl } from '../../services/canvasExport';
import {
  getSavedDrawings,
  saveDrawingRecord,
  updateRecordThumbnail,
  deleteSavedRecord,
  SavedDrawingRecord,
} from '../../services/storageService';
import {
  savePngToPhone,
  sharePngNatively,
  sharePdfNatively,
  triggerAndroidVoice,
  hasNativeContinuousVoice,
  startNativeContinuousVoice,
  pauseNativeContinuousVoice,
  stopNativeContinuousVoice,
  setNativeContinuousVoiceLang,
  openAppPermissionSettings,
  syncAndroidSystemBars,
  notifyAppExit,
  consumePendingSharedImages,
  SharedImageItem,
} from '../../services/androidBridge';
import { CANVAS_CONFIG, STORAGE_KEYS, UI_LIMITS } from '../../constants/uiConstants';
import { SplashScreen } from '../Brand/SplashScreen';
import { Toast, ToastState } from '../ui/Toast';
import { HistoryDrawer } from './HistoryDrawer';
import { HomeComposer } from './HomeComposer';
import { ResultWorkspace } from './ResultWorkspace';
import { SymbolPickerSheet } from './SymbolPickerSheet';
import { ShareSheet } from './ShareSheet';
import { SketchImportModal } from './SketchImportModal';
import { SpecReviewModal } from './SpecReviewModal';
import { SketchHelpModal } from './SketchHelpModal';
import { ContinuousVoiceController, VoiceLang, VoiceStatus } from '../../services/voiceEngine';

const PROMPT_DRAFT_KEY = 'raildraw_prompt_draft_v1';

interface SimpleAppViewProps {
  project: DrawingProject;
  symbols: Record<string, SymbolItem>;
  onUpdateProject: (newProject: DrawingProject) => void;
  onOpenUpdates?: () => void;
  isUpdateAvailable?: boolean;
  isDark?: boolean;
  onToggleTheme?: () => void;
}

export const SimpleAppView: React.FC<SimpleAppViewProps> = ({
  project,
  symbols,
  onUpdateProject,
  onOpenUpdates,
  isUpdateAvailable,
  isDark: propIsDark,
  onToggleTheme: propOnToggleTheme,
}) => {
  const [internalDark, setInternalDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.THEME_MODE);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });

  const isDark = propIsDark !== undefined ? propIsDark : internalDark;
  const toggleTheme = propOnToggleTheme || (() => setInternalDark((prev) => !prev));

  useEffect(() => {
    if (propIsDark === undefined) {
      try {
        localStorage.setItem(STORAGE_KEYS.THEME_MODE, isDark ? 'dark' : 'light');
      } catch {
        // Ignore storage failures in restricted contexts
      }
      syncAndroidSystemBars(isDark);
    }
  }, [isDark, propIsDark]);

  const [screen, setScreen] = useState<'home' | 'result'>('home');
  const [promptText, setPromptText] = useState<string>(() => {
    try {
      return localStorage.getItem(PROMPT_DRAFT_KEY) || '';
    } catch {
      return '';
    }
  });
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle');
  const [voiceLang, setVoiceLang] = useState<VoiceLang>('en-IN');
  const [voiceInterim, setVoiceInterim] = useState<string>('');
  const [inactivitySecondsLeft, setInactivitySecondsLeft] = useState<number | null>(null);
  const [showOpenMicSettings, setShowOpenMicSettings] = useState<boolean>(false);
  const isListening = voiceStatus === 'listening';
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [dimensionProposal, setDimensionProposal] = useState<DimensionProposal | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
  const [historyItems, setHistoryItems] = useState<SavedDrawingRecord[]>(() => getSavedDrawings());
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const voiceCtrlRef = useRef<ContinuousVoiceController | null>(null);
  const pendingHistoryIdRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastBackTriggerRef = useRef<number>(0);

  // Autosave draft prompt so work is never lost on rotation, crash, or app close
  useEffect(() => {
    try {
      if (promptText) localStorage.setItem(PROMPT_DRAFT_KEY, promptText);
      else localStorage.removeItem(PROMPT_DRAFT_KEY);
    } catch {
      // ignore storage quota errors
    }
  }, [promptText]);

  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [selectedSymbolId, setSelectedSymbolId] = useState<string | null>(null);
  const [isSymbolPickerOpen, setIsSymbolPickerOpen] = useState<boolean>(false);
  const [isShareSheetOpen, setIsShareSheetOpen] = useState<boolean>(false);
  const [isBusyExport, setIsBusyExport] = useState<boolean>(false);
  const [undoStack, setUndoStack] = useState<DrawingProject[]>([]);
  const sketchInputRef = useRef<HTMLInputElement | null>(null);
  const [sketchImageUrl, setSketchImageUrl] = useState<string | null>(null);
  const [sketchFileName, setSketchFileName] = useState<string>('');
  const [isSketchModalOpen, setIsSketchModalOpen] = useState<boolean>(false);
  const [inputSourceType, setInputSourceType] = useState<InputSourceType>('typed');
  const [pendingSpec, setPendingSpec] = useState<DiagramSpec | null>(null);
  const [isSpecReviewOpen, setIsSpecReviewOpen] = useState<boolean>(false);
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const [isLoadingShare, setIsLoadingShare] = useState<boolean>(false);
  const [sharedPickerItems, setSharedPickerItems] = useState<SharedImageItem[] | null>(null);
  const [pendingReplaceItem, setPendingReplaceItem] = useState<SharedImageItem | null>(null);

  const handleSketchFileSelected = useCallback((file: File) => {
    if (!file || !file.type.startsWith('image/')) {
      setErrorMessage('Please upload an image file (JPG, PNG, or photo) of your hand sketch.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSketchImageUrl(reader.result);
        setSketchFileName(file.name || 'hand_sketch.jpg');
        setIsSketchModalOpen(true);
        setErrorMessage(null);
      }
    };
    reader.onerror = () => {
      setErrorMessage('Could not read the selected sketch image.');
    };
    reader.readAsDataURL(file);
  }, []);

  const triggerSketchUpload = useCallback(() => {
    if (sketchInputRef.current) {
      sketchInputRef.current.value = '';
      sketchInputRef.current.click();
    }
  }, []);

  const pushUndoSnapshot = useCallback((snapshot: DrawingProject) => {
    setUndoStack((prev) => [...prev.slice(-19), JSON.parse(JSON.stringify(snapshot))]);
  }, []);

  const handleUpdateProjectWithUndo = useCallback(
    (nextProject: DrawingProject) => {
      pushUndoSnapshot(project);
      onUpdateProject(nextProject);
    },
    [project, onUpdateProject, pushUndoSnapshot]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      onUpdateProject(last);
      setSelectedSymbolId(null);
      return prev.slice(0, -1);
    });
  }, [onUpdateProject]);

  // Master single-step back navigation for phone gestures, back buttons, and edge swipes
  const handleBack = useCallback((): boolean => {
    const now = Date.now();
    if (now - lastBackTriggerRef.current < 350) {
      return true; // Debounce rapid back triggers
    }
    lastBackTriggerRef.current = now;

    // 0. Close share overlays, spec review, or sketch scanner modal if open
    if (isLoadingShare) {
      setIsLoadingShare(false);
      return true;
    }
    if (pendingReplaceItem) {
      setPendingReplaceItem(null);
      return true;
    }
    if (sharedPickerItems) {
      setSharedPickerItems(null);
      return true;
    }
    if (isSpecReviewOpen) {
      setIsSpecReviewOpen(false);
      return true;
    }
    if (isSketchModalOpen) {
      setIsSketchModalOpen(false);
      return true;
    }
    // 1. Close symbol picker sheet if open
    if (isSymbolPickerOpen) {
      setIsSymbolPickerOpen(false);
      return true;
    }
    // 2. Close share sheet if open
    if (isShareSheetOpen) {
      setIsShareSheetOpen(false);
      return true;
    }
    // 3. Close history sidebar if open
    if (isSidebarOpen) {
      setIsSidebarOpen(false);
      return true;
    }
    // 4. Deselect symbol or exit edit mode
    if (selectedSymbolId) {
      setSelectedSymbolId(null);
      return true;
    }
    if (isEditMode) {
      setIsEditMode(false);
      return true;
    }
    // 5. If on drawing result workspace, return to home
    if (screen === 'result') {
      setIsEditMode(false);
      setSelectedSymbolId(null);
      setScreen('home');
      return true;
    }
    // 6. On home screen: ask Android to show "Press back again to exit" (prevents accidental full exit)
    notifyAppExit();
    return false;
  }, [isLoadingShare, pendingReplaceItem, sharedPickerItems, isSpecReviewOpen, isSketchModalOpen, isSymbolPickerOpen, isShareSheetOpen, isSidebarOpen, selectedSymbolId, isEditMode, screen]);

  const openSharedImageItem = useCallback((item: SharedImageItem) => {
    setSketchImageUrl(item.dataUrl);
    setSketchFileName(item.name || 'shared_sketch.jpg');
    setIsSketchModalOpen(true);
    setErrorMessage(null);
    setSharedPickerItems(null);
    setPendingReplaceItem(null);
  }, []);

  const handleIncomingSharedImages = useCallback(
    (images: SharedImageItem[]) => {
      if (!images || images.length === 0) return;
      if (images.length > 1) {
        setSharedPickerItems(images);
        return;
      }
      const single = images[0];
      if (screen === 'result') {
        setPendingReplaceItem(single);
        return;
      }
      openSharedImageItem(single);
    },
    [screen, openSharedImageItem]
  );

  // Listen for Android share-target intents (cold start, backgrounded, or already open)
  useEffect(() => {
    const consume = () => {
      const payload = consumePendingSharedImages();
      if (!payload) return;
      setIsLoadingShare(false);
      if (!payload.ok) {
        setErrorMessage(payload.error || 'Could not open the shared image.');
        return;
      }
      if (payload.images && payload.images.length > 0) {
        handleIncomingSharedImages(payload.images);
      }
    };

    window.__onSharedImagesLoading = () => {
      setIsLoadingShare(true);
      setErrorMessage(null);
    };
    window.__onSharedImagesReady = () => {
      consume();
    };

    // Check immediately in case the app was cold-started via a share intent
    consume();

    return () => {
      delete window.__onSharedImagesLoading;
      delete window.__onSharedImagesReady;
    };
  }, [handleIncomingSharedImages]);

  // Connect to Android native back button & gesture navigation
  useEffect(() => {
    (window as any).__onHardwareBack = () => {
      handleBack();
    };
    return () => {
      delete (window as any).__onHardwareBack;
    };
  }, [handleBack]);

  // Left-swipe drawer gesture: swipe from left (left-to-right) opens left sidebar; swipe left closes it
  useEffect(() => {
    let touchStartX = 0;
    let touchStartY = 0;
    let startedInInput = false;
    let startedInCanvas = false;
    let gestureHandled = false;
    let tracking = false;

    const tryHandleSwipe = (clientX: number, clientY: number, minDx: number) => {
      if (!tracking || gestureHandled) return;
      const dx = clientX - touchStartX;
      const dy = clientY - touchStartY;

      if (Math.abs(dy) > 80 || Math.abs(dy) > Math.abs(dx)) {
        return;
      }

      if (isSidebarOpen) {
        if (dx < -minDx) {
          gestureHandled = true;
          setIsSidebarOpen(false);
        }
        return;
      }

      if (isSymbolPickerOpen || isShareSheetOpen) return;

      const allowOpenFromHome =
        screen === 'home' && (!startedInInput || touchStartX < 72);
      const allowOpenFromResult =
        screen === 'result' && !isEditMode && (touchStartX < 56 || !startedInCanvas);

      if ((allowOpenFromHome || allowOpenFromResult) && dx > minDx) {
        gestureHandled = true;
        setHistoryItems(getSavedDrawings());
        setIsSidebarOpen(true);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        tracking = false;
        return;
      }
      tracking = true;
      gestureHandled = false;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      const target = e.target as HTMLElement | null;
      startedInInput = Boolean(target?.closest('textarea, input, select'));
      startedInCanvas = Boolean(target?.closest('#rail-cad-canvas'));
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || gestureHandled || e.touches.length !== 1) return;
      tryHandleSwipe(e.touches[0].clientX, e.touches[0].clientY, 72);
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!tracking || gestureHandled || e.changedTouches.length !== 1) {
        tracking = false;
        return;
      }
      tryHandleSwipe(e.changedTouches[0].clientX, e.changedTouches[0].clientY, 50);
      tracking = false;
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [isSidebarOpen, isSymbolPickerOpen, isShareSheetOpen, screen, isEditMode]);

  const showToast = useCallback((nextToast: ToastState) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(nextToast);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, UI_LIMITS.TOAST_DURATION_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    const controller = new ContinuousVoiceController({
      createRecognizer: () => (SpeechRecognition ? new SpeechRecognition() : null),
      initialLang: 'en-IN',
      initialBuffer: (() => {
        try {
          return localStorage.getItem(PROMPT_DRAFT_KEY) || '';
        } catch {
          return '';
        }
      })(),
      onStateChange: (st) => {
        setVoiceStatus(st.status);
        setVoiceLang(st.lang);
        setVoiceInterim(st.interim);
        setInactivitySecondsLeft(st.inactivitySecondsLeft);
        setPromptText(st.buffer);
        if (st.buffer.trim()) {
          setInputSourceType('voice');
        }
        if (st.error) {
          setErrorMessage(st.error);
        }
      },
    });
    voiceCtrlRef.current = controller;

    window.__onAndroidVoiceResult = (transcript: string) => {
      const cleaned = String(transcript || '').trim();
      if (!cleaned) return;
      setPromptText((prev) => {
        const next = prev.trim() ? `${prev.trim()} ${cleaned}` : cleaned;
        controller.setBuffer(next);
        return next;
      });
      setInputSourceType('voice');
      setErrorMessage(null);
      setShowOpenMicSettings(false);
    };

    window.__onNativeVoiceEvent = (type: string, payload: string) => {
      if (type === 'state') {
        const st = payload as VoiceStatus;
        setVoiceStatus(st);
        if (st === 'listening') {
          setErrorMessage(null);
          setShowOpenMicSettings(false);
        } else if (st === 'idle' || st === 'paused') {
          setVoiceInterim('');
          setInactivitySecondsLeft(null);
        }
      } else if (type === 'partial') {
        setVoiceInterim(String(payload || ''));
      } else if (type === 'final') {
        const cleaned = String(payload || '').trim();
        if (cleaned) {
          setPromptText((prev) => (prev.trim() ? `${prev.trim()} ${cleaned}` : cleaned));
          setInputSourceType('voice');
          setErrorMessage(null);
          setShowOpenMicSettings(false);
        }
        setVoiceInterim('');
      } else if (type === 'countdown') {
        const n = payload ? Number(payload) : NaN;
        setInactivitySecondsLeft(Number.isFinite(n) && n > 0 ? n : null);
      } else if (type === 'error') {
        setErrorMessage(String(payload || 'Voice input failed.'));
        setShowOpenMicSettings(false);
      } else if (type === 'perm_denied_forever') {
        setErrorMessage(String(payload || 'Microphone permission is required.'));
        setShowOpenMicSettings(true);
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        if (hasNativeContinuousVoice()) {
          pauseNativeContinuousVoice();
        } else {
          controller.handleBackground();
        }
      }
    };
    const handleNativePause = () => {
      if (hasNativeContinuousVoice()) {
        pauseNativeContinuousVoice();
      } else {
        controller.handleBackground();
      }
    };
    (window as any).__onAppPause = handleNativePause;
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handleNativePause);

    return () => {
      controller.destroy();
      voiceCtrlRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handleNativePause);
      delete window.__onAndroidVoiceResult;
      delete window.__onNativeVoiceEvent;
      delete (window as any).__onAppPause;
    };
  }, []);

  useEffect(() => {
    if (screen !== 'result' || !pendingHistoryIdRef.current) return;
    const recordId = pendingHistoryIdRef.current;

    const timer = window.setTimeout(async () => {
      const svg = document.querySelector('svg#rail-cad-canvas') as SVGSVGElement | null;
      if (svg) {
        try {
          const thumb = await renderSvgToDataUrl(
            svg,
            CANVAS_CONFIG.THUMBNAIL_WIDTH,
            CANVAS_CONFIG.THUMBNAIL_HEIGHT,
            'image/jpeg',
            0.8
          );
          setHistoryItems(updateRecordThumbnail(recordId, thumb));
        } catch {
          // Ignore thumbnail errors
        }
      }
      pendingHistoryIdRef.current = null;
    }, UI_LIMITS.THUMBNAIL_CAPTURE_DELAY_MS);

    return () => window.clearTimeout(timer);
  }, [screen, project]);

  const toggleMic = () => {
    // 1. Inside Android APK: ALWAYS use native Android SpeechRecognizer directly
    // (Android System WebView does NOT reliably support webkitSpeechRecognition!)
    if (hasNativeContinuousVoice()) {
      if (voiceStatus === 'listening') {
        stopNativeContinuousVoice();
        return;
      }
      setErrorMessage(null);
      setShowOpenMicSettings(false);
      startNativeContinuousVoice(voiceLang);
      return;
    }

    // 2. Web browser path: use resilient ContinuousVoiceController
    const ctrl = voiceCtrlRef.current;
    if (!ctrl) return;

    if (voiceStatus === 'listening') {
      ctrl.stop();
      return;
    }

    setErrorMessage(null);
    setShowOpenMicSettings(false);
    ctrl.setBuffer(promptText);
    const hasWebSpeech = Boolean(
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    );
    if (hasWebSpeech && ctrl.start()) {
      return;
    }

    if (triggerAndroidVoice(voiceLang)) {
      setErrorMessage(null);
      return;
    }

    setErrorMessage('Voice recognition is unavailable in this browser. Enter details manually.');
  };

  const pauseOrResumeMic = () => {
    if (hasNativeContinuousVoice()) {
      if (voiceStatus === 'listening') {
        pauseNativeContinuousVoice();
      } else {
        setErrorMessage(null);
        setShowOpenMicSettings(false);
        startNativeContinuousVoice(voiceLang);
      }
      return;
    }
    const ctrl = voiceCtrlRef.current;
    if (!ctrl) return;
    if (voiceStatus === 'listening') {
      ctrl.pause();
    } else {
      setErrorMessage(null);
      ctrl.setBuffer(promptText);
      ctrl.resume();
    }
  };

  const toggleVoiceLang = () => {
    const next: VoiceLang = voiceLang === 'en-IN' ? 'hi-IN' : 'en-IN';
    if (hasNativeContinuousVoice()) {
      setNativeContinuousVoiceLang(next);
    } else {
      voiceCtrlRef.current?.setLang(next);
    }
    setVoiceLang(next);
  };

  const clearVoicePrompt = () => {
    if (hasNativeContinuousVoice()) {
      stopNativeContinuousVoice();
    }
    voiceCtrlRef.current?.clear();
    setPromptText('');
    setVoiceInterim('');
    setErrorMessage(null);
    setShowOpenMicSettings(false);
    setDimensionProposal(null);
    setInputSourceType('typed');
  };

  const commitGeneratedProject = (
    nextProject: DrawingProject,
    notice?: string,
    confirmedSpec?: DiagramSpec
  ) => {
    setErrorMessage(null);
    setDimensionProposal(null);
    setIsEditMode(false);
    setSelectedSymbolId(null);
    setUndoStack([]);
    onUpdateProject(nextProject);

    const rec = saveDrawingRecord(nextProject, '', promptText.trim(), confirmedSpec);
    pendingHistoryIdRef.current = rec.id;
    setActiveHistoryId(rec.id);
    setHistoryItems(getSavedDrawings());
    setScreen('result');
    if (notice) {
      showToast({ message: notice, tone: 'success' });
    }
  };

  const handleGenerate = async () => {
    if (!promptText.trim()) {
      setErrorMessage('Enter a signalling cable route description before generating.');
      return;
    }

    setErrorMessage(null);
    setDimensionProposal(null);
    const source: 'typed' | 'voice' = inputSourceType === 'voice' ? 'voice' : 'typed';
    const outcome = await extractSpecFromText(promptText, source);

    if (!outcome.ok) {
      setErrorMessage(outcome.message);
      return;
    }

    const validation = validateDiagramSpec(outcome.data);
    if (validation.status === 'unreadable') {
      setErrorMessage('Could not read a diagram from this input');
      return;
    }

    // If all extracted details are complete and consistent, generate immediately!
    if (validation.status === 'valid') {
      try {
        const project = buildProjectFromSpec(outcome.data);
        const totalLen = project.segments.reduce((acc, s) => acc + s.length, 0);
        commitGeneratedProject(
          project,
          `Generated diagram for ${project.startNode.id} to ${project.endNode.id} (${totalLen} m).`,
          outcome.data
        );
        return;
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Please review the extracted details.');
      }
    }

    // Only open the edit form when something is missing, inconsistent, or unclear
    setPendingSpec(outcome.data);
    setIsSpecReviewOpen(true);
  };

  const handleChangeDrawingVariant = (variant: DrawingVariant) => {
    onUpdateProject({
      ...project,
      settings: {
        ...project.settings,
        drawingVariant: variant,
      },
    });
  };

  const handleSavePng = async () => {
    setIsBusyExport(true);
    try {
      const svg = document.querySelector('svg#rail-cad-canvas') as SVGSVGElement | null;
      if (!svg) {
        showToast({ message: 'Drawing sheet is still rendering.', tone: 'error', onRetry: handleSavePng });
        return;
      }

      const pngUrl = await renderSvgToDataUrl(
        svg,
        CANVAS_CONFIG.PNG_EXPORT_WIDTH,
        CANVAS_CONFIG.PNG_EXPORT_HEIGHT,
        'image/png',
        1.0
      );
      const fileName = `RailDraw_${project.startNode.id}_to_${project.endNode.id}_${Date.now()}.png`;
      const result = savePngToPhone(pngUrl, fileName);

      const thumb = await renderSvgToDataUrl(
        svg,
        CANVAS_CONFIG.THUMBNAIL_WIDTH,
        CANVAS_CONFIG.THUMBNAIL_HEIGHT,
        'image/jpeg',
        0.8
      );
      const currentList = getSavedDrawings();
      if (activeHistoryId && currentList.some((r) => r.id === activeHistoryId)) {
        setHistoryItems(updateRecordThumbnail(activeHistoryId, thumb));
      } else {
        const saved = saveDrawingRecord(project, thumb, promptText.trim());
        setActiveHistoryId(saved.id);
        setHistoryItems(getSavedDrawings());
      }

      if (result.ok) {
        showToast({ message: `PNG saved (${result.location})`, tone: 'success' });
      } else {
        showToast({
          message: result.error || 'Could not save PNG image.',
          tone: 'error',
          onRetry: handleSavePng,
        });
      }
    } catch {
      showToast({ message: 'Failed to export PNG image.', tone: 'error', onRetry: handleSavePng });
    } finally {
      setIsBusyExport(false);
    }
  };

  const handleSavePdf = async () => {
    setIsBusyExport(true);
    try {
      const svg = document.querySelector('svg#rail-cad-canvas') as SVGSVGElement | null;
      if (!svg) {
        showToast({ message: 'Drawing sheet is not ready.', tone: 'error', onRetry: handleSavePdf });
        return;
      }
      const fileName = `RailDraw_${project.startNode.id}_to_${project.endNode.id}_${Date.now()}.pdf`;
      const res = await exportSvgToPdf(svg, 'A3', fileName);
      showToast({ message: `A3 PDF saved (${res.location})`, tone: 'success' });
    } catch (err: any) {
      showToast({
        message: err?.message || 'Failed to save A3 PDF.',
        tone: 'error',
        onRetry: handleSavePdf,
      });
    } finally {
      setIsBusyExport(false);
    }
  };

  const handleShareAsImage = async () => {
    setIsShareSheetOpen(false);
    setIsBusyExport(true);

    try {
      const svg = document.querySelector('svg#rail-cad-canvas') as SVGSVGElement | null;
      if (!svg) {
        showToast({ message: 'Drawing sheet is not ready to share.', tone: 'error', onRetry: handleShareAsImage });
        return;
      }

      // Render crisp full-resolution PNG (exact 960:600 ratio -> 2880x1800)
      const pngUrl = await renderSvgToDataUrl(
        svg,
        2880,
        1800,
        'image/png',
        1.0
      );
      const fileName = `RailDraw_${project.startNode.id}_to_${project.endNode.id}_${Date.now()}.png`;

      // Share ONLY the image (empty caption — no prompt or extra text, just like Gallery)
      if (sharePngNatively(pngUrl, fileName, '')) return;

      const blob = await (await fetch(pngUrl)).blob();
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file] });
          return;
        } catch {
          return;
        }
      }

      savePngToPhone(pngUrl, fileName);
      showToast({ message: 'PNG downloaded for sharing.', tone: 'info' });
    } catch {
      showToast({ message: 'Could not share PNG image.', tone: 'error', onRetry: handleShareAsImage });
    } finally {
      setIsBusyExport(false);
    }
  };

  const handleShareAsPdf = async () => {
    setIsShareSheetOpen(false);
    setIsBusyExport(true);
    const shareTitle = `RailDraw A3 PDF (${project.startNode.id} to ${project.endNode.id})`;
    const shareCaption = `Indian Railways signalling cable route A3 PDF (${project.startNode.id} to ${project.endNode.id})`;

    try {
      const svg = document.querySelector('svg#rail-cad-canvas') as SVGSVGElement | null;
      if (!svg) {
        showToast({ message: 'Drawing sheet is not ready to share.', tone: 'error', onRetry: handleShareAsPdf });
        return;
      }

      const { pdf, dataUri, blob } = await buildPdfFromSvg(svg, 'A3');
      const fileName = `RailDraw_${project.startNode.id}_to_${project.endNode.id}_${Date.now()}.pdf`;

      if (sharePdfNatively(dataUri, fileName, shareCaption)) return;

      const file = new File([blob], fileName, { type: 'application/pdf' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ title: shareTitle, text: shareCaption, files: [file] });
          return;
        } catch {
          return;
        }
      }

      pdf.save(fileName);
      showToast({ message: 'A3 PDF downloaded for sharing.', tone: 'info' });
    } catch {
      showToast({ message: 'Could not share A3 PDF.', tone: 'error', onRetry: handleShareAsPdf });
    } finally {
      setIsBusyExport(false);
    }
  };

  const handleUpdatePlacedSymbols = (nextSymbols: PlacedSymbol[], recordUndo: boolean = false) => {
    if (recordUndo) {
      pushUndoSnapshot(project);
    }
    onUpdateProject({ ...project, placedSymbols: nextSymbols });
  };

  const handleAddSymbol = (def: InteractiveSymbolDef) => {
    const existing = project.placedSymbols || [];
    const sameCount = existing.filter((s) => s.symbolType === def.type).length;
    const label =
      def.defaultPrefix.length >= 3 ? def.defaultPrefix : `${def.defaultPrefix}${sameCount + 1}`;
    const offset = (existing.length % 6) * 44;
    const newSym: PlacedSymbol = {
      id: `sym_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      symbolType: def.type,
      label,
      x: Math.min(260 + offset, 760),
      y: 128 + (existing.length % 2) * 78,
      scale: 1.0,
      rotation: 0,
    };
    handleUpdatePlacedSymbols([...existing, newSym], true);
    setSelectedSymbolId(newSym.id);
    setIsEditMode(true);
    setIsSymbolPickerOpen(false);
    showToast({ message: `Inserted ${def.name}. Drag to position.`, tone: 'info' });
  };

  const selectedSymbol =
    (project.placedSymbols || []).find((s) => s.id === selectedSymbolId) || null;

  const patchSelectedSymbol = (patch: Partial<PlacedSymbol>) => {
    if (!selectedSymbol) return;
    handleUpdatePlacedSymbols(
      (project.placedSymbols || []).map((s) =>
        s.id === selectedSymbol.id ? { ...s, ...patch } : s
      ),
      true
    );
  };

  const handleDuplicateSelected = () => {
    if (!selectedSymbol) return;
    const copy: PlacedSymbol = {
      ...selectedSymbol,
      id: `sym_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      x: Math.min(selectedSymbol.x + 36, 910),
      y: Math.min(selectedSymbol.y + 24, 515),
    };
    handleUpdatePlacedSymbols([...(project.placedSymbols || []), copy], true);
    setSelectedSymbolId(copy.id);
  };

  const handleDeleteSelected = () => {
    if (!selectedSymbol) return;
    handleUpdatePlacedSymbols(
      (project.placedSymbols || []).filter((s) => s.id !== selectedSymbol.id),
      true
    );
    setSelectedSymbolId(null);
  };

  const handleOpenHistoryItem = (item: SavedDrawingRecord) => {
    pendingHistoryIdRef.current = null;
    setActiveHistoryId(item.id);
    onUpdateProject(item.project);
    if (item.promptText) setPromptText(item.promptText);
    setErrorMessage(null);
    setIsSidebarOpen(false);
    setScreen('result');
  };

  const handleDeleteHistoryItem = (id: string) => {
    setHistoryItems(deleteSavedRecord(id));
    if (activeHistoryId === id) setActiveHistoryId(null);
    showToast({ message: 'Removed drawing from history.', tone: 'info' });
  };

  const handleNewDrawing = () => {
    setPromptText('');
    setErrorMessage(null);
    setIsSidebarOpen(false);
    setScreen('home');
  };

  return (
    <div className={isDark ? 'theme-dark' : ''}>
      <HistoryDrawer
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        items={historyItems}
        activeId={activeHistoryId}
        onSelect={handleOpenHistoryItem}
        onDelete={handleDeleteHistoryItem}
        onNewDrawing={handleNewDrawing}
        onOpenUpdates={onOpenUpdates}
        isUpdateAvailable={isUpdateAvailable}
      />

      {screen === 'home' ? (
        <HomeComposer
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onOpenHistory={() => {
            setHistoryItems(getSavedDrawings());
            setIsSidebarOpen(true);
          }}
          historyCount={historyItems.length}
          promptText={promptText}
          onPromptChange={(val) => {
            setPromptText(val);
            voiceCtrlRef.current?.setBuffer(val);
            if (!val.trim()) setInputSourceType('typed');
            setErrorMessage(null);
            setDimensionProposal(null);
          }}
          isListening={isListening}
          voiceStatus={voiceStatus}
          voiceLang={voiceLang}
          voiceInterim={voiceInterim}
          inactivitySecondsLeft={inactivitySecondsLeft}
          onToggleMic={toggleMic}
          onPauseOrResumeMic={pauseOrResumeMic}
          onToggleVoiceLang={toggleVoiceLang}
          onClearPrompt={clearVoicePrompt}
          onGenerate={handleGenerate}
          errorMessage={errorMessage}
          showOpenMicSettings={showOpenMicSettings}
          onOpenMicSettings={openAppPermissionSettings}
          dimensionProposal={dimensionProposal}
          onApproveDimensionProposal={(approvedProject, label) =>
            commitGeneratedProject(approvedProject, label)
          }
          onDismissDimensionProposal={() => setDimensionProposal(null)}
          onOpenUpdates={onOpenUpdates}
          isUpdateAvailable={isUpdateAvailable}
          onUploadSketch={triggerSketchUpload}
          onDropSketchFile={handleSketchFileSelected}
          onOpenHelp={() => setIsHelpOpen(true)}
        />
      ) : (
        <>
          <ResultWorkspace
            project={project}
            symbols={symbols}
            isDark={isDark}
            onToggleTheme={toggleTheme}
            onOpenHistory={() => {
              setHistoryItems(getSavedDrawings());
              setIsSidebarOpen(true);
            }}
            onBackToHome={() => {
              setIsEditMode(false);
              setSelectedSymbolId(null);
              setScreen('home');
            }}
            onUpdateProject={handleUpdateProjectWithUndo}
            onChangeDrawingVariant={handleChangeDrawingVariant}
            isEditMode={isEditMode}
            onToggleEditMode={() => {
              setIsEditMode((prev) => {
                if (prev) setSelectedSymbolId(null);
                return !prev;
              });
            }}
            selectedSymbol={selectedSymbol}
            onSelectSymbol={setSelectedSymbolId}
            onUpdatePlacedSymbols={(next) => handleUpdatePlacedSymbols(next, false)}
            onBeginSymbolDrag={() => pushUndoSnapshot(project)}
            canUndo={undoStack.length > 0}
            onUndo={handleUndo}
            onPatchSelectedSymbol={patchSelectedSymbol}
            onDuplicateSelected={handleDuplicateSelected}
            onDeleteSelected={handleDeleteSelected}
            onOpenSymbolPicker={() => setIsSymbolPickerOpen(true)}
            onSavePng={handleSavePng}
            onSavePdf={handleSavePdf}
            onOpenShare={() => setIsShareSheetOpen(true)}
            isBusyExport={isBusyExport}
          />

          <SymbolPickerSheet
            isOpen={isSymbolPickerOpen}
            onClose={() => setIsSymbolPickerOpen(false)}
            onAddSymbol={handleAddSymbol}
          />

          <ShareSheet
            isOpen={isShareSheetOpen}
            onClose={() => setIsShareSheetOpen(false)}
            onShareImage={handleShareAsImage}
            onSharePdf={handleShareAsPdf}
            isBusy={isBusyExport}
          />
        </>
      )}

      <input
        ref={sketchInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleSketchFileSelected(file);
        }}
      />

      <SketchImportModal
        isOpen={isSketchModalOpen}
        imageDataUrl={sketchImageUrl}
        fileName={sketchFileName}
        onClose={() => setIsSketchModalOpen(false)}
        onPickAnotherImage={triggerSketchUpload}
        onOpenHelp={() => setIsHelpOpen(true)}
        onGenerateProject={(sketchProject, summary, confirmedSpec) => {
          setIsSketchModalOpen(false);
          commitGeneratedProject(sketchProject, summary, confirmedSpec);
        }}
      />

      <SpecReviewModal
        isOpen={isSpecReviewOpen}
        initialSpec={pendingSpec}
        onClose={() => setIsSpecReviewOpen(false)}
        onConfirmProject={(confirmedProject, summary, confirmedSpec) => {
          setIsSpecReviewOpen(false);
          setPendingSpec(null);
          commitGeneratedProject(confirmedProject, summary, confirmedSpec);
        }}
      />

      <SketchHelpModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
        onTryExample={() => {
          setPendingSpec(createHelpExampleSpec());
          setIsSpecReviewOpen(true);
        }}
      />

      {/* Loading Shared Image Overlay */}
      {isLoadingShare && (
        <div
          className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-md flex flex-col items-center justify-center gap-3 text-white p-6 text-center"
          role="status"
          aria-live="polite"
        >
          <div className="w-12 h-12 rounded-full border-4 border-sky-400 border-t-transparent animate-spin" />
          <p className="text-base font-bold">Loading shared image...</p>
          <p className="text-xs text-white/75">Copying safely to device cache &amp; preparing sketch scanner</p>
        </div>
      )}

      {/* Multiple Shared Images Picker */}
      {sharedPickerItems && sharedPickerItems.length > 1 && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Choose a shared image"
        >
          <div className="w-full max-w-md bg-surface-card text-ink-primary rounded-3xl border border-line/70 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-line/50">
              <h2 className="text-base font-bold">Select a Sketch Image</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                {sharedPickerItems.length} images were shared. Choose one to scan.
              </p>
            </div>
            <div className="p-4 grid grid-cols-2 gap-3 max-h-[60vh] overflow-y-auto">
              {sharedPickerItems.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    if (screen === 'result') {
                      setSharedPickerItems(null);
                      setPendingReplaceItem(item);
                    } else {
                      openSharedImageItem(item);
                    }
                  }}
                  className="rounded-2xl border border-line/70 bg-surface-subtle/50 overflow-hidden hover:border-primary transition-all text-left"
                >
                  <img
                    src={item.dataUrl}
                    alt={item.name}
                    className="w-full h-28 object-cover bg-[#0B121B]"
                  />
                  <div className="px-2.5 py-1.5 text-[11px] font-semibold truncate">{item.name}</div>
                </button>
              ))}
            </div>
            <div className="px-5 py-3 border-t border-line/50 flex justify-end">
              <button
                type="button"
                onClick={() => setSharedPickerItems(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold border border-line hover:bg-surface-hover"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Replace Current Drawing Dialog */}
      {pendingReplaceItem && (
        <div
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Replace current drawing"
        >
          <div className="w-full max-w-sm bg-surface-card text-ink-primary rounded-3xl border border-line/70 shadow-2xl overflow-hidden">
            <img
              src={pendingReplaceItem.dataUrl}
              alt={pendingReplaceItem.name}
              className="w-full h-36 object-contain bg-[#0B121B]"
            />
            <div className="p-5 space-y-2">
              <h2 className="text-base font-bold">Replace current drawing?</h2>
              <p className="text-xs text-ink-secondary">
                A new image (<strong>{pendingReplaceItem.name}</strong>) was shared. Do you want to scan it and replace your current open drawing?
              </p>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingReplaceItem(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold border border-line hover:bg-surface-hover"
                >
                  Keep Current
                </button>
                <button
                  type="button"
                  onClick={() => openSharedImageItem(pendingReplaceItem)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-primary text-white hover:opacity-90"
                >
                  Open Shared Sketch
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
};
